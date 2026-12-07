// ── main.js — bootstrap, input, fixed-step loop, updateGame scheduling ──
// The 24-step order mirrors Game::updateGame (src/game.cpp L284): clock →
// fuel burns → input → district/room → horde → guards → sprint → combat →
// survival → enemies (death may early-return) → targets → HUD timers →
// camera. One global `g` is the whole run state; every module takes it.

import {
  ROOMS_N, WORLD_PX, ROOM_PX, WALL_THICK, MOVE_SPEED, FRAME_DURATION,
  BANNER_SHOW, BANNER_FADE, MC_DAY_START_T, MC_NIGHT_START_T, MC_DAY_CYCLE_SEC,
  MC_DUSK_WARN_T, MC_DUSK_WARN_END_T, MC_SPRINT_FACTOR, MC_SPRINT_FOOD_MIN,
  MC_SLEEP_FOOD_MIN, MC_FOOD_MAX, MC_HP_MAX, WIN_DAYS, HOTBAR_SLOTS,
  ITEM_BOX, ITEM_PICKUP_TOL, ATTACK_RANGE, PLAYER_ATTACK_CD, PLAYER_ATTACK_DMG,
  PLAYER_ATTACK_FLASH, PLAYER_HURT_FLASH, ENEMY_HIT_FLASH,
  HIT_STOP_HIT, HIT_STOP_KILL, SHAKE_HURT_MAG, SHAKE_HURT_TIME,
  SHAKE_HIT_MAG, SHAKE_HIT_TIME, SHAKE_KILL_MAG, SHAKE_KILL_TIME,
  SHAKE_HORDE_MAG, SHAKE_HORDE_TIME, DUSK_TOAST_SEC, AIRDROP_TOAST_SEC,
  HORDE_TOAST_SEC, TORCH_BURN_TICK_SEC, TORCH_START_DUR, TORCH_LOW_FUEL_WARN,
  TORCH_BURN_TOAST_SEC, CAMPFIRE_BURN_TICK_SEC, CAMPFIRE_OUT_TOAST_SEC,
  MOLOTOV_THROW_RANGE, MOLOTOV_PATCH_RADIUS, MOLOTOV_START_DUR, MOLOTOV_DPS,
  RATTLE_THROW_RANGE, RATTLE_MIN_RANGE, RATTLE_DIVERT_SEC,
  METERS_PER_PX, HAZARD_EXHAUST_MULT, FX_SLASH_LIFE, FX_IMPACT_LIFE,
  FX_SPARK_LIFE, FX_SLASH_PUSH, FX_SPARKS_HIT, FX_SPARKS_KILL,
  MC_BLEED_MAX_STACKS, Dir, Frame,
} from './config.js';
import { Audio_, Sfx, Amb } from './audio.js';
import { Assets, loadAssets } from './assets.js';
import { isWallAt, makeCamera, updateCameraTarget } from './world.js';
import { district, DistrictTag } from './district.js';
import {
  ItemType, ItemCategory, itemDef, itemPlaceable, itemThrowable, invAdd,
  consumeDurability, useSelected, torchHeld, burnGate, firePatchCircle,
  boxTouchesCircle, makeInventory, groundPickupIndex, pickupOverlap,
  generateChests, generateBuildings, syncAirdropChest, airdropPos,
  airdropBearing, airdropLabel, chestEmpty, blockedByWorldEntities,
  blockedByBuildings,
} from './items.js';
import {
  makeSurvival, updateSurvival, addExhaustion, addBleed, applySafeHeal,
  canSprint, survivalDead,
} from './survival.js';
import {
  updateEnemies, playerAttack, spawnHorde, spawnAirdropGuards,
  airdropGuardsLeft, trapSnaps, bleedStacksFromBites, enemyFallsForRattle,
  spawnCorpseLoot, generateEnemies, makeEnemy,
} from './enemy.js';
import {
  activeChests, updateBuildingTarget, enterBuilding, exitBuilding,
  onExitMat, interiorBlocked, clampInterior,
} from './buildings.js';
import {
  darkness, canRest, restPlan, restApply, nightDangerMul, inNightWindow,
} from './night.js';
import { INTRO, epilogue } from './story.js';
import { drawWorldPass } from './render.js';
import {
  drawHud, drawAirdropChip, drawHotbar, drawToast, drawDistrictBanner,
  drawSleepHint, drawPauseOverlay, drawDeathOverlay, drawWinOverlay,
} from './hud.js';

// ── Run state ──────────────────────────────────────────────────────────────
function makeG() {
  return {
    state: 'menu',           // menu | intro | game | pause | dead | won
    lang: 0,                 // 0 zh / 1 en
    introPage: 0,
    controls: false,         // pause → 操作说明 overlay
    invOpen: false,

    player: {
      x: 0, y: 0, dir: Dir.Down, frame: Frame.Idle, moving: false,
      lastDirC: 0, lastDirR: 0, animTimer: 0, stepToggle: false,
      hurtFlash: 0, attackFlash: 0,
    },
    camera: { ...makeCamera(), offX: 0, offY: 0, shakeTime: 0, shakeDur: 0, shakeMag: 0, shakePhase: 0 },

    enemies: [], groundItems: [], chests: [], buildings: [], interiorWalls: [],
    fx: [],
    buildingIdx: -1, chestIdx: -1, pickupIdx: -1, inBuilding: -1,
    outX: 0, outY: 0,

    survival: makeSurvival(),
    inv: makeInventory(),

    days: 1, timeOfDay: MC_DAY_START_T, darkness: 0, hudAlpha: 255,
    nightWarned: false, hordePending: false,
    airdropDay: 0, airdrop: null,

    toast: { text: '', timer: 0 },
    bannerTimer: 0, banner: null, sleepHint: '',
    epilogue: '',
    pauseHover: -1, menuHover: -1,

    // per-run accumulators
    attackCd: 0, attackNow: false, hitStop: 0,
    pickupTimer: 0, torchBurnCd: 0, campfireBurnCd: 0, fireBurnCd: 0,
    lastRoomR: 12, lastRoomC: 12, lastBlockR: -1, lastBlockC: -1,
    lastStepToggle: false,
  };
}

let g = makeG();
const keys = new Set();
const audio = new Audio_();

// ── Small helpers ──────────────────────────────────────────────────────────
function toast(text, sec) {
  g.toast.text = text;
  g.toast.timer = sec;
}

