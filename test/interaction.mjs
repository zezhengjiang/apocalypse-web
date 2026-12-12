// Real-browser interaction test: drives the game with CDP key events and
// asserts observable state through window.__apoc. Zero npm dependencies.
//
//   node test/interaction.mjs
//
// Prereqs: a static server on :8777 serving the repo root, and `chromium`
// on PATH (override with APOC_URL / APOC_CDP_PORT / APOC_CHROMIUM).
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

const GAME_URL = process.env.APOC_URL || 'http://127.0.0.1:8777/index.html';
const PORT = Number(process.env.APOC_CDP_PORT || 9333);
const CHROME = process.env.APOC_CHROMIUM || 'chromium';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

// The run length is a plain constant; import it directly so the assertion
// does not depend on the game having been played to day 30.
const { WIN_DAYS } = await import(new URL('../js/config.js', import.meta.url).pathname);

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--no-sandbox',
  '--disable-gpu', '--window-size=800,800', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

async function httpJson(path) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return r.json();
}

let targets = null;
for (let i = 0; i < 50 && !targets; i++) {
  try { targets = await httpJson('/json/list'); } catch { await sleep(200); }
}
if (!targets) { console.log('FATAL: CDP never came up'); chrome.kill(); process.exit(1); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);

const pending = new Map();
const consoleErrors = [];
let nextId = 1;
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    consoleErrors.push(d.exception?.description || d.text);
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  }
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    const e = msg.params.entry;
    consoleErrors.push(e.url ? `${e.text} (${e.url})` : e.text);
  }
});
await new Promise((r, js) => { ws.addEventListener('open', r); });

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evalJs(expression) {
  const r = await send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' +
    (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
}
async function key(type, code, keyText) {
  const text = type === 'keyDown' && keyText && keyText.length === 1 ? keyText : undefined;
  await send('Input.dispatchKeyEvent', {
    type, code, key: keyText ?? code, text,
    windowsVirtualKeyCode: keyText?.length === 1 ? keyText.toUpperCase().charCodeAt(0)
      : { Enter: 13, Escape: 27, Space: 32 }[keyText] ?? 0,
  });
}
async function press(code, keyText) {
  await key('keyDown', code, keyText);
  await key('keyUp', code, keyText);
}
async function holdMs(code, keyText, ms) {
  await key('keyDown', code, keyText);
  await sleep(ms);
  await key('keyUp', code, keyText);
}
// Click in LOGICAL 800×800 coordinates. The canvas is letterboxed inside
// the viewport (its backing store tracks the displayed size), so map through
// the live rect instead of assuming one logical px equals one CSS px.
async function clickAt(x, y) {
  const r = await evalJs(`(() => { const b = document.getElementById('game').getBoundingClientRect();
    return { l: b.left, t: b.top, w: b.width, h: b.height }; })()`);
  const vx = Math.round(r.l + x * r.w / 800);
  const vy = Math.round(r.t + y * r.h / 800);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: vx, y: vy });
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: vx, y: vy, button: 'left', clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: vx, y: vy, button: 'left', clickCount: 1,
  });
}

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
// Every run starts from factory settings: the assertions below write real
// values into localStorage, and a second run must not inherit them.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: "try { localStorage.removeItem('apoc.settings.v1'); } catch (e) {}",
});
await send('Page.navigate', { url: GAME_URL });

// Wait for boot: module evaluated, loop ticking, assets settled.
for (let i = 0; i < 100; i++) {
  try {
    if (await evalJs('!!(window.__apoc && __apoc.assetsReady && __apoc.frameNo > 5)')) break;
  } catch {}
  await sleep(200);
}

console.log('— menu → intro → game —');
check('boots to menu', await evalJs('__apoc.g.state') === 'menu');
await press('Enter', '\r');
check('Enter opens intro', await evalJs('__apoc.g.state') === 'intro');
let pages = 0;
while (await evalJs('__apoc.g.state') === 'intro' && pages < 10) {
  await press('Enter', '\r'); pages++;
  await sleep(50);
}
check('intro advances to game', await evalJs('__apoc.g.state') === 'game', `pages=${pages}`);

