// ── Building interiors — port of game_buildings.cpp ──────────────────────
// Enter/exit swaps the player into an 800×800 screen-space interior; walls
// are rebuilt on every entry. Functions return a small event {sfx, toast}
// for main.js to play/show — no audio calls in here.

import {
  ROOM_PX, WALL_THICK, ITEM_PICKUP_TOL, ITEM_BOX, Dir, Frame,
} from './config.js';
import { BUILDING_W, BUILDING_H, buildingNameZh, buildingNameEn,
  generateBuildingInterior, INTERIOR_PX, INTERIOR_DOOR_W, BK_LAYOUTS,
} from './items.js';
import { updateCameraTarget } from './world.js';

const T = WALL_THICK;
const W = INTERIOR_PX;
const GAP_L = (W - INTERIOR_DOOR_W) * 0.5; // 340
const GAP_R = GAP_L + INTERIOR_DOOR_W;     // 460

export function activeChests(g) {
  if (g.inBuilding >= 0 && g.inBuilding < g.buildings.length)
    return g.buildings[g.inBuilding].chests;
  return g.chests;
}

// ── Per-frame target selection (call AFTER pickup/chest targets) ─────────
export function updateBuildingTarget(g, halfW, drawH) {
  g.buildingIdx = -1;
  if (g.inBuilding >= 0) return;
  const l = g.player.x - halfW, r = g.player.x + halfW;
  const t = g.player.y, b = g.player.y + drawH;
  for (let i = 0; i < g.buildings.length; i++) {
    const bd = g.buildings[i];
    const bl = bd.x - ITEM_PICKUP_TOL, bt = bd.y - ITEM_PICKUP_TOL;
    const br = bd.x + BUILDING_W + ITEM_PICKUP_TOL;
    const bb = bd.y + BUILDING_H + ITEM_PICKUP_TOL;
    if (l < br && r > bl && t < bb && b > bt) { g.buildingIdx = i; return; }
  }
}

// ── Interior wall plans (kind × layout) ──────────────────────────────────
export function buildInteriorWalls(kind, layout) {
  const plan = layout >= 0 && layout < BK_LAYOUTS ? layout : 0;
  const out = [
    { x: 0, y: 0, w: 800, h: T },
    { x: 0, y: 0, w: T, h: 800 },
    { x: 784, y: 0, w: T, h: 800 },
    { x: 0, y: 784, w: GAP_L, h: T },
    { x: GAP_R, y: 784, w: 800 - GAP_R, h: T },
  ];
  const wall = (x, y, w, h) => out.push({ x, y, w, h });

  switch (kind) {
    case 0: // HOME
      if (plan === 0) { wall(470, 140, 16, 330); wall(470, 454, 314, 16); }
      else if (plan === 1) {
        wall(16, 330, 300, 16); wall(430, 330, 354, 16); wall(470, 330, 16, 200);
      } else { wall(16, 260, 300, 16); wall(420, 260, 364, 16); wall(600, 360, 16, 200); }
      break;
    case 1: // SHOP
      if (plan === 0) {
        wall(120, 260, 380, 16); wall(120, 400, 380, 16);
        wall(590, 16, 16, 104); wall(590, 200, 16, 100); wall(590, 300, 194, 16);
      } else if (plan === 1) {
        wall(200, 120, 16, 340); wall(400, 120, 16, 340); wall(600, 120, 16, 340);
        wall(100, 520, 220, 16); wall(460, 520, 240, 16);
      } else {
        wall(280, 300, 240, 80);
        wall(120, 120, 160, 16); wall(560, 120, 160, 16); wall(120, 480, 180, 16);
      }
      break;
    case 2: // CLINIC
      if (plan === 0) {
        wall(240, 16, 16, 190); wall(560, 16, 16, 190);
        wall(100, 360, 220, 16); wall(480, 360, 220, 16);
      } else if (plan === 1) {
        wall(16, 240, 200, 16); wall(584, 240, 200, 16);
        wall(16, 440, 200, 16); wall(584, 440, 200, 16);
        wall(390, 80, 16, 240);
      } else {
        wall(16, 200, 260, 16); wall(16, 380, 260, 16);
        wall(420, 300, 16, 160); wall(600, 180, 184, 16);
      }
      break;
    case 3: // WAREHOUSE (crate stacks, solid blocks)
      if (plan === 0) {
        wall(140, 180, 90, 70); wall(560, 170, 100, 60);
        wall(160, 430, 70, 80); wall(580, 450, 90, 90);
      } else if (plan === 1) {
        wall(120, 220, 240, 60); wall(440, 220, 240, 60);
        wall(120, 400, 180, 60); wall(500, 400, 240, 60);
        wall(340, 300, 120, 40);
      } else {
        wall(100, 160, 240, 40); wall(460, 160, 240, 40);
        wall(100, 340, 240, 40); wall(460, 340, 240, 40);
        wall(340, 80, 120, 40);
      }
      break;
    case 4: // WORKSHOP
      if (plan === 0) {
        wall(80, 180, 140, 16); wall(580, 180, 140, 16); wall(250, 300, 180, 60);
      } else if (plan === 1) {
        wall(120, 200, 16, 240); wall(664, 200, 16, 240);
        wall(120, 440, 200, 16); wall(480, 440, 200, 16);
        wall(300, 120, 200, 56);
      } else {
        wall(120, 120, 200, 16); wall(120, 120, 16, 260);
        wall(560, 120, 160, 16); wall(300, 420, 220, 60);
      }
      break;
    case 5: // CHAPEL
      if (plan === 0) {
        wall(340, 80, 120, 40);
        for (const y of [300, 390, 480]) { wall(200, y, 120, 16); wall(480, y, 120, 16); }
      } else if (plan === 1) {
        wall(16, 80, 180, 40);
        for (const y of [260, 360, 460]) wall(240, y, 300, 16);
      } else {
        wall(320, 80, 160, 40);
        for (const y of [220, 340]) { wall(120, y, 160, 16); wall(520, y, 160, 16); }
      }
      break;
    default: break;
  }
  return out;
}