function faceVec(d) {
  if (d === Dir.Up) return { x: 0, y: -1 };
  if (d === Dir.Left) return { x: -1, y: 0 };
  if (d === Dir.Right) return { x: 1, y: 0 };
  return { x: 0, y: 1 };
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function clampRoom(v) { return clamp(Math.floor(v / ROOM_PX), 0, ROOMS_N - 1); }

function addShake(mag, sec) {
  if (mag <= 0 || sec <= 0) return;
  const cam = g.camera;
  if (mag * sec >= cam.shakeMag * cam.shakeTime) {
    cam.shakeMag = mag; cam.shakeDur = sec; cam.shakeTime = sec;
  }
}
function addHitStop(sec) { g.hitStop = Math.max(g.hitStop, sec); }

// ── Fresh run ──────────────────────────────────────────────────────────────
function startRun() {
  const keepLang = g.lang;
  g = makeG();
  g.lang = keepLang;
  g.state = 'game';

  g.chests = generateChests();
  g.buildings = generateBuildings(g.chests);
  g.enemies = [];
  generateEnemies(g.enemies);
  for (const e of g.enemies) e.alerted = false;

  const p = g.player;
  p.x = 12 * ROOM_PX + ROOM_PX * 0.5;   // spawn room (12,12) centre
  p.y = 12 * ROOM_PX + ROOM_PX * 0.5;
  g.lastRoomR = clampRoom(p.y);
  g.lastRoomC = clampRoom(p.x);
  g.lastBlockR = -1;                    // re-show the start-district banner
  g.lastBlockC = -1;

  g.timeOfDay = MC_DAY_START_T;         // 06:00, daylight
  g.days = 1;
  g.nightWarned = false;
  g.hordePending = false;
  g.airdropDay = 0;
  syncAirdrop(false);

  updateCameraTarget(g.camera, p.x, p.y);
  g.camera.cx = g.camera.tx;
  g.camera.cy = g.camera.ty;
  audio.ambience(Amb.Day);
}

// ── Clock: the ONE time writer ─────────────────────────────────────────────
function updateClock(dt) {
  g.timeOfDay += dt / MC_DAY_CYCLE_SEC;
  while (g.timeOfDay >= 1) {
    g.timeOfDay -= 1;
    g.days++;
    g.nightWarned = false;
    if (g.days % 10 === 0) g.hordePending = true;
  }

  // Dusk hint, once per night, inside 20:30..21:00.
  if (!g.nightWarned && g.timeOfDay >= MC_DUSK_WARN_T &&
      g.timeOfDay < MC_DUSK_WARN_END_T) {
    g.nightWarned = true;
    if ((g.days + 1) % 10 === 0) {
      toast(g.lang === 0
        ? '兽潮今晚午夜降临——回避难中心或躲进屋里！'
        : 'Horde at midnight — reach a Safe zone or get indoors!',
      HORDE_TOAST_SEC);
    } else {
      toast(g.lang === 0 ? '夜幕将至,建议撤回避难中心'
        : 'Nightfall soon — head for shelter', DUSK_TOAST_SEC);
    }
  }

  syncAirdrop(true);

  if (g.days >= WIN_DAYS) {
    g.state = 'won';
    audio.play(Sfx.confirm, 1);
    g.toast.timer = 0;
  }
}

// The crate belongs to 06:00 → 06:00; it only ever steps forward at dawn.
function syncAirdrop(announce) {
  const want = g.timeOfDay >= MC_DAY_START_T ? g.days : g.days - 1;
  if (want === g.airdropDay) return;
  const dawn = announce && g.airdropDay > 0 && want === g.airdropDay + 1;
  syncAirdropChest(g.chests, want);
  g.airdropDay = want;
  if (dawn) toast(g.lang === 0 ? '空投补给已落地' : 'Airdrop landed',
    AIRDROP_TOAST_SEC);
}

function airdropHudVisible() {
  if (g.airdropDay <= 0) return false;
  const p = airdropPos(g.airdropDay);
  for (const c of g.chests)
    if (c.x === p.x && c.y === p.y) return !chestEmpty(c);
  return false;
}

// Guards are REVEALED when the player stands in the crate's own room.
function syncAirdropGuards() {
  if (g.airdropDay <= 0 || g.inBuilding >= 0) return;
  const p = airdropPos(g.airdropDay);
  if (clampRoom(g.player.x) !== clampRoom(p.x) ||
      clampRoom(g.player.y) !== clampRoom(p.y)) return;
  const crate = g.chests.find((c) => c.x === p.x && c.y === p.y);
  if (!crate || chestEmpty(crate)) return;
  const before = g.enemies.length;
  spawnAirdropGuards(g.enemies, g.airdropDay);
  if (g.enemies.length === before) return;
  toast(g.lang === 0 ? '空投有守卫 · 重家伙守着箱子'
    : 'Guards on the airdrop — the heavy ones', AIRDROP_TOAST_SEC);
}

// ── Sleep ──────────────────────────────────────────────────────────────────
function restUntilDawn() {
  if (!canRest(g)) return;
  const s = g.survival;
  if (s.hunger.level < MC_SLEEP_FOOD_MIN || s.thirst.level < MC_SLEEP_FOOD_MIN) {
    toast(g.lang === 0 ? '太饿或太渴，睡不着（饥饿与口渴都要 ≥ 7）'
      : 'Too hungry or thirsty to sleep (need both >= 7)', 2.0);
    audio.play(Sfx.fail, 1);
    return;
  }
  const plan = restPlan(g);
  updateClock(plan.skipped * MC_DAY_CYCLE_SEC); // the ONE time writer
  restApply(g, plan);
  if (g.state === 'game') {
    toast(g.lang === 0 ? `睡到天亮 · 第 ${g.days} 天`
      : `Slept until dawn · Day ${g.days}`, 2.5);
    audio.play(Sfx.confirm, 1);
  }
}

// ── Midnight horde ─────────────────────────────────────────────────────────
function updateHorde() {
  if (!g.hordePending) return;
  g.hordePending = false;

  if (g.inBuilding >= 0) {
    toast(g.lang === 0 ? '兽潮在屋外徘徊——室内是安全的'
      : 'The horde circles outside — this building holds', HORDE_TOAST_SEC);
    return;
  }
  const d = district(Math.floor(g.lastBlockR), Math.floor(g.lastBlockC));
  if (d.tag === DistrictTag.Safe) {
    toast(g.lang === 0 ? '避难中心的灯火挡住了兽潮'
      : "The shelter's lights turn the horde away", HORDE_TOAST_SEC);
    return;
  }
  spawnHorde(g.enemies, g.player.x, g.player.y, g.days);
  addShake(SHAKE_HORDE_MAG, SHAKE_HORDE_TIME);
  toast(g.lang === 0 ? `兽潮！第 ${g.days} 天午夜`
    : `HORDE! Midnight of day ${g.days}`, HORDE_TOAST_SEC);
  audio.play(Sfx.horde, 1);
}

// ── Input (no diagonal: one axis at a time) ───────────────────────────────
function updateInput() {
  let dirR = 0, dirC = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dirR = -1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dirR += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dirC = -1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dirC += 1;

  if (dirR !== 0 && dirC !== 0) {
    if (g.player.lastDirR !== 0 && g.player.lastDirC === 0) dirC = 0;
    else dirR = 0;
  }
  g.player.moving = dirR !== 0 || dirC !== 0;
  if (g.player.moving) {
    g.player.lastDirC = dirC;
    g.player.lastDirR = dirR;
  }
  return { dirR, dirC };
}

// ── District + room-crossing alert ─────────────────────────────────────────
function updateDistrictAndRoom(dt) {
  if (g.inBuilding >= 0) {
    return { rr: g.lastRoomR, rc: g.lastRoomC, roomChanged: false };
  }
  const rc = clampRoom(g.player.x);
  const rr = clampRoom(g.player.y);
  const bc = Math.floor(rc / 5), br = Math.floor(rr / 5);
  if (br !== g.lastBlockR || bc !== g.lastBlockC) {
    g.lastBlockR = br;
    g.lastBlockC = bc;
    g.bannerTimer = BANNER_SHOW + BANNER_FADE;
  }
  g.bannerTimer = Math.max(0, g.bannerTimer - dt);

  const roomChanged = rr !== g.lastRoomR || rc !== g.lastRoomC;
  g.lastRoomR = rr;
  g.lastRoomC = rc;
  return { rr, rc, roomChanged };
}

// ── Movement + sprint ──────────────────────────────────────────────────────
function updateMovement(p, dirC, dirR, dt, halfW, drawH, speedFactor,
  blocked, useRoomWalls) {
  if (dirC === 0 && dirR === 0) return;
  const step = MOVE_SPEED * speedFactor * dt;
  const topY = p.y, botY = p.y + drawH;

  if (dirC !== 0) {
    const nx = p.x + dirC * step;
    const testX = dirC > 0 ? nx + halfW : nx - halfW;
    const roomWall = useRoomWalls &&
      (isWallAt(testX, topY) || isWallAt(testX, botY));
    if (!roomWall && !blocked(nx - halfW, topY, nx + halfW, botY)) p.x = nx;
  }
  if (dirR !== 0) {
    const ny = p.y + dirR * step;
    const testY = dirR > 0 ? ny + drawH : ny;
    const roomWall = useRoomWalls &&
      (isWallAt(p.x - halfW, testY) || isWallAt(p.x + halfW, testY));
    if (!roomWall && !blocked(p.x - halfW, ny, p.x + halfW, ny + drawH)) p.y = ny;
  }
  p.x = clamp(p.x, 0, WORLD_PX - 0.01);
  p.y = clamp(p.y, 0, WORLD_PX - 0.01);
}

function updateSprint(dirR, dirC, dt) {
  const wantSprint = keys.has('ControlLeft') || keys.has('ControlRight');
  const sprint = g.player.moving && wantSprint && canSprint(g.survival);
  const speedFactor = sprint ? MC_SPRINT_FACTOR : 1;

  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  const before = { x: g.player.x, y: g.player.y };

  const blocked = (l, t, r, b) => {
    const p = g.player;
    const cl = p.x - halfW, cr = p.x + halfW, ct = p.y, cb = p.y + drawH;
    if (g.inBuilding >= 0) return interiorBlocked(g, l, t, r, b);
    return blockedByWorldEntities(g.chests, l, t, r, b, cl, ct, cr, cb) ||
      blockedByBuildings(g.buildings, l, t, r, b, cl, ct, cr, cb);
  };
  updateMovement(g.player, dirC, dirR, dt, halfW, drawH, speedFactor,
    blocked, g.inBuilding < 0);

  if (g.inBuilding >= 0) clampInterior(g, halfW, drawH);
  return { before, sprint };
}

// ── Player melee ───────────────────────────────────────────────────────────
function spawnSlash() {
  const f = faceVec(g.player.dir);
  const names = ['down', 'up', 'left', 'right'];
  g.fx.push({
    kind: 'slash', t: 0,
    x: g.player.x + f.x * FX_SLASH_PUSH,
    y: g.player.y + (Assets.sprites ? Assets.sprites.drawHeight : 72) * 0.5 +
      f.y * FX_SLASH_PUSH,
    dirName: names[g.player.dir],
  });
}

function spawnImpact(x, y, killed) {
  g.fx.push({ kind: 'impact', t: 0, x, y, kill: killed });
  const n = killed ? FX_SPARKS_KILL : FX_SPARKS_HIT;
  for (let i = 0; i < n; i++) g.fx.push({ kind: 'spark', t: 0, x, y });
}

function updateAttackFx(dt) {
  if (g.fx.length === 0) return;
  const life = { slash: FX_SLASH_LIFE, impact: FX_IMPACT_LIFE, spark: FX_SPARK_LIFE };
  for (const fx of g.fx) fx.t += dt;
  g.fx = g.fx.filter((fx) => fx.t < life[fx.kind]);
}

function updateCombat(dt) {
  g.attackCd = Math.max(0, g.attackCd - dt);
  g.player.attackFlash = Math.max(0, g.player.attackFlash - dt);
  g.player.hurtFlash = Math.max(0, g.player.hurtFlash - dt);
  updateAttackFx(dt);

  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  const st = g.inv.slots[g.inv.selected];
  const armed = st.count > 0 && itemDef(st.type).cat === ItemCategory.Weapon;
  const wd = armed ? itemDef(st.type) : null;

  if (g.attackNow) {
    g.attackNow = false;
    if (g.attackCd <= 0) {
      g.attackCd = armed ? wd.cd : PLAYER_ATTACK_CD;
      g.player.attackFlash = PLAYER_ATTACK_FLASH;
      audio.play(Sfx.swing, 1);
      const flashBefore = g.enemies.map((e) => (e.hitFlash > 0 ? 1 : 0));
      spawnSlash();
      const hits = playerAttack(g.enemies, g.groundItems, g.player.x,
        g.player.y, g.player.dir, drawH, g.darkness,
        armed ? wd.damage : PLAYER_ATTACK_DMG,
        armed ? wd.range : ATTACK_RANGE);
      if (hits > 0) {
        let killed = false;
        for (let i = 0; i < g.enemies.length; i++) {
          const e = g.enemies[i];
          if (flashBefore[i] || e.hitFlash <= 0) continue;
          spawnImpact(e.x, e.y + drawH * 0.5, !e.alive);
          killed = killed || !e.alive;
        }
        audio.play(killed ? Sfx.kill : Sfx.hit, 1);
        addHitStop(killed ? HIT_STOP_KILL : HIT_STOP_HIT);
        addShake(killed ? SHAKE_KILL_MAG : SHAKE_HIT_MAG,
          killed ? SHAKE_KILL_TIME : SHAKE_HIT_TIME);
        if (armed && consumeDurability(g.inv, g.inv.selected, hits)) {
          audio.play(Sfx.fail, 1);
          toast(g.lang === 0 ? '武器已损坏' : 'Weapon broke!', 1.6);
        }
      }
    }
  }
}

function updateSurvivalStep(dt, before, sprint) {
  let sprintMeters = 0;
  if (sprint) {
    const dx = g.player.x - before.x, dy = g.player.y - before.y;
    sprintMeters = Math.sqrt(dx * dx + dy * dy) * METERS_PER_PX;
    const d = district(Math.floor(g.lastBlockR), Math.floor(g.lastBlockC));
    if (d.tag === DistrictTag.Hazard) sprintMeters *= HAZARD_EXHAUST_MULT;
  }
  updateSurvival(g.survival, sprintMeters, dt);
}

// ── Fire + traps (resolve BEFORE the AI) ───────────────────────────────────
function updateTraps() {
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  for (let i = 0; i < g.groundItems.length;) {
    if (g.groundItems[i].type !== ItemType.BearTrap) { i++; continue; }
    let snapped = false, killed = false;
    for (const e of g.enemies) {
      if (!e.alive || !trapSnaps(g.groundItems[i], e, halfW, drawH)) continue;
      snapped = true;
      if (e.hp <= 0) {
        e.alive = false;
        spawnCorpseLootSafe(e, drawH);
        killed = true;
      }
      break;
    }
    if (!snapped) { i++; continue; }
    g.groundItems.splice(i, 1);
    audio.play(killed ? Sfx.kill : Sfx.hit, 1);
    toast(g.lang === 0 ? '捕兽夹咬住了感染者' : 'The trap snapped shut', 1.2);
  }
}

// spawnCorpseLoot pushes into g.groundItems — the same vector we index,
// which is why every scan below re-indexes instead of holding a reference.
function spawnCorpseLootSafe(e, drawH) {
  spawnCorpseLoot(e, g.groundItems, g.darkness, drawH);
}

function updateCampfireBurn(dt) {
  if (!burnGate(g.darkness, true)) return;
  g.campfireBurnCd += dt;
  let burnedOut = false;
  while (g.campfireBurnCd >= CAMPFIRE_BURN_TICK_SEC) {
    g.campfireBurnCd -= CAMPFIRE_BURN_TICK_SEC;
    for (let i = 0; i < g.groundItems.length;) {
      const it = g.groundItems[i];
      if (it.type !== ItemType.Campfire || it.durability <= 0) { i++; continue; }
      if (--it.durability > 0) { i++; continue; }
      g.groundItems.splice(i, 1);
      burnedOut = true;
    }
  }
  if (burnedOut) toast(g.lang === 0 ? '篝火熄灭了' : 'The campfire burned out',
    CAMPFIRE_OUT_TOAST_SEC);
}

function updateFirePatches(dt) {
  if (g.groundItems.length === 0) return;
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  const tickDmg = MOLOTOV_DPS * CAMPFIRE_BURN_TICK_SEC;
  g.fireBurnCd += dt;
  while (g.fireBurnCd >= CAMPFIRE_BURN_TICK_SEC) {
    g.fireBurnCd -= CAMPFIRE_BURN_TICK_SEC;
    for (let i = 0; i < g.groundItems.length;) {
      const patch = firePatchCircle(g.groundItems[i]);
      if (!patch) { i++; continue; }
      const burns = (l, t, r, b) =>
        boxTouchesCircle(l, t, r, b, patch.cx, patch.cy, patch.radius);
      for (const e of g.enemies) {
        if (!e.alive || !burns(e.x - halfW, e.y, e.x + halfW, e.y + drawH)) continue;
        e.hp -= tickDmg;
        e.hitFlash = ENEMY_HIT_FLASH;
        if (e.hp <= 0) {
          e.alive = false;
          spawnCorpseLootSafe(e, drawH);
        }
      }
      const p = g.player;
      if (burns(p.x - halfW, p.y, p.x + halfW, p.y + drawH)) {
        g.survival.health = Math.max(0, g.survival.health - tickDmg);
        p.hurtFlash = PLAYER_HURT_FLASH;
        audio.play(Sfx.hurt, 1);
        addShake(SHAKE_HURT_MAG, SHAKE_HURT_TIME);
      }
      if (--g.groundItems[i].durability > 0) { i++; continue; }
      g.groundItems.splice(i, 1);
    }
  }
}

function firePatchesLive() {
  return g.groundItems.filter((it) => firePatchCircle(it));
}

// ── The enemy step: interiors skip it entirely ─────────────────────────────
function updateEnemiesStep(dt, roomChanged, rr, rc) {
  if (g.inBuilding >= 0) return true;
  updateTraps();
  updateFirePatches(dt);
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;

  const enemyDmg = updateEnemies(g.enemies, g.player.x, g.player.y,
    halfW, drawH, dt, roomChanged, rr, rc, g.darkness,
    nightDangerMul(g.days), burnGate(g.darkness, torchHeld(g.inv)),
    firePatchesLive());
  if (enemyDmg > 0) {
    g.survival.health = Math.max(0, g.survival.health - enemyDmg);
    g.player.hurtFlash = PLAYER_HURT_FLASH;
    audio.play(Sfx.hurt, 1);
    addShake(SHAKE_HURT_MAG, SHAKE_HURT_TIME);
  }
  addBleed(g.survival, bleedStacksFromBites(g.enemies));

  const d = district(Math.floor(g.lastBlockR), Math.floor(g.lastBlockC));
  if (d.tag === DistrictTag.Safe) applySafeHeal(g.survival, dt, g.darkness);
  else g.survival.safeTimer = 0;

  if (survivalDead(g.survival)) {
    g.state = 'dead';
    g.epilogue = epilogue(g.days, g.lang);
    audio.play(Sfx.death, 1);
    g.toast.timer = 0;
    g.player.frame = Frame.Idle;
    return false;
  }
  return true;
}

// ── Pickup: hold E, one swallow window per grab ────────────────────────────
function updatePickup() {
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  g.pickupIdx = groundPickupIndex(g.groundItems, g.player.x, g.player.y,
    halfW, drawH);

  const useHeld = keys.has('KeyE');
  if (!useHeld) {
    g.pickupTimer = 0;
  } else if (g.pickupTimer > 0) {
    g.pickupTimer--;
  } else if (g.pickupIdx >= 0) {
    let taken = 0;
    const firstType = g.groundItems[g.pickupIdx].type;
    for (let i = g.groundItems.length - 1; i >= 0; i--) {
      const it = g.groundItems[i];
      if (itemPlaceable(it.type) || itemThrowable(it.type)) continue;
      if (!pickupOverlap(g.player.x, g.player.y, halfW, drawH, it)) continue;
      if (invAdd(g.inv, it.type, it.durability)) {
        g.groundItems.splice(i, 1);
        taken++;
      }
    }
    g.pickupIdx = -1;
    if (taken > 0) {
      audio.play(Sfx.pickup, 1);
      const nm = itemDef(firstType)[g.lang === 0 ? 'zh' : 'en'];
      toast(taken === 1
        ? (g.lang === 0 ? `拾取 ${nm}` : `Picked up ${nm}`)
        : (g.lang === 0 ? `拾取 ${taken} 件` : `Picked up ${taken} items`), 1.6);
      g.pickupTimer = 8;
    } else {
      toast(g.lang === 0 ? '背包已满' : 'Inventory full', 1.2);
      g.pickupTimer = 24;
    }
  }
}

// ── Chest target (same reach square as loot) ───────────────────────────────
function updateChestTarget() {
  g.chestIdx = -1;
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  const list = activeChests(g);
  const l = g.player.x - halfW, r = g.player.x + halfW;
  const t = g.player.y, b = g.player.y + drawH;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const cl = c.x - ITEM_PICKUP_TOL, ct = c.y - ITEM_PICKUP_TOL;
    const cr = c.x + ITEM_BOX + ITEM_PICKUP_TOL;
    const cb = c.y + ITEM_BOX + ITEM_PICKUP_TOL;
    if (l < cr && r > cl && t < cb && b > ct) { g.chestIdx = i; return; }
  }
}