console.log('— movement —');
const x0 = await evalJs('__apoc.g.player.x');
await holdMs('KeyD', 'd', 500);
const x1 = await evalJs('__apoc.g.player.x');
check('D moves right', x1 > x0 + 40, `dx=${(x1 - x0).toFixed(1)}`);
await holdMs('KeyA', 'a', 400);
const x2 = await evalJs('__apoc.g.player.x');
check('A moves left', x2 < x1 - 20, `dx=${(x2 - x1).toFixed(1)}`);
await holdMs('KeyW', 'w', 300);
const y1 = await evalJs('__apoc.g.player.y');
await holdMs('KeyS', 's', 300);
const y2 = await evalJs('__apoc.g.player.y');
check('W/S move vertically', y2 > y1 + 10, `dy=${(y2 - y1).toFixed(1)}`);

console.log('— attack fx —');
await evalJs(`(() => { const g = __apoc.g;
  const e = g.enemies.find(e => e.alive);
  g.player.x = e.x - 60; g.player.y = e.y; g.player.dir = 3;
  g.attackCd = 0; g.attackNow = true; return 1; })()`);
await sleep(150);
const fxKinds = await evalJs('__apoc.g.fx.map(f=>f.kind).join(",")');
const hpDrop = await evalJs('__apoc.g.enemies.filter(e=>e.hitFlash>0).length');
check('swing spawns slash fx', fxKinds.includes('slash'), `fx=${fxKinds}`);
check('swing connects (impact/spark)', fxKinds.includes('impact') || fxKinds.includes('spark'),
  `fx=${fxKinds} hit=${hpDrop}`);

console.log('— pickup (hold E) —');
const invBefore = await evalJs('__apoc.g.inv.slots.reduce((n,s)=>n+s.count,0)');
await evalJs(`(() => { const g = __apoc.g;
  g.groundItems.push({ type: 0, x: g.player.x - 8, y: g.player.y + 10, durability: 0 });
  return 1; })()`);
await holdMs('KeyE', 'e', 400);
const invAfter = await evalJs('__apoc.g.inv.slots.reduce((n,s)=>n+s.count,0)');
check('hold E picks item up', invAfter === invBefore + 1, `${invBefore} -> ${invAfter}`);
const toast1 = await evalJs('__apoc.g.toast.text');
check('pickup toast shown', toast1.includes('拾取'), toast1);

console.log('— chest (E) —');
await evalJs(`(() => { const g = __apoc.g;
  const c = g.chests.find(c => c.slots.some(s => s.count > 0));
  g.player.x = c.x + 6; g.player.y = c.y - 60; return 1; })()`);
await sleep(150);
const chestIdx = await evalJs('__apoc.g.chestIdx');
check('chest in reach', chestIdx >= 0, `idx=${chestIdx}`);
const before = await evalJs('__apoc.g.inv.slots.reduce((n,s)=>n+s.count,0)');
await press('KeyE', 'e');
await sleep(150);
const after = await evalJs('__apoc.g.inv.slots.reduce((n,s)=>n+s.count,0)');
check('E loots chest', after > before, `${before} -> ${after}`);

console.log('— building enter / exit —');
await evalJs(`(() => { const g = __apoc.g;
  const b = g.buildings[0];
  // stand flush against the south wall (reach window is tol=6 below y+116)
  g.player.x = b.x + 75; g.player.y = b.y + 119; return 1; })()`);
await sleep(150);
const bIdx = await evalJs('__apoc.g.buildingIdx');
check('door in reach', bIdx >= 0, `idx=${bIdx}`);
await press('KeyE', 'e');
await sleep(150);
check('E enters building', await evalJs('__apoc.g.inBuilding') >= 0,
  `inB=${await evalJs('__apoc.g.inBuilding')}`);
await evalJs(`(() => { const g = __apoc.g; g.player.x = 400; g.player.y = 720; return 1; })()`);
await sleep(150);
await press('KeyE', 'e');
await sleep(150);
check('E on mat exits', await evalJs('__apoc.g.inBuilding') === -1,
  `inB=${await evalJs('__apoc.g.inBuilding')}`);

console.log('— hotbar / bag / pause —');
await press('Digit3', '3');
check('Digit3 selects slot 3', await evalJs('__apoc.g.inv.selected') === 2);
await press('KeyB', 'b');
check('B opens bag', await evalJs('__apoc.g.invOpen') === true);
await press('Escape', 'Escape');
check('Esc closes bag', await evalJs('__apoc.g.invOpen') === false);
await press('Escape', 'Escape');
check('Esc pauses', await evalJs('__apoc.g.state') === 'pause');
await press('Escape', 'Escape');
check('Esc resumes', await evalJs('__apoc.g.state') === 'game');

