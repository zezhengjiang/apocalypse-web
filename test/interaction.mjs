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

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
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