// ── Torch / campfire fuel ──────────────────────────────────────────────────
function burnTorchOne() {
  const st = g.inv.slots[g.inv.selected];
  if (st.count <= 0 || st.type !== ItemType.Torch) return;
  if (st.durability > 0 && --st.durability > 0) {
    if (st.durability === TORCH_LOW_FUEL_WARN) {
      audio.play(Sfx.fail, 1);
      toast(g.lang === 0 ? '火把燃料不足' : 'Torch fuel low', TORCH_BURN_TOAST_SEC);
    }
    return;
  }
  st.count--;
  if (st.count > 0) { st.durability = TORCH_START_DUR; return; }
  st.count = 0; st.type = ItemType.Bread; st.durability = 0;
  audio.play(Sfx.fail, 1);
  toast(g.lang === 0 ? '火把烧尽了' : 'The torch burned out', TORCH_BURN_TOAST_SEC);
}

function updateTorchBurn(dt) {
  if (!burnGate(g.darkness, torchHeld(g.inv))) return;
  g.torchBurnCd += dt;
  while (g.torchBurnCd >= TORCH_BURN_TICK_SEC) {
    g.torchBurnCd -= TORCH_BURN_TICK_SEC;
    burnTorchOne();
  }
}

// ── HUD timers + camera + animation ────────────────────────────────────────
function updateHudTimers(dt) {
  if (g.toast.timer > 0) g.toast.timer = Math.max(0, g.toast.timer - dt);
}