console.log('— crafting panel (C) —');
const { recipeVisibleCount, craftHintText, panelRowFirst, craftOverflow,
  craftOverflowText, IT } = await import(
    new URL('../js/items.js', import.meta.url).pathname);

// The window rule is pinned numerically (C++ pins the same numbers in its
// content self-test): draw, hover, click and the footer hint all read it.
check('window rule: one page stays at 0', panelRowFirst(3, 6) === 0);
check('window rule: past a page the cursor anchors the window',
  panelRowFirst(9, 10) === 4, String(panelRowFirst(9, 10)));
check('window rule: a stale cursor lands on the last page',
  panelRowFirst(99, 10) === 4, String(panelRowFirst(99, 10)));
const ov = craftOverflow(4, 10);
check('overflow counts exactly what the window hides',
  ov.above === 4 && ov.below === 0, JSON.stringify(ov));
check('overflow marker is bilingual',
  craftOverflowText(true, ov) === '↑ 上面 4 条'
    && craftOverflowText(false, ov) === '↑ 4 more above');
check('empty-panel hint promises no key it lacks',
  craftHintText(true, true, false).includes('没有可制作的配方'));

// Empty bag: the panel opens and admits it has nothing to offer; the run
// behind it is frozen (state → pause, the chest-panel contract).
await press('KeyC', 'c');
await sleep(150);
check('C opens the crafting panel',
  (await evalJs('__apoc.g.craftOpen')) === true
    && (await evalJs('__apoc.g.state')) === 'pause');
check('nothing is craftable with an empty bag',
  recipeVisibleCount(await evalJs('__apoc.g.inv')) === 0);
const frozenX = await evalJs('__apoc.g.player.x + 0');
await holdMs('KeyD', 'd', 300);
check('the world is frozen behind the panel',
  (await evalJs('__apoc.g.player.x')) === frozenX, `x=${frozenX}`);
await press('Escape', 'Escape');
check('Esc closes the panel back to the field',
  (await evalJs('__apoc.g.craftOpen')) === false
    && (await evalJs('__apoc.g.state')) === 'game');

// Stock the first recipe (Bandage: Cloth×2 + Alcohol×1) with the bag
// otherwise holding one weapon — the cursor must land on the fresh output.
await evalJs(`(() => { const g = __apoc.g;
  for (const s of g.inv.slots) { s.type = 0; s.count = 0; s.durability = 0; }
  g.inv.slots[0] = { type: ${IT.Bat}, count: 1, durability: 100 };
  g.inv.slots[5] = { type: ${IT.Cloth}, count: 4, durability: 0 };
  g.inv.slots[6] = { type: ${IT.Alcohol}, count: 2, durability: 0 };
  g.inv.selected = 0;
  g.toast.text = ''; g.toast.timer = 0;
  return 1; })()`);
check('stocked inputs make the recipe visible',
  recipeVisibleCount(await evalJs('__apoc.g.inv')) >= 1);
await press('KeyC', 'c');
await sleep(150);
await clickAt(150, 330); // first list row (CL_ROW_X+10, CL_ROW_Y0+20)
await sleep(200);
const crafted = await evalJs(`(() => { const g = __apoc.g;
  const sum = (t) => g.inv.slots.reduce((n, s) => n + (s.type === t ? s.count : 0), 0);
  return { open: g.craftOpen, out: sum(${IT.Bandage}),
    cloth: sum(${IT.Cloth}), alc: sum(${IT.Alcohol}),
    sel: g.inv.selected, toast: g.toast.text }; })()`);
check('click crafts the first visible row',
  crafted.open && crafted.out === 1, JSON.stringify(crafted));
check('crafting spends exactly the inputs',
  crafted.cloth === 2 && crafted.alc === 1, JSON.stringify(crafted));
check('crafted toast names the output', crafted.toast.includes('已制作'),
  crafted.toast);
check('the cursor lands on the fresh output', crafted.sel === 1,
  `sel=${crafted.sel}`);
check('the panel stays open for the next craft', crafted.open === true);

// A FULL bag refuses with its own line — and never half-crafts.
await evalJs(`(() => { const g = __apoc.g;
  for (const s of g.inv.slots) { s.type = 0; s.count = 0; s.durability = 0; }
  g.inv.slots[0] = { type: ${IT.Cloth}, count: 4, durability: 0 };
  g.inv.slots[1] = { type: ${IT.Alcohol}, count: 2, durability: 0 };
  for (let i = 2; i < 36; i++)
    g.inv.slots[i] = { type: ${IT.Bat}, count: 1, durability: 100 };
  g.toast.text = ''; g.toast.timer = 0;
  return 1; })()`);