// ── Enter / leave ────────────────────────────────────────────────────────
export function enterBuilding(g, idx, halfW, drawH) {
  if (idx < 0 || idx >= g.buildings.length) return null;
  const bd = g.buildings[idx];
  if (bd.chests.length === 0 && !bd.cleared)
    generateBuildingInterior(bd, bd.kind * 7 + idx);

  g.outX = g.player.x;
  g.outY = g.player.y;
  g.inBuilding = idx;
  g.buildingIdx = -1;
  g.interiorWalls = buildInteriorWalls(bd.kind, bd.layout);

  g.player.x = INTERIOR_PX * 0.5;      // 400 — inside the door's x band…
  g.player.y = INTERIOR_PX - 220;      // 580 — …but well above the exit mat
  g.player.lastDirC = 0;
  g.player.lastDirR = -1;
  g.player.dir = Dir.Up;
  g.player.moving = false;

  g.camera.cx = g.camera.tx = 400;
  g.camera.cy = g.camera.ty = 400;
  g.camera.shakeTime = g.camera.shakeDur = g.camera.shakeMag = 0;
  g.camera.shakeOffX = g.camera.shakeOffY = 0;

  g.chestIdx = -1;
  g.pickupIdx = -1;

  const name = g.lang === 0 ? buildingNameZh(bd.kind) : buildingNameEn(bd.kind);
  return { sfx: 'confirm',
    toast: (g.lang === 0 ? '进入 ' : 'Entered ') + name, toastSec: 1.2 };
}

export function exitBuilding(g) {
  if (g.inBuilding < 0) return null;
  const bd = g.buildings[g.inBuilding];
  g.inBuilding = -1;
  g.interiorWalls = [];
  g.player.x = g.outX;
  g.player.y = g.outY + 4;
  g.player.moving = false;
  updateCameraTarget(g.camera, g.player.x, g.player.y);
  g.camera.cx = g.camera.tx;
  g.camera.cy = g.camera.ty;
  g.camera.shakeTime = g.camera.shakeDur = g.camera.shakeMag = 0;
  g.camera.shakeOffX = g.camera.shakeOffY = 0;
  g.chestIdx = -1;
  g.pickupIdx = -1;

  const name = g.lang === 0 ? buildingNameZh(bd.kind) : buildingNameEn(bd.kind);
  return { sfx: 'menumove',
    toast: (g.lang === 0 ? '离开 ' : 'Exited ') + name, toastSec: 1.2 };
}

// ── Interior geometry ────────────────────────────────────────────────────
export function onExitMat(g, halfW, drawH) {
  return g.player.x + halfW > GAP_L &&
    g.player.x - halfW < GAP_R &&
    g.player.y + drawH > 690;
}

// Walls + the current building's chests. A box already fully inside an
// obstacle passes (a save may park you in one — never a permanent cage).
export function interiorBlocked(g, l, t, r, b) {
  const hit = (ex, ey, ew, eh) => {
    if (!(l < ex + ew && r > ex && t < ey + eh && b > ey)) return false;
    return !(l >= ex && r <= ex + ew && t >= ey && b <= ey + eh);
  };
  for (const w of g.interiorWalls)
    if (hit(w.x, w.y, w.w, w.h)) return true;
  const chests = activeChests(g);
  for (const c of chests)
    if (hit(c.x, c.y, ITEM_BOX, ITEM_BOX)) return true;
  return false;
}

// Indoor movement clamp (world grid never applies indoors).
export function clampInterior(g, halfW, drawH) {
  g.player.x = Math.min(Math.max(g.player.x, T + halfW), 800 - T - halfW);
  g.player.y = Math.min(Math.max(g.player.y, T), 800 - T - drawH);
}