function updateCamera(dt) {
  const cam = g.camera;
  cam.cx -= cam.offX;
  cam.cy -= cam.offY;
  cam.offX = 0;
  cam.offY = 0;

  if (g.inBuilding >= 0) {
    cam.tx = 400;
    cam.ty = 400;
  } else {
    updateCameraTarget(cam, g.player.x, g.player.y);
  }
  const lerp = Math.min(1, dt * 8);
  cam.cx += (cam.tx - cam.cx) * lerp;
  cam.cy += (cam.ty - cam.cy) * lerp;

  if (cam.shakeTime > 0) {
    cam.shakeTime = Math.max(0, cam.shakeTime - dt);
    const falloff = cam.shakeDur > 0 ? cam.shakeTime / cam.shakeDur : 0;
    const amp = cam.shakeMag * falloff;
    cam.shakePhase += dt * 47;
    cam.offX = Math.sin(cam.shakePhase) * amp;
    cam.offY = Math.cos(cam.shakePhase * 1.37) * amp * 0.65;
    cam.cx += cam.offX;
    cam.cy += cam.offY;
    if (cam.shakeTime <= 0) { cam.shakeMag = 0; cam.shakeDur = 0; }
  }

  updateAnimation(dt);
}

function updateAnimation(dt) {
  const p = g.player;
  if (p.moving) {
    if (p.lastDirC > 0) p.dir = Dir.Right;
    else if (p.lastDirC < 0) p.dir = Dir.Left;
    else if (p.lastDirR > 0) p.dir = Dir.Down;
    else if (p.lastDirR < 0) p.dir = Dir.Up;

    p.animTimer += dt;
    if (p.animTimer >= FRAME_DURATION) {
      p.animTimer -= FRAME_DURATION;
      p.stepToggle = !p.stepToggle;
      p.frame = p.stepToggle ? Frame.StepLeft : Frame.StepRight;
    }
  } else {
    p.frame = Frame.Idle;
    p.animTimer = 0;
  }
  if (p.moving && p.stepToggle !== g.lastStepToggle) {
    g.lastStepToggle = p.stepToggle;
    audio.play(Sfx.step, 0.92 + Math.random() * 0.15);
  }
}