await sleep(100);
await clickAt(150, 330);
await sleep(200);
const refused = await evalJs(`(() => { const g = __apoc.g;
  const sum = (t) => g.inv.slots.reduce((n, s) => n + (s.type === t ? s.count : 0), 0);
  return { out: sum(${IT.Bandage}), cloth: sum(${IT.Cloth}),
    alc: sum(${IT.Alcohol}), toast: g.toast.text }; })()`);
check('a full bag refuses with its own line', refused.toast === '背包已满',
  refused.toast);
check('a full bag never half-crafts',
  refused.out === 0 && refused.cloth === 4 && refused.alc === 2,
  JSON.stringify(refused));

// Drain the bag: the panel re-filters to nothing and still opens (C++'s
// "panel reopens even when empty" contract).
await evalJs(`(() => { const g = __apoc.g;
  for (const s of g.inv.slots) { s.type = 0; s.count = 0; s.durability = 0; }
  return 1; })()`);
await sleep(100);
await press('Escape', 'Escape');
await press('KeyC', 'c');
await sleep(150);
check('an empty panel still opens (and says why)',
  (await evalJs('__apoc.g.craftOpen')) === true
    && recipeVisibleCount(await evalJs('__apoc.g.inv')) === 0);
await press('Escape', 'Escape');
// Hand the bag back exactly as the later sections found it.
await evalJs(`(() => { const g = __apoc.g;
  for (const s of g.inv.slots) { s.type = 0; s.count = 0; s.durability = 0; }
  g.inv.selected = 0; g.toast.text = ''; g.toast.timer = 0; return 1; })()`);

console.log('— sleep at night in safe zone —');
await evalJs(`(() => { const g = __apoc.g;
  g.player.x = 10000; g.player.y = 10000;   // spawn room: Safe district
  g.inBuilding = -1; g.timeOfDay = 0.95; return 1; })()`);
await sleep(500);
const hint = await evalJs('__apoc.g.sleepHint');
check('night sleep hint shows', hint.length > 0, hint);
const daysBefore = await evalJs('__apoc.g.days');
await press('KeyR', 'r');
await sleep(300);
const daysAfter = await evalJs('__apoc.g.days');
check('R sleeps to dawn', daysAfter > daysBefore, `${daysBefore} -> ${daysAfter}`);

console.log('— E chain: place / throw / use —');
await evalJs(`(() => { const g = __apoc.g;
  g.player.x = 10000; g.player.y = 10000; g.player.dir = 0;
  g.inv.selected = 0; g.inv.slots[0] = { type: 18, count: 1, durability: 0 };
  return 1; })()`);
await sleep(120);
const clearForE = await evalJs('__apoc.g.buildingIdx + "," + __apoc.g.chestIdx + "," + __apoc.g.pickupIdx');
check('clear spot for E', clearForE === '-1,-1,-1', clearForE);
const gi0 = await evalJs('__apoc.g.groundItems.length');
await press('KeyE', 'e');
await sleep(120);
const gi1 = await evalJs('__apoc.g.groundItems.length');
check('E places bear trap', gi1 === gi0 + 1, `${gi0} -> ${gi1}`);

await evalJs(`(() => { const g = __apoc.g;
  g.inv.slots[0] = { type: 20, count: 1, durability: 0 }; return 1; })()`);
await press('KeyE', 'e');
await sleep(120);
const gi2 = await evalJs('__apoc.g.groundItems.length');
const molotovToast = await evalJs('__apoc.g.toast.text');
check('E throws molotov', gi2 === gi1 + 1, `${gi1} -> ${gi2} toast=${molotovToast}`);

await evalJs(`(() => { const g = __apoc.g;
  g.inv.slots[0] = { type: 0, count: 2, durability: 0 };
  g.survival.hunger.level = 5; return 1; })()`);
await press('KeyE', 'e');
await sleep(120);
const breadLeft = await evalJs('__apoc.g.inv.slots[0].count');
const useToast = await evalJs('__apoc.g.toast.text');
check('E uses bread', breadLeft === 1 && useToast.includes('使用'), `${breadLeft} ${useToast}`);