// ── The E verb chain ───────────────────────────────────────────────────────
function findThrowLanding(range, minRange) {
  const f = faceVec(g.player.dir);
  const sp = Assets.sprites;
  const drawH = sp ? sp.drawHeight : 72;
  const cx0 = g.player.x;
  const cy0 = g.player.y + drawH * 0.5;
  for (let d = range; d >= minRange; d -= 10) {
    const px = cx0 + f.x * d;
    const py = cy0 + f.y * d;
    if (isWallAt(px, py)) continue;
    let inB = false;
    for (const b of g.buildings)
      if (px >= b.x && px < b.x + 150 && py >= b.y && py < b.y + 116) {
        inB = true;
        break;
      }
    if (inB) continue;
    if (px < ITEM_BOX * 0.5 || py < ITEM_BOX * 0.5 ||
        px > WORLD_PX - ITEM_BOX * 0.5 || py > WORLD_PX - ITEM_BOX * 0.5) continue;
    return { x: px, y: py };
  }
  return null;
}

function placeTrap() {
  const st = g.inv.slots[g.inv.selected];
  if (st.count <= 0 || !itemPlaceable(st.type)) return false;
  if (g.inBuilding >= 0) {
    toast(g.lang === 0 ? '室内无法放置' : "Can't set that indoors", 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  const sp = Assets.sprites;
  const drawH = sp ? sp.drawHeight : 72;
  const what = st.type;
  g.groundItems.push({
    type: what,
    x: g.player.x - ITEM_BOX * 0.5,
    y: g.player.y + drawH * 0.5 - ITEM_BOX * 0.5,
    durability: itemDef(what).dur,
  });
  st.count--;
  if (st.count <= 0) { st.count = 0; st.type = ItemType.Bread; st.durability = 0; }
  toast(g.lang === 0
    ? (what === ItemType.Campfire ? '篝火已点燃（会烧完）' : '捕兽夹已布下（一次性）')
    : (what === ItemType.Campfire ? 'Campfire lit (burns down)' : 'Trap armed (one use)'),
  1.4);
  audio.play(Sfx.confirm, 1);
  return true;
}

function throwMolotov() {
  const st = g.inv.slots[g.inv.selected];
  if (st.count <= 0 || st.type !== ItemType.Molotov) return false;
  if (g.inBuilding >= 0) {
    toast(g.lang === 0 ? '室内无法投掷' : "Can't throw that indoors", 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  const land = findThrowLanding(MOLOTOV_THROW_RANGE, MOLOTOV_PATCH_RADIUS + 40);
  if (!land) {
    toast(g.lang === 0 ? '前面被挡住了' : "Something's in the way", 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  g.groundItems.push({
    type: ItemType.Molotov, x: land.x - ITEM_BOX * 0.5,
    y: land.y - ITEM_BOX * 0.5, durability: MOLOTOV_START_DUR,
  });
  st.count--;
  if (st.count <= 0) { st.count = 0; st.type = ItemType.Bread; st.durability = 0; }
  toast(g.lang === 0 ? '燃烧瓶投出去了' : 'Molotov away', 1.4);
  audio.play(Sfx.confirm, 1);
  return true;
}

function throwRattle() {
  const st = g.inv.slots[g.inv.selected];
  if (st.count <= 0 || st.type !== ItemType.Rattle) return false;
  if (g.inBuilding >= 0) {
    toast(g.lang === 0 ? '室内无法投掷' : "Can't ring that indoors", 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  const myR = clampRoom(g.player.y), myC = clampRoom(g.player.x);
  const inMyRoom = (e) => clampRoom(e.y) === myR && clampRoom(e.x) === myC;
  let alerted = 0, foolable = 0;
  for (const e of g.enemies) {
    if (!e.alive || !e.alerted || !inMyRoom(e)) continue;
    alerted++;
    if (enemyFallsForRattle(e.id)) foolable++;
  }
  if (alerted === 0 || foolable === 0) {
    toast(alerted === 0
      ? (g.lang === 0 ? '没有可引开的目标' : 'Nothing to divert')
      : (g.lang === 0 ? '重家伙不吃这一套' : "The heavy ones don't fall for it"), 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  const land = findThrowLanding(RATTLE_THROW_RANGE, RATTLE_MIN_RANGE);
  if (!land) {
    toast(g.lang === 0 ? '前面被挡住了' : "Something's in the way", 1.4);
    audio.play(Sfx.fail, 1);
    return true;
  }
  for (const e of g.enemies) {
    if (!e.alive || !e.alerted || !inMyRoom(e)) continue;
    e.divertTimer = RATTLE_DIVERT_SEC;
    e.divertX = land.x;
    e.divertY = land.y;
  }
  st.count--;
  if (st.count <= 0) { st.count = 0; st.type = ItemType.Bread; st.durability = 0; }
  toast(g.lang === 0 ? '响罐!感染者被声音引开了' : "Rattle! They're drawn to the noise", 1.4);
  audio.play(Sfx.confirm, 1);
  return true;
}

// One-key chest looting (the slice's stand-in for the C++ transfer modal).
function openChest() {
  const list = activeChests(g);
  const c = list[g.chestIdx];
  if (!c) return;
  if (chestEmpty(c)) {
    toast(g.lang === 0 ? '空箱子' : 'Empty chest', 1.2);
    audio.play(Sfx.fail, 1);
    return;
  }
  let taken = 0;
  for (const slot of c.slots) {
    while (slot.count > 0) {
      if (!invAdd(g.inv, slot.type, slot.durability)) break;
      slot.count--;
      taken++;
    }
    if (slot.count === 0) slot.durability = 0;
  }
  if (taken > 0) {
    audio.play(Sfx.pickup, 1);
    toast(g.lang === 0 ? `拾取 ${taken} 件` : `Picked up ${taken} items`, 1.6);
  } else {
    toast(g.lang === 0 ? '背包已满' : 'Inventory full', 1.2);
    audio.play(Sfx.fail, 1);
  }
}

function onEKey() {
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  // Indoors: the exit mat sits ABOVE the containers.
  if (g.inBuilding >= 0 && onExitMat(g, halfW, drawH)) {
    const ev = exitBuilding(g);
    if (ev) { audio.play(Sfx[ev.sfx] ?? Sfx.confirm, 1); toast(ev.toast, ev.toastSec); }
    return;
  }
  if (g.pickupIdx >= 0) {
    return; // the held-E poll in updatePickup owns this frame
  }
  if (g.chestIdx >= 0) {
    openChest();
    return;
  }
  if (g.buildingIdx >= 0) {
    const sp = Assets.sprites;
    const ev = enterBuilding(g, g.buildingIdx,
      sp ? sp.halfWidth : 30, sp ? sp.drawHeight : 72);
    if (ev) { audio.play(Sfx[ev.sfx] ?? Sfx.confirm, 1); toast(ev.toast, ev.toastSec); }
    return;
  }
  const st = g.inv.slots[g.inv.selected];
  if (st.count > 0 && itemPlaceable(st.type)) { placeTrap(); return; }
  if (st.count > 0 && itemThrowable(st.type)) {
    if (st.type === ItemType.Rattle) throwRattle();
    else throwMolotov();
    return;
  }
  if (useSelected(g.inv, g.survival)) {
    audio.play(Sfx.use, 1);
    const nm = itemDef(st.type)[g.lang === 0 ? 'zh' : 'en'];
    toast(g.lang === 0 ? `使用 ${nm}` : `Used ${nm}`, 1.6);
  } else {
    audio.play(Sfx.fail, 1);
    const d = st.count > 0 ? itemDef(st.type) : null;
    const craftInput = d && (d.cat === ItemCategory.Material ||
      d.cat === ItemCategory.Weapon);
    toast(g.lang === 0
      ? (craftInput ? '无法使用 — 可在 C 制作' : '无法使用')
      : (craftInput ? "Can't use it - craft with C" : "Can't use that"), 1.2);
  }
}

// ── The 24-step frame ──────────────────────────────────────────────────────
function updateGame(dt) {
  updateClock(dt);
  updateTorchBurn(dt);
  updateCampfireBurn(dt);
  const { dirR, dirC } = updateInput();
  const { rr, rc, roomChanged } = updateDistrictAndRoom(dt);
  updateHorde();
  syncAirdropGuards();
  const { before, sprint } = updateSprint(dirR, dirC, dt);
  updateCombat(dt);
  updateSurvivalStep(dt, before, sprint);
  if (!updateEnemiesStep(dt, roomChanged, rr, rc)) return;
  updatePickup();
  updateChestTarget();
  const sp = Assets.sprites;
  updateBuildingTarget(g, sp ? sp.halfWidth : 30, sp ? sp.drawHeight : 72);
  updateHudTimers(dt);
  updateCamera(dt);
}

// ── HUD state computed each frame ──────────────────────────────────────────
function updateHudState() {
  g.darkness = darkness(g.timeOfDay);

  // airdrop compass chip
  g.airdrop = null;
  if (airdropHudVisible()) {
    const from = g.inBuilding >= 0 ? { x: g.outX, y: g.outY }
      : { x: g.player.x, y: g.player.y };
    const b = airdropBearing(from, airdropPos(g.airdropDay));
    const guards = airdropGuardsLeft(g.enemies, g.airdropDay);
    g.airdrop = { deg: b.deg, guards, label: airdropLabel(g.lang, b, guards) };
  }

  // contextual sleep hint (only where R actually works)
  g.sleepHint = canRest(g)
    ? (g.lang === 0 ? '按 R 睡到天亮' : 'R: sleep till dawn') : '';

  // district banner: name + the tag line, alpha ramped in fast / out last
  if (g.bannerTimer > 0 && g.inBuilding < 0) {
    const d = district(g.lastBlockR, g.lastBlockC);
    let sub = '';
    if (d.tag === DistrictTag.Safe) {
      sub = g.lang === 0 ? '—— 安全区 · 可休息回血 ——' : '— Safe Zone · rest heals —';
    } else if (d.tag === DistrictTag.Hazard) {
      sub = g.lang === 0 ? '—— 污染区 · 疾跑消耗翻倍 · 掉落更多 ——'
        : '— Hazard Zone · sprint costs ×2 · richer loot —';
    }
    g.banner = {
      name: d[g.lang === 0 ? 'zh' : 'en'],
      sub,
      alpha: bannerAlpha(),
    };
  } else {
    g.banner = null;
  }
}

function updateHudAlpha(dt) {
  const sp = Assets.sprites;
  const halfW = sp ? sp.halfWidth : 30;
  const drawH = sp ? sp.drawHeight : 72;
  const hL = 16, hT = 14, hR = 16 + 64 + 160, hB = 14 + 4 * 22 - (22 - 14);
  const p = g.player;
  const overlap = (p.x - halfW) < hR && (p.x + halfW) > hL &&
    p.y < hB && (p.y + drawH) > hT;
  const target = overlap ? 40 : 255;
  const k = Math.min(1, dt * 10);
  if (g.state === 'game') g.hudAlpha += (target - g.hudAlpha) * k;
}

// ── Drawing ────────────────────────────────────────────────────────────────
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function drawGame() {
  updateHudState();
  drawWorldPass(ctx, g);
  drawHud(ctx, g);
  drawHotbar(ctx, g);
  drawAirdropChip(ctx, g);
  drawSleepHint(ctx, g);
  drawToast(ctx, g);
  drawDistrictBanner(ctx, g);
  if (g.invOpen) drawInventoryPanel(ctx, g);
}

function bannerAlpha() {
  if (g.bannerTimer <= 0) return 0;
  const total = BANNER_SHOW + BANNER_FADE;
  const elapsed = total - g.bannerTimer;
  const fadeIn = Math.min(1, elapsed / 0.25);
  const fadeOut = Math.min(1, g.bannerTimer / BANNER_FADE);
  return 255 * fadeIn * fadeOut;
}

function drawInventoryPanel(c, g2) {
  const a = 1;
  c.fillStyle = 'rgba(0,0,0,0.7)';
  c.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  c.textBaseline = 'top';
  c.textAlign = 'center';
  c.font = '24px ApocSans';
  c.fillStyle = 'rgb(240,200,80)';
  c.fillText(g2.lang === 0 ? '背包（点击槽位与选中栏交换）'
    : 'Backpack (click a slot to swap)', 400, 150);
  c.font = '14px ApocSans';
  c.fillStyle = 'rgb(170,170,180)';
  c.fillText(g2.lang === 0 ? 'B 或 Esc 关闭' : 'B or Esc to close', 400, 186);
  c.textAlign = 'left';

  for (let i = 0; i < g2.inv.slots.length; i++) {
    const col = i % 9, row = Math.floor(i / 9);
    const x = 186 + col * 48, y = 230 + row * 48;
    const st = g2.inv.slots[i];
    c.fillStyle = 'rgba(24,24,30,225)';
    c.fillRect(x, y, 44, 44);
    c.strokeStyle = i === g2.inv.selected ? 'rgb(240,200,80)'
      : (col < 9 && row === 0 ? 'rgb(120,120,130)' : 'rgb(75,75,85)');
    c.lineWidth = i === g2.inv.selected ? 3 : 1.5;
    c.strokeRect(x + 1, y + 1, 42, 42);
    if (st.count > 0) {
      const icon = Assets.itemIcons[st.type];
      if (icon) {
        const sc = Math.min(32 / icon.width, 32 / icon.height);
        c.drawImage(icon, x + 6, y + 6, icon.width * sc, icon.height * sc);
      } else {
        c.fillStyle = `rgb(${itemDef(st.type).color.join(',')})`;
        c.fillRect(x + 6, y + 6, 32, 32);
      }
      if (st.count > 1) {
        c.font = '13px ApocSans';
        c.fillStyle = '#fff';
        c.textAlign = 'right';
        c.fillText(String(st.count), x + 40, y + 28);
        c.textAlign = 'left';
      }
    }
  }
}

function drawMenu() {
  ctx.fillStyle = '#14141e';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = '64px ApocSans';
  ctx.fillStyle = 'rgb(220,80,60)';
  ctx.fillText('APOCALYPSE', 400, 180);
  ctx.font = '24px ApocSans';
  ctx.fillStyle = 'rgb(230,225,210)';
  ctx.fillText(g.lang === 0 ? '末日生存 · 网页垂直切片' : 'Survival · web vertical slice',
    400, 270);

  const rows = g.lang === 0
    ? ['开始游戏', '语言 Language: 中文']
    : ['Start Game', 'Language: English'];
  ctx.font = '30px ApocSans';
  for (let i = 0; i < rows.length; i++) {
    const hover = g.menuHover === i;
    ctx.fillStyle = hover ? 'rgb(255,255,0)' : '#ffffff';
    ctx.fillText(`${hover ? '> ' : '   '}${rows[i]}   <`, 400, 380 + i * 64);
  }
  ctx.font = '16px ApocSans';
  ctx.fillStyle = 'rgb(150,150,160)';
  ctx.fillText(g.lang === 0
    ? 'WASD 移动 · Ctrl 冲刺 · 空格 攻击 · E 互动 · R 睡觉 · B 背包 · 1-9 选槽 · Esc 暂停 · M 静音'
    : 'WASD move · Ctrl sprint · Space attack · E interact · R sleep · B bag · 1-9 slots · Esc pause · M mute',
  400, 560);
  ctx.fillText(g.lang === 0 ? '点击"开始游戏"或按 Enter' : 'Click "Start Game" or press Enter',
    400, 610);
  ctx.textAlign = 'left';
}

function drawIntro() {
  ctx.fillStyle = 'rgba(0,0,0,0.886)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  const page = INTRO[g.introPage];
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = `${g.lang === 0 ? 20 : 18}px ApocSans`;
  ctx.fillStyle = 'rgb(238,238,244)';
  wrapText(ctx, page[g.lang === 0 ? 'zh' : 'en'], 400, 340, 640, 30);
  ctx.font = '14px ApocSans';
  ctx.fillStyle = 'rgb(140,146,160)';
  ctx.fillText(`${g.introPage + 1} / ${INTRO.length}`, 400, 430);
  ctx.fillStyle = 'rgb(190,176,120)';
  const last = g.introPage >= INTRO.length - 1;
  ctx.fillText(last
    ? (g.lang === 0 ? '任意键开始  ·  Esc 跳过' : 'Any key: begin   ·   Esc: skip')
    : (g.lang === 0 ? '任意键继续  ·  Esc 跳过' : 'Any key: next   ·   Esc: skip'),
  400, 500);
  ctx.textAlign = 'left';
}

function wrapText(c, text, cx, y, maxW, lineH) {
  const words = text.split('');
  let line = '', yy = y;
  for (const ch of words) {
    if (c.measureText(line + ch).width > maxW) {
      c.fillText(line, cx, yy);
      line = ch;
      yy += lineH;
    } else line += ch;
  }
  c.fillText(line, cx, yy);
}

function drawControls() {
  ctx.fillStyle = 'rgba(0,0,0,0.9)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = '30px ApocSans';
  ctx.fillStyle = 'rgb(240,200,80)';
  ctx.fillText(g.lang === 0 ? '操作说明' : 'Controls', 400, 90);
  const rows = g.lang === 0
    ? ['WASD / 方向键 — 移动（无对角线）', 'Ctrl — 冲刺（饥饿 ≥ 7）',
      '空格 — 挥击', 'E — 拾取 / 开箱 / 进出建筑 / 放置投掷 / 使用物品',
      'R — 夜晚在安全区或家中睡到天亮', 'B — 背包', '1-9 — 选择热键槽',
      'M — 静音', 'Esc — 暂停 / 返回']
    : ['WASD / arrows — move (no diagonal)', 'Ctrl — sprint (hunger ≥ 7)',
      'Space — swing', 'E — loot / chest / door / place / throw / use',
      'R — sleep till dawn (Safe zone or a bed)', 'B — backpack',
      '1-9 — hotbar slot', 'M — mute', 'Esc — pause / back'];
  ctx.font = '19px ApocSans';
  ctx.fillStyle = 'rgb(225,225,230)';
  for (let i = 0; i < rows.length; i++) ctx.fillText(rows[i], 400, 170 + i * 44);
  ctx.font = '16px ApocSans';
  ctx.fillStyle = 'rgb(190,176,120)';
  ctx.fillText(g.lang === 0 ? '任意键返回' : 'Any key: back', 400, 640);
  ctx.textAlign = 'left';
}

// Loading gate: the loop starts on the first paint (a blank page while57
// files stream in reads as "broken"), and draw() shows a pulse bar until
// loadAssets() settles.
let frameNo = 0;
let assetsReady = false;

function drawLoading() {
  ctx.fillStyle = '#14141e';
  ctx.fillRect(0, 0, 800, 800);
  const p = (Math.sin(frameNo / 18) + 1) * 0.5;
  ctx.fillStyle = 'rgb(58,58,72)';
  ctx.fillRect(250, 397, 300, 7);
  ctx.fillStyle = 'rgb(220,80,60)';
  ctx.fillRect(250, 397, 70 + 230 * p, 7);
}

function draw() {
  if (!assetsReady) { drawLoading(); return; }
  if (g.state === 'menu') { drawMenu(); return; }
  if (g.state === 'intro') { drawIntro(); return; }

  drawGame();
  updateHudAlpha(lastDt);

  if (g.state === 'pause') {
    if (g.controls) drawControls();
    else drawPauseOverlay(ctx, g);
  } else if (g.state === 'dead') {
    drawDeathOverlay(ctx, g);
  } else if (g.state === 'won') {
    drawWinOverlay(ctx, g);
  }
}

// ── Keyboard ───────────────────────────────────────────────────────────────
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Tab'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;

  // Mute works in every state.
  if (e.code === 'KeyM') {
    audio.setMuted(!audio.muted);
    if (audio.muted) audio.ambience(Amb.Count);
    return;
  }

  if (g.state === 'menu') {
    if (e.code === 'Enter' || e.code === 'Space') { g.state = 'intro'; g.introPage = 0; audio.play(Sfx.confirm, 1); }
    else if (e.code === 'KeyL') g.lang = g.lang === 0 ? 1 : 0;
    return;
  }
  if (g.state === 'intro') {
    if (e.code === 'Escape') startRun();
    else if (g.introPage >= INTRO.length - 1) startRun();
    else { g.introPage++; audio.play(Sfx.menumove, 1); }
    return;
  }
  if (g.state === 'dead' || g.state === 'won') {
    if (e.code === 'Escape') { g.state = 'menu'; return; }
    audio.play(Sfx.confirm, 1);
    startRun();
    return;
  }
  if (g.state === 'pause') {
    if (g.controls) { g.controls = false; return; }
    if (e.code === 'Escape') { g.state = 'game'; return; }
    return;
  }

  // state === 'game'
  if (g.invOpen) {
    if (e.code === 'KeyB' || e.code === 'Escape') { g.invOpen = false; return; }
  }
  if (e.code === 'Escape') {
    if (g.invOpen) { g.invOpen = false; return; }
    g.state = 'pause';
    g.pauseHover = -1;
    g.controls = false;
    g.attackNow = false;
    return;
  }
  if (e.code === 'KeyB') { g.invOpen = !g.invOpen; audio.play(Sfx.menumove, 1); return; }
  if (e.code === 'KeyE') { onEKey(); return; }
  if (e.code === 'KeyR') { restUntilDawn(); return; }
  if (e.code === 'Space') { g.attackNow = true; return; }
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    if (n >= 1 && n <= 9) g.inv.selected = n - 1;
  }
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ── Mouse ──────────────────────────────────────────────────────────────────
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (800 / r.width),
    y: (e.clientY - r.top) * (800 / r.height),
  };
}

canvas.addEventListener('mousemove', (e) => {
  const { x, y } = canvasPos(e);
  g.menuHover = -1;
  g.pauseHover = -1;
  if (g.state === 'menu') {
    for (let i = 0; i < 2; i++)
      if (y >= 380 + i * 64 && y < 380 + i * 64 + 44 &&
          x > 250 && x < 550) g.menuHover = i;
  } else if (g.state === 'pause' && !g.controls) {
    for (let i = 0; i < 6; i++)
      if (y >= 330 + i * 62 && y < 330 + i * 62 + 44) g.pauseHover = i;
  }
});

canvas.addEventListener('click', (e) => {
  const { x, y } = canvasPos(e);

  if (g.state === 'menu') {
    if (g.menuHover === 0) { g.state = 'intro'; g.introPage = 0; audio.play(Sfx.confirm, 1); }
    else if (g.menuHover === 1) { g.lang = g.lang === 0 ? 1 : 0; audio.play(Sfx.menumove, 1); }
    return;
  }
  if (g.state === 'intro') {
    if (g.introPage >= INTRO.length - 1) startRun();
    else { g.introPage++; audio.play(Sfx.menumove, 1); }
    return;
  }
  if (g.state === 'pause') {
    if (g.controls) { g.controls = false; return; }
    switch (g.pauseHover) {
      case 0: g.lang = g.lang === 0 ? 1 : 0; break;
      case 1: g.state = 'game'; break;
      case 2: g.state = 'game'; toast(g.lang === 0 ? '本切片不含存档' : 'No saves in this slice', 1.6); break;
      case 3: g.state = 'game'; toast(g.lang === 0 ? '本切片不含存档' : 'No saves in this slice', 1.6); break;
      case 4: g.controls = true; break;
      case 5: g.state = 'menu'; break;
      default: break;
    }
    audio.play(Sfx.menumove, 1);
    return;
  }
  if (g.state === 'dead' || g.state === 'won') { startRun(); return; }

  if (g.invOpen) {
    for (let i = 0; i < g.inv.slots.length; i++) {
      const col = i % 9, row = Math.floor(i / 9);
      const sx = 186 + col * 48, sy = 230 + row * 48;
      if (x >= sx && x < sx + 44 && y >= sy && y < sy + 44) {
        const a = g.inv.selected, b = i;
        const tmp = g.inv.slots[a];
        g.inv.slots[a] = g.inv.slots[b];
        g.inv.slots[b] = tmp;
        audio.play(Sfx.menumove, 1);
        return;
      }
    }
  }
});

// ── Main loop: fixed 1/30 clamp, render every frame ───────────────────────
let lastT = performance.now();
let lastDt = 1 / 60;

function frame(now) {
  frameNo++;
  const dt = Math.min((now - lastT) / 1000, 1 / 30);
  lastT = now;
  lastDt = dt;

  if (g.state === 'game') {
    if (g.hitStop > 0) g.hitStop = Math.max(0, g.hitStop - dt);
    else updateGame(dt);
    // ambience bed follows the light, every frame
    audio.ambience(g.darkness > 0 ? Amb.Night : Amb.Day);
  } else if (g.state === 'menu' || g.state === 'intro') {
    audio.ambience(Amb.Count); // no bed behind the title screen
  }

  draw();
  if (params.has('debug')) {
    ctx.font = '13px monospace';
    ctx.fillStyle = '#0f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`state=${g.state} inB=${g.inBuilding} bT=${g.bannerTimer.toFixed(2)} `
      + `banner=${g.banner ? g.banner.name : 'null'} tod=${g.timeOfDay.toFixed(3)} `
      + `dmg=${g.darkness.toFixed(2)} fx=${g.fx.length} inv=${g.invOpen}`, 8, 110);
  }
  requestAnimationFrame(frame);
}

// ── Boot ───────────────────────────────────────────────────────────────────
// Validation hooks (the C++ APOC_* pattern, web edition): ?autostart=1
// skips the menu, ?tod=0.95 pins the clock, ?state=dead|won|pause frames an
// overlay, ?lang=en starts in English. Nothing runs without the query.
const params = new URLSearchParams(typeof location !== 'undefined'
  ? location.search : '');

loadAssets().then(() => {
  assetsReady = true;
  if (params.has('autostart')) {
    startRun();
    if (params.has('tod')) {
      const tod = Number(params.get('tod'));
      if (tod >= 0 && tod < 1) g.timeOfDay = tod;
    }
    if (params.get('lang') === 'en') g.lang = 1;
    const st = params.get('state');
    if (st === 'dead') { g.state = 'dead'; g.epilogue = epilogue(g.days, g.lang); }
    else if (st === 'won') g.state = 'won';
    else if (st === 'pause') g.state = 'pause';
    else if (st === 'bag') g.invOpen = true;
    // Scene hooks: stand in the first building / force one real swing.
    if (params.get('enter') === '1' && g.buildings.length) {
      enterBuilding(g, 0, 30, 72);
    }
    if (params.get('swing') === '1') {
      g.attackCd = 0;
      g.attackNow = true;
      const t = makeEnemy();
      t.id = 0xefec7;
      t.x = g.player.x + 74;
      t.y = g.player.y;
      t.hp = 1;
      t.alive = true;
      t.alerted = false;
      t.dir = Dir.Left;
      t.attackCd = 99;
      g.enemies.push(t);
      updateGame(1 / 60);
    }
    if (params.get('horde') === '1') { g.hordePending = true; updateGame(1 / 60); }
  }
});

// Start the loop immediately — assets stream in behind the loading bar.
requestAnimationFrame((t) => { lastT = t; requestAnimationFrame(frame); });

// Headless introspection: ?autostart runs are asserted through this handle.
if (typeof window !== 'undefined') {
  window.__apoc = {
    get g() { return g; },
    get frameNo() { return frameNo; },
    get assetsReady() { return assetsReady; },
    startRun,
    updateGame,
    keys,
    step(dt) { if (g.state === 'game') updateGame(dt); },
  };
}