console.log('— language toggle from pause —');
await press('Escape', 'Escape');
await evalJs('__apoc.g.lang = 1; 1');
const hudEn = await evalJs('__apoc.g.lang');
check('lang settable', hudEn === 1);
await evalJs('__apoc.g.lang = 0; __apoc.g.state = "game"; 1');

console.log('— run length —');
check('WIN_DAYS is 30', WIN_DAYS === 30, String(WIN_DAYS));

console.log('— settings screen (pause → Settings) —');
await evalJs('__apoc.g.state = "game"; __apoc.g.settingsOpen = false; 1');
await press('Escape', 'Escape');
check('Esc pauses (settings round-trip)', await evalJs('__apoc.g.state') === 'pause');
await press('ArrowDown', 'ArrowDown');
await press('ArrowDown', 'ArrowDown');
await press('Enter', '\r');
check('pause → Settings opens', await evalJs('__apoc.g.settingsOpen') === true);
check('cursor lands on the master row', await evalJs('__apoc.g.settingsRow') === 0);
const master0 = await evalJs('__apoc.settings.master');
await press('ArrowLeft', 'ArrowLeft');
const master1 = await evalJs('__apoc.settings.master');
check('← lowers the master volume', master1 === master0 - 5, `${master0} -> ${master1}`);
for (let i = 0; i < 6; i++) await press('ArrowDown', 'ArrowDown');
check('cursor reaches the chest-mode row', await evalJs('__apoc.g.settingsRow') === 6);
await press('ArrowRight', 'ArrowRight');
check('chest mode toggles to the panel',
  await evalJs('__apoc.settings.chestMode') === 'panel',
  await evalJs('__apoc.settings.chestMode'));
const stored = await evalJs(
  'JSON.parse(localStorage.getItem("apoc.settings.v1") || "{}")');
check('settings persist to localStorage',
  stored.chestMode === 'panel' && stored.master === master1,
  JSON.stringify(stored));
await press('Escape', 'Escape');
check('Esc closes settings', await evalJs('__apoc.g.settingsOpen') === false);
await press('Escape', 'Escape');
check('Esc resumes from pause', await evalJs('__apoc.g.state') === 'game');

console.log('— backpack: click a bag item to use it —');
await evalJs(`(() => { const g = __apoc.g;
  g.inv.selected = 0;
  g.inv.slots[0] = { type: 0, count: 0, durability: 0 };
  g.inv.slots[9] = { type: 0, count: 3, durability: 0 };
  g.survival.hunger.level = 5;
  g.invOpen = true;
  g.toast.text = ''; g.toast.timer = 0;
  return 1; })()`);
await sleep(80);
await clickAt(206, 264); // bag row 1, column 1 → slot 9
const bagCount = await evalJs('__apoc.g.inv.slots[9].count');
check('backpack click consumes the item', bagCount === 2, `count=${bagCount}`);
const bpToast = await evalJs('__apoc.g.toast.text');
check('backpack use toast shown', bpToast.includes('使用'), bpToast);
await press('KeyB', 'b');
check('B closes the backpack', await evalJs('__apoc.g.invOpen') === false);

console.log('— chest transfer panel —');
await evalJs(`(() => { const g = __apoc.g;
  __apoc.settings.chestMode = 'panel';
  const c = g.chests.find(k => k.slots.some(s => s.count > 0));
  g.player.x = c.x + 6; g.player.y = c.y - 60;
  g.inBuilding = -1; g.invOpen = false; g.chestPanel = null;
  g.groundItems.length = 0;   // no stray loot stealing the E press
  return 1; })()`);
await sleep(200);
await press('KeyE', 'e');
await sleep(120);
check('E opens the transfer panel', await evalJs('__apoc.g.chestPanel !== null'));
await clickAt(240, 148); // chest cell (0,0)
await sleep(60);
check('clicking a chest slot lifts the stack',
  await evalJs('!!(__apoc.g.chestPanel && __apoc.g.chestPanel.held'
    + ' && __apoc.g.chestPanel.held.count > 0)'));
await clickAt(240, 368); // bag cell (0,0)
await sleep(60);
const placed = await evalJs('__apoc.g.inv.slots[0].count');
check('clicking a bag slot drops it in', placed > 0, `slots[0]=${placed}`);
await press('Escape', 'Escape');
check('Esc closes the transfer panel', await evalJs('__apoc.g.chestPanel') === null);

console.log('— walk-over auto-pickup —');
await evalJs(`(() => { const g = __apoc.g;
  __apoc.settings.autoPickup = true;
  g.chestPanel = null; g.inBuilding = -1; g.pickupTimer = 0;
  g.groundItems.push({ type: 0, x: g.player.x - 4, y: g.player.y + 10, durability: 0 });
  g.autoBefore = g.inv.slots.reduce((n, s) => n + s.count, 0);
  return 1; })()`);
await sleep(400);
const autoBefore = await evalJs('__apoc.g.autoBefore');
const autoAfter = await evalJs('__apoc.g.inv.slots.reduce((n, s) => n + s.count, 0)');
check('walking over loot picks it up with no key press',
  autoAfter > autoBefore, `${autoBefore} -> ${autoAfter}`);

console.log('— screen shake setting —');
for (const on of [false, true]) {
  // A fresh 9999-hp dummy each time: the assertion must not depend on some
  // earlier zombie still being alive or still standing in the same spot.
  const armed = await evalJs(`(() => { const g = __apoc.g;
    const src = g.enemies.find(k => k.alive);
    if (!src) return false;
    const t = { ...src, hp: 9999, alive: true, alerted: false, hitFlash: 0,
      attackCd: 99, divertTimer: 0 };
    t.x = g.player.x + 60; t.y = g.player.y; t.dir = 3;
    g.enemies.push(t); g.__shakeDummy = t;
    __apoc.settings.shake = ${on};
    g.camera.shakeMag = 0; g.camera.shakeTime = 0;
    g.attackCd = 0; g.attackNow = true;
    return true; })()`);
  if (!armed) { console.log('  skip screen shake (no live enemy)'); break; }
  // Poll instead of sampling once: hit-stop freezes the update loop, so a
  // single read 120 ms in can land before the shake starts (or after it
  // decayed) and report a false zero.
  let mag = 0;
  for (let i = 0; i < 15; i++) {
    mag = await evalJs('__apoc.g.camera.shakeMag');
    if (on ? mag > 0 : (mag > 0 || i >= 9)) break;
    await sleep(40);
  }
  check(on ? 'shake on → the camera shakes' : 'shake off → the camera stays still',
    on ? mag > 0 : mag === 0, `shakeMag=${mag}`);
  await evalJs(`(() => { const g = __apoc.g;
    const i = g.enemies.indexOf(g.__shakeDummy);
    if (i >= 0) g.enemies.splice(i, 1);
    g.__shakeDummy = null;
    __apoc.settings.shake = true;
    return 1; })()`);
}

console.log('— win at day 30 —');
await evalJs(`(() => { const g = __apoc.g;
  g.state = 'game'; g.settingsOpen = false; g.chestPanel = null; g.invOpen = false;
  g.inBuilding = -1; g.days = 29; g.timeOfDay = 0.9999; return 1; })()`);
await sleep(500);
const endState = await evalJs('__apoc.g.state');
check('the run ends on day 30', endState === 'won', `state=${endState}`);
await evalJs('__apoc.g.state = "game"; 1');

console.log('— settings entry from the main menu —');
await evalJs('__apoc.g.state = "menu"; __apoc.g.settingsOpen = false;'
  + ' __apoc.g.menuHover = -1; 1');
for (let i = 0; i < 3; i++) await press('ArrowDown', 'ArrowDown');
check('main menu has 3 rows', await evalJs('__apoc.g.menuHover') === 2);
await press('Enter', '\r');
check('main menu → Settings opens', await evalJs('__apoc.g.settingsOpen') === true);
await press('Escape', 'Escape');
check('Esc returns to the main menu',
  (await evalJs('__apoc.g.settingsOpen')) === false
    && (await evalJs('__apoc.g.state')) === 'menu');

console.log('— console errors —');
check('no console errors',
  consoleErrors.filter((e) => !e.includes('favicon')).length === 0,
  consoleErrors.filter((e) => !e.includes('favicon')).slice(0, 5).join(' | '));

const shot = await send('Page.captureScreenshot', { format: 'png' });
const shotPath = process.env.APOC_SHOT ||
  new URL('./last-screenshot.png', import.meta.url).pathname;
await writeFile(shotPath, Buffer.from(shot.data, 'base64'));
console.log(`screenshot: ${shotPath}`);

console.log(`\n${pass} passed, ${fail} failed`);
ws.close();
chrome.kill();
process.exit(fail ? 1 : 0);
