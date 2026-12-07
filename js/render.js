// ── World-layer rendering — port of game_render.cpp + the night composite
// (game_world_night.cpp non-shader path). Coordinates: 800×800 logical view;
// ox = 400 - camera.cx, oy = 400 - camera.cy. All colours follow
// /tmp/opencode/render-spec.md (extracted line-by-line from the C++ source).

import {
  ROOM_PX, WALL_THICK, ITEM_BOX,
  MC_NIGHT_ALPHA,
} from './config.js';
import { roomFloorColor } from './world.js';
import {
  itemDef, firePatchCircle, chestEmpty, buildingNameZh, buildingNameEn,
  BUILDING_W, BUILDING_H,
} from './items.js';
import {
  enemyVariant, enemyDrawScale, enemyMaxHp, EnemyVariant, isEliteId,
} from './enemy.js';
import { Assets } from './assets.js';

// SFML positive outline expands OUTWARD from the fill.
function strokeRectO(ctx, x, y, w, h, lw) {
  ctx.lineWidth = lw;
  ctx.strokeRect(x - lw / 2, y - lw / 2, w + lw, h + lw);
}

function poly(ctx, pts, fill, stroke, lw) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke();
  }
}

// ── Floors + walls ────────────────────────────────────────────────────────
const WT = WALL_THICK;
const SEG_L = (ROOM_PX - 160) / 2; // 320
const SEG_R = (ROOM_PX + 160) / 2; // 480

function clipVisible(ctx, x, y, w, h) {
  if (x + w < 0 || x > 800 || y + h < 0 || y > 800) return false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(Math.max(x, 0), Math.max(y, 0),
    Math.min(x + w, 800) - Math.max(x, 0),
    Math.min(y + h, 800) - Math.max(y, 0));
  ctx.clip();
  return true;
}

function drawWorld(ctx, g) {
  const ox = 400 - g.camera.cx;
  const oy = 400 - g.camera.cy;
  const camRX = g.camera.cx / ROOM_PX;
  const camRY = g.camera.cy / ROOM_PX;
  const cRx = Math.floor(camRX + 0.5);
  const cRy = Math.floor(camRY + 0.5);

  for (let rY = cRy - 1; rY <= cRy + 1; rY++) {
    for (let rX = cRx - 1; rX <= cRx + 1; rX++) {
      if (rX < 0 || rY < 0 || rX >= 25 || rY >= 25) continue;
      const sx = (rX - camRX) * ROOM_PX + 400;
      const sy = (rY - camRY) * ROOM_PX + 400;

      // Floor
      ctx.fillStyle = roomFloorColor(rY, rX);
      ctx.fillRect(sx, sy, ROOM_PX, ROOM_PX);

      // Walls, constant grey, no outline
      ctx.fillStyle = '#646464';
      const doorT = rY > 0, doorB = rY < 24, doorL = rX > 0, doorR = rX < 24;
      const wall = (x, y, w, h) => {
        if (!clipVisible(ctx, x, y, w, h)) return;
        ctx.fillRect(x, y, w, h);
        ctx.restore();
      };
      // top
      if (doorT) { wall(sx, sy, SEG_L, WT); wall(sx + SEG_R, sy, SEG_L, WT); }
      else wall(sx, sy, ROOM_PX, WT);
      // bottom
      const by = sy + ROOM_PX - WT;
      if (doorB) { wall(sx, by, SEG_L, WT); wall(sx + SEG_R, by, SEG_L, WT); }
      else wall(sx, by, ROOM_PX, WT);
      // left
      if (doorL) { wall(sx, sy, WT, SEG_L); wall(sx, sy + SEG_R, WT, SEG_L); }
      else wall(sx, sy, WT, ROOM_PX);
      // right
      const rx = sx + ROOM_PX - WT;
      if (doorR) { wall(rx, sy, WT, SEG_L); wall(rx, sy + SEG_R, WT, SEG_L); }
      else wall(rx, sy, WT, ROOM_PX);
      // corners, always solid
      wall(sx, sy, WT, WT);
      wall(sx + ROOM_PX - WT, sy, WT, WT);
      wall(sx, sy + ROOM_PX - WT, WT, WT);
      wall(sx + ROOM_PX - WT, sy + ROOM_PX - WT, WT, WT);
    }
  }
}

// ── Buildings (exterior) ──────────────────────────────────────────────────
const BK_ROOF = [
  [122, 86, 62], [88, 96, 72], [100, 116, 120],
  [86, 90, 96], [96, 84, 70], [100, 88, 112],
];
const BK_WALL = [
  [92, 74, 60], [100, 92, 70], [156, 164, 160],
  [108, 104, 96], [116, 106, 90], [124, 114, 132],
];
const BK_ROOF_BAND = [26, 16, 16, 16, 18, 30]; // HOME SHOP CLINIC WH WS CHAPEL
const BC = { Intact: 0, Stocked: 1, Ransacked: 2, Burnt: 3 };

const clampC = (v) => Math.min(Math.max(v, 0), 255);
const addC = (c, d) => [clampC(c[0] + d[0]), clampC(c[1] + d[1]), clampC(c[2] + d[2])];
const scaleC = (c, k) => [Math.floor(c[0] * k), Math.floor(c[1] * k), Math.floor(c[2] * k)];
const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
const cssa = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function buildingPalette(kind, cond) {
  let roof = BK_ROOF[kind], wall = BK_WALL[kind];
  if (cond === BC.Stocked) {
    roof = addC(roof, [16, 14, 12]);
    wall = addC(wall, [14, 12, 10]);
  } else if (cond === BC.Ransacked) {
    roof = scaleC(roof, 0.75);
    wall = scaleC(wall, 0.75);
  } else if (cond === BC.Burnt) {
    roof = [56, 48, 43];
    wall = [72, 62, 56];
  }
  return { roof, wall };
}

function drawBuilding(ctx, b, sx, sy, lang, selected) {
  const kind = b.kind, cond = b.condition;
  if (sx + BUILDING_W < 0 || sx > 800 || sy + BUILDING_H < 0 || sy > 800) return;
  const { roof, wall } = buildingPalette(kind, cond);
  const band = BK_ROOF_BAND[kind];
  const stroke = 'rgb(28,24,22)';

  // body
  ctx.fillStyle = css([wall[0] - 34, wall[1] - 30, wall[2] - 28]);
  ctx.fillRect(sx, sy + band, BUILDING_W, BUILDING_H - band);
  strokeRectO(ctx, sx, sy + band, BUILDING_W, BUILDING_H - band, 2);

  // roof shapes
  if (kind === 0) { // HOME
    poly(ctx, [[0, 26], [75, 0], [150, 26], [0, 26]].map((p) => [sx + p[0], sy + p[1]]),
      css(roof), stroke, 2);
    ctx.fillStyle = 'rgb(96,62,48)';
    ctx.fillRect(sx + 104, sy - 4, 16, 34);
    strokeRectO(ctx, sx + 104, sy - 4, 16, 34, 1);
  } else if (kind === 1) { // SHOP
    ctx.fillStyle = css(roof);
    ctx.fillRect(sx - 3, sy + 8, 156, 12);
    strokeRectO(ctx, sx - 3, sy + 8, 156, 12, 1);
    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = s % 2 === 0 ? 'rgb(152,58,50)' : 'rgb(214,200,168)';
      ctx.fillRect(sx + 33 + s * 17, sy + 56, 17, 14);
      strokeRectO(ctx, sx + 33 + s * 17, sy + 56, 17, 14, 1);
    }
    ctx.fillStyle = 'rgb(210,196,160)';
    ctx.fillRect(sx + 45, sy + 24, 60, 16);
    strokeRectO(ctx, sx + 45, sy + 24, 60, 16, 1);
  } else if (kind === 2) { // CLINIC
    ctx.fillStyle = css(roof);
    ctx.fillRect(sx - 3, sy + 4, 156, 10);
    strokeRectO(ctx, sx - 3, sy + 4, 156, 10, 1);
    ctx.fillStyle = 'rgb(238,238,232)';
    ctx.fillRect(sx + 98, sy - 10, 30, 30);
    strokeRectO(ctx, sx + 98, sy - 10, 30, 30, 1);
    ctx.fillStyle = 'rgb(198,54,48)';
    ctx.fillRect(sx + 107, sy - 5, 12, 20);
    ctx.fillRect(sx + 102, sy + 0, 22, 10);
  } else if (kind === 3) { // WAREHOUSE
    ctx.fillStyle = css(roof);
    ctx.fillRect(sx - 3, sy + 6, 156, 12);
    strokeRectO(ctx, sx - 3, sy + 6, 156, 12, 1);
    ctx.fillStyle = css([roof[0] + 18, roof[1] + 18, roof[2] + 18]);
    for (let c = 0; c < 3; c++) ctx.fillRect(sx + 14 + c * 44, sy + 7, 30, 10);
    ctx.fillStyle = 'rgb(84,88,86)';
    ctx.fillRect(sx + 43, sy + 70, 64, 46);
    strokeRectO(ctx, sx + 43, sy + 70, 64, 46, 1);
    ctx.fillStyle = 'rgb(114,118,114)';
    for (let i = 0; i < 4; i++) ctx.fillRect(sx + 45, sy + 76 + i * 10, 60, 3);
  } else if (kind === 4) { // WORKSHOP
    for (let t = 0; t < 3; t++) {
      const x0 = t * 50;
      poly(ctx, [[x0, 18], [x0 + 25, 0], [x0 + 50, 18], [x0, 18]]
        .map((p) => [sx + p[0], sy + p[1]]), css(roof), stroke, 2);
    }
    ctx.fillStyle = 'rgb(72,68,62)';
    ctx.fillRect(sx + 26, sy - 8, 10, 26);
    strokeRectO(ctx, sx + 26, sy - 8, 10, 26, 1);
    ctx.fillRect(sx + 108, sy - 14, 10, 32);
    strokeRectO(ctx, sx + 108, sy - 14, 10, 32, 1);
  } else { // CHAPEL
    poly(ctx, [[0, 30], [75, -12], [150, 30], [0, 30]]
      .map((p) => [sx + p[0], sy + p[1]]), css(roof), stroke, 2);
    ctx.fillStyle = 'rgb(138,126,146)';
    ctx.fillRect(sx + 64, sy - 26, 22, 30);
    strokeRectO(ctx, sx + 64, sy - 26, 22, 30, 1);
    ctx.fillStyle = 'rgb(70,62,78)';
    ctx.fillRect(sx + 73, sy - 44, 4, 20);
    ctx.fillRect(sx + 66, sy - 38, 18, 4);
  }

  // doors + windows
  if (kind === 2) {
    ctx.fillStyle = 'rgb(176,202,202)';
    ctx.fillRect(sx + 20, sy + 40, 58, 30);
    strokeRectO(ctx, sx + 20, sy + 40, 58, 30, 1);
    ctx.fillStyle = 'rgb(64,84,86)';
    ctx.fillRect(sx + 53, sy + 82, 44, 34);
    strokeRectO(ctx, sx + 53, sy + 82, 44, 34, 1);
  } else if (kind === 5) {
    ctx.beginPath();
    ctx.arc(sx + 55, sy + 60, 20, 0, Math.PI * 2);
    ctx.fillStyle = 'rgb(74,60,50)'; ctx.fill();
    ctx.fillStyle = 'rgb(74,60,50)';
    ctx.fillRect(sx + 55, sy + 78, 40, 38);
    strokeRectO(ctx, sx + 55, sy + 78, 40, 38, 1);
    for (const wx of [32, 104]) {
      ctx.fillStyle = 'rgb(166,176,214)';
      ctx.fillRect(sx + wx, sy + 46, 14, 36);
      strokeRectO(ctx, sx + wx, sy + 46, 14, 36, 1);
      ctx.beginPath();
      ctx.arc(sx + wx + 7, sy + 40, 7, Math.PI, 0);
      ctx.fill();
    }
  } else if (kind !== 3) {
    const doorW = kind === 4 ? 52 : 44;
    ctx.fillStyle = 'rgb(48,36,28)';
    ctx.fillRect(sx + 75 - doorW / 2, sy + 82, doorW, 34);
    strokeRectO(ctx, sx + 75 - doorW / 2, sy + 82, doorW, 34, 1);
    if (kind === 1) {
      for (const wx of [18, 86]) {
        ctx.fillStyle = 'rgba(150,170,160,210)';
        ctx.fillRect(sx + wx, sy + 44, 46, 30);
        strokeRectO(ctx, sx + wx, sy + 44, 46, 30, 1);
      }
    } else {
      for (const wx of [22, 102]) {
        ctx.fillStyle = 'rgba(150,170,160,200)';
        ctx.fillRect(sx + wx, sy + 44, 26, 20);
      }
    }
  }

  // condition overlays
  if (cond === BC.Stocked) {
    const doorW = kind === 5 ? 40 : kind === 3 ? 64 : kind === 4 ? 52 : 44;
    const doorL = sx + 75 - doorW / 2;
    for (let b2 = 0; b2 < 2; b2++) {
      ctx.fillStyle = 'rgb(122,96,62)';
      ctx.fillRect(doorL - 4, sy + 88 + b2 * 14, doorW + 8, 7);
      strokeRectO(ctx, doorL - 4, sy + 88 + b2 * 14, doorW + 8, 7, 1);
    }
    ctx.fillStyle = 'rgba(206,198,168,190)';
    ctx.fillRect(sx + 70, sy + 62, 10, 10);
  } else if (cond === BC.Ransacked) {
    for (let b2 = 0; b2 < 3; b2++) {
      ctx.fillStyle = 'rgb(92,70,50)';
      ctx.fillRect(sx + 10, sy + 40 + b2 * 12, 130, 7);
      strokeRectO(ctx, sx + 10, sy + 40 + b2 * 12, 130, 7, 1);
    }
  } else if (cond === BC.Burnt) {
    poly(ctx, [[150, band], [98, band], [150, band + 46]]
      .map((p) => [sx + p[0], sy + p[1]]), 'rgb(20,18,17)');
    poly(ctx, [[0, band], [34, band], [0, band + 26]]
      .map((p) => [sx + p[0], sy + p[1]]), 'rgb(20,18,17)');
    ctx.fillStyle = 'rgba(12,10,9,150)';
    for (let s = 0; s < 4; s++)
      ctx.fillRect(sx + 16 + s * 33, sy + band + 2, 9, BUILDING_H - band - 4);
    for (const wx of [18, 84]) {
      ctx.fillStyle = 'rgb(16,15,14)';
      ctx.fillRect(sx + wx, sy + 42, 46, 34);
      strokeRectO(ctx, sx + wx, sy + 42, 46, 34, 1);
    }
    ctx.fillStyle = 'rgb(10,9,8)';
    ctx.fillRect(sx + 53, sy + 84, 44, 32);
    strokeRectO(ctx, sx + 53, sy + 84, 44, 32, 1);
  }

  // selection highlight
  if (selected) {
    ctx.fillStyle = 'rgba(120,210,230,18)';
    ctx.fillRect(sx - 3, sy - 3, 156, 122);
    ctx.strokeStyle = 'rgba(120,210,230,230)';
    strokeRectO(ctx, sx - 3, sy - 3, 156, 122, 2);
    if (Assets.fontOk) {
      const name = lang === 0 ? buildingNameZh(b.kind) : buildingNameEn(b.kind);
      const label = lang === 0 ? `按 E 进入 · ${name}` : `E: enter · ${name}`;
      ctx.font = '14px ApocSans';
      ctx.fillStyle = 'rgba(120,210,230,235)';
      ctx.textAlign = 'center';
      ctx.fillText(label, sx + 75, sy - 20);
      ctx.textAlign = 'left';
    }
  }
}

// ── Ground items, fire patches, pickup highlight ─────────────────────────
function drawGroundItems(ctx, g, ox, oy) {
  // divert pulse (rattle rings) first, on the ground layer
  let best = null;
  for (const e of g.enemies)
    if (e.alive && e.divertTimer > 0 &&
        (!best || e.divertTimer > best.divertTimer)) best = e;
  if (best) {
    const loud = Math.min(1, best.divertTimer / 5);
    const a = 46 + 130 * loud;
    ctx.strokeStyle = `rgba(150,220,255,${a / 255})`;
    ctx.lineWidth = 2;
    for (const r of [46, 46 * 0.58]) {
      ctx.beginPath();
      ctx.arc(best.divertX + ox, best.divertY + oy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (const it of g.groundItems) {
    const sx = it.x + ox, sy = it.y + oy;
    // burning patch under a live molotov
    const patch = firePatchCircle(it);
    if (patch) {
      const fuel = it.durability / 21;
      const a = 60 + 110 * fuel;
      ctx.fillStyle = `rgba(230,96,24,${a / 255})`;
      ctx.beginPath();
      ctx.arc(patch.cx + ox, patch.cy + oy, patch.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,176,64,${a / 255})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (sx + ITEM_BOX < 0 || sx > 800 || sy + ITEM_BOX < 0 || sy > 800) continue;
    const icon = Assets.itemIcons[it.type];
    if (icon) {
      const sc = Math.min(ITEM_BOX / icon.width, ITEM_BOX / icon.height);
      const w = icon.width * sc, h = icon.height * sc;
      ctx.drawImage(icon, sx + (ITEM_BOX - w) / 2, sy + (ITEM_BOX - h) / 2, w, h);
    } else {
      ctx.fillStyle = css(itemDef(it.type).color);
      ctx.fillRect(sx, sy, ITEM_BOX, ITEM_BOX);
    }
  }

  // pickup highlight
  const i = g.pickupIdx;
  if (i >= 0 && i < g.groundItems.length) {
    const sx = g.groundItems[i].x + ox, sy = g.groundItems[i].y + oy;
    ctx.fillStyle = 'rgba(240,200,80,70)';
    ctx.fillRect(sx - 3, sy - 3, 32, 32);
    ctx.strokeStyle = 'rgba(240,200,80,230)';
    strokeRectO(ctx, sx - 3, sy - 3, 32, 32, 2);
    if (Assets.fontOk) {
      ctx.font = '14px ApocSans';
      ctx.fillStyle = 'rgba(240,200,80,230)';
      ctx.textAlign = 'center';
      ctx.fillText(g.lang === 0 ? '按住 E 拾取' : 'Hold E', sx + 13, sy - 76);
      ctx.textAlign = 'left';
    }
  }
}

// ── Chests ────────────────────────────────────────────────────────────────
function drawChests(ctx, list, ox, oy, activeIdx, lang) {
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const sx = c.x + ox, sy = c.y + oy;
    if (sx + ITEM_BOX < 0 || sx > 800 || sy + ITEM_BOX < 0 || sy > 800) continue;
    const empty = chestEmpty(c);
    const img = empty ? Assets.chestOpen : Assets.chestClosed;
    if (img) {
      const sc = ITEM_BOX / 128;
      const w = img.width * sc, h = img.height * sc;
      ctx.drawImage(img, sx + (ITEM_BOX - w) / 2, sy + ITEM_BOX - h, w, h);
    } else {
      const full = !empty;
      ctx.fillStyle = full ? 'rgb(120,86,52)' : 'rgb(74,58,44)';
      ctx.fillRect(sx, sy + 9.88, ITEM_BOX, 16.12);
      ctx.fillStyle = full ? 'rgb(146,106,66)' : 'rgb(92,70,52)';
      ctx.fillRect(sx, sy + 2.6, ITEM_BOX, 5.2);
      ctx.fillStyle = full ? 'rgb(226,190,96)' : 'rgb(120,104,80)';
      ctx.fillRect(sx + 10.92, sy + 8.84, 4.16, 4.68);
    }
    if (i === activeIdx) {
      ctx.fillStyle = 'rgba(226,190,96,60)';
      ctx.fillRect(sx - 3, sy - 3, 32, 32);
      ctx.strokeStyle = 'rgba(240,210,120,230)';
      strokeRectO(ctx, sx - 3, sy - 3, 32, 32, 2);
      if (Assets.fontOk) {
        ctx.font = '14px ApocSans';
        ctx.fillStyle = 'rgba(240,210,120,230)';
        ctx.textAlign = 'center';
        const label = empty ? (lang === 0 ? '空箱子' : 'Empty')
          : (lang === 0 ? '按 E 打开' : 'E: open');
        ctx.fillText(label, sx + 13, sy - 76);
        ctx.textAlign = 'left';
      }
    }
  }
}

// ── Entities: feet-Y sorted player + zombies ─────────────────────────────
function enemyTint(e) {
  if (e.hitFlash > 0) return [255, 110, 100];
  if (isEliteId(e.id)) return [235, 120, 110];
  switch (enemyVariant(e.id)) {
    case EnemyVariant.Runner: return [218, 194, 112];
    case EnemyVariant.Brute: return [170, 132, 96];
    default: return [150, 205, 120];
  }
}

function drawEntities(ctx, g, ox, oy) {
  const sp = Assets.sprites;
  if (!sp || !sp.ok) return;
  const hw = sp.halfWidth, dh = sp.drawHeight;
  const drawEnemies = g.inBuilding < 0;

  const list = [];
  list.push({
    feet: g.player.y + dh + oy, idx: -1,
    x: g.player.x + ox, y: g.player.y + oy,
  });
  if (drawEnemies) {
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      if (!e.alive) continue;
      const sc = enemyDrawScale(e.id);
      const sx = e.x + ox, sy = e.y + oy;
      if (sx + hw * sc < 0 || sx - hw * sc > 800 ||
          sy - dh * (sc - 1) > 800 || sy + dh * sc < 0) continue;
      list.push({ feet: sy + dh * sc, idx: i, x: sx, y: sy, sc, e });
    }
  }
  list.sort((a, b) => a.feet - b.feet);

  for (const it of list) {
    if (it.idx === -1) {
      const p = g.player;
      const tint = p.hurtFlash > 0 ? [255, 120, 120]
        : p.attackFlash > 0 ? [255, 235, 160] : null;
      sp.draw(ctx, p.dir, p.frame, it.x, it.y, tint);
    } else {
      const e = it.e;
      const sc = it.sc;
      const tint = enemyTint(e);
      // uniform scale × drawSc, feet line held: y shifts up by dh*(sc-1)
      drawScaled(ctx, sp, e.dir, e.frame, it.x, it.y - dh * (sc - 1),
        sp.frameScale * sc, tint);
      if (e.hp < enemyMaxHp(e.id)) {
        const BW = 46 * sc, BH = 5 * sc;
        const bx = it.x - BW / 2;
        const by = it.y - dh * (sc - 1) - 10;
        ctx.fillStyle = 'rgba(40,20,20,220)';
        ctx.fillRect(bx, by, BW, BH);
        const frac = Math.min(Math.max(e.hp / enemyMaxHp(e.id), 0), 1);
        ctx.fillStyle = isEliteId(e.id) ? 'rgba(230,60,70,245)'
          : 'rgba(210,60,50,240)';
        ctx.fillRect(bx, by, BW * frac, BH);
      }
    }
  }
}

function drawScaled(ctx, sp, d, f, x, y, scale, tint) {
  if (!sp.ok || !sp.boxes[d] || !sp.boxes[d][f]) return;
  const src = tint ? sp.tinted(d, f, tint[0], tint[1], tint[2]) : sp.canvases[d][f];
  if (!src) return;
  ctx.drawImage(src,
    x - sp.originX[d] * scale, y - sp.originY[d][f] * scale,
    src.width * scale, src.height * scale);
}

// ── Attack effects ───────────────────────────────────────────────────────
function drawAttackFx(ctx, g, ox, oy) {
  for (const fx of g.fx) {
    const sx = fx.x + ox, sy = fx.y + oy;
    if (fx.kind === 'slash') {
      const u = fx.t / 0.18;
      if (u > 1) continue;
      const e = 1 - (1 - u) * (1 - u);
      const scale = 0.5 * (0.94 + 0.16 * e);
      const alpha = Math.pow(1 - u, 1.15);
      const rot = (-9 + 16 * e) * Math.PI / 180;
      const img = Assets.effects[`slash_${fx.dirName}`];
      if (!img) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.drawImage(img, -img.width * scale / 2, -img.height * scale / 2,
        img.width * scale, img.height * scale);
      ctx.restore();
    } else if (fx.kind === 'impact') {
      const u = fx.t / 0.22;
      if (u > 1) continue;
      const e = 1 - (1 - u) * (1 - u);
      const scale = 0.42 * (0.70 + 0.42 * e) * (fx.kill ? 1.35 : 1);
      const alpha = Math.pow(1 - u, 1.35);
      const img = Assets.effects.impact;
      if (!img) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, sx - img.width * scale / 2, sy - img.height * scale / 2,
        img.width * scale, img.height * scale);
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'spark') {
      const u = fx.t / 0.26;
      if (u > 1) continue;
      const scale = 0.5 * (1 - 0.55 * u);
      const alpha = Math.pow(1 - u, 1.2);
      const img = Assets.effects.spark;
      if (!img) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, sx - img.width * scale / 2, sy - img.height * scale / 2,
        img.width * scale, img.height * scale);
      ctx.globalAlpha = 1;
    }
  }
}

// ── Interior ──────────────────────────────────────────────────────────────
const INTERIOR_COLORS = [
  [[64, 58, 50], [108, 102, 92]],
  [[60, 64, 52], [104, 108, 88]],
  [[58, 66, 68], [120, 136, 138]],
  [[58, 56, 54], [96, 92, 86]],
  [[54, 52, 50], [102, 94, 84]],
  [[58, 54, 64], [112, 104, 124]],
];

function drawInterior(ctx, g) {
  const b = g.buildings[g.inBuilding];
  let [floor, wall] = INTERIOR_COLORS[b.kind];
  const cond = b.condition;
  if (cond === BC.Stocked) {
    floor = [floor[0] + 16, floor[1] + 14, floor[2] + 12];
    wall = [wall[0] + 14, wall[1] + 12, wall[2] + 10];
  } else if (cond === BC.Ransacked) {
    floor = scaleC(floor, 0.8);
    wall = scaleC(wall, 0.8);
  } else if (cond === BC.Burnt) {
    floor = [38, 34, 31];
    wall = [60, 52, 48];
  }
  ctx.fillStyle = css(floor);
  ctx.fillRect(0, 0, 800, 800);
  // floor boards
  ctx.fillStyle = 'rgba(0,0,0,26)';
  for (let y = 40; y < 800; y += 64) ctx.fillRect(0, y, 800, 2);
  // exit mat
  ctx.fillStyle = 'rgb(150,120,70)';
  ctx.fillRect(340, 786, 120, 12);
  // interior walls
  ctx.fillStyle = css(wall);
  for (const r of g.interiorWalls) ctx.fillRect(r.x, r.y, r.w, r.h);
}

// ── Night overlay (non-shader composite path) ────────────────────────────
function lerpC(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t];
}

// nightSky(dark, dawn, dusk) → {top, bot}; refined against
// game_world_night.cpp nightSky() once its spec lands.
export function nightSky(nightT, dawn, dusk) {
  // night edge → midnight
  let top = lerpC([6, 9, 34], [3, 5, 22], nightT);
  let bot = lerpC([15, 19, 58], [9, 11, 40], nightT);
  if (dawn > 0) top = lerpC(top, [152, 80, 48], dawn);
  if (dusk > 0) top = lerpC(top, [46, 54, 136], dusk);
  return { top, bot };
}

export function drawNight(ctx, g) {
  if (g.darkness <= 0) return;
  const sky = nightSky(g.nightT, g.dawnTint || 0, g.duskTint || 0);
  const aTop = g.darkness * MC_NIGHT_ALPHA / 255;
  const aBot = g.darkness * MC_NIGHT_ALPHA * 0.92 / 255;
  const grad = ctx.createLinearGradient(0, 0, 0, 800);
  grad.addColorStop(0, `rgba(${sky.top[0]},${sky.top[1]},${sky.top[2]},${aTop})`);
  grad.addColorStop(1, `rgba(${sky.bot[0]},${sky.bot[1]},${sky.bot[2]},${aBot})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 800, 800);
}

// ── The full world pass ───────────────────────────────────────────────────
export function drawWorldPass(ctx, g) {
  const ox = 400 - g.camera.cx;
  const oy = 400 - g.camera.cy;
  ctx.fillStyle = 'rgb(20,20,30)';
  ctx.fillRect(0, 0, 800, 800);

  if (g.inBuilding >= 0) {
    drawInterior(ctx, g);
  } else {
    drawWorld(ctx, g);
    for (const b of g.buildings) {
      const sx = b.x + ox, sy = b.y + oy;
      drawBuilding(ctx, b, sx, sy, g.lang, false);
    }
    // selection highlight redrawn on top with its label
    if (g.buildingIdx >= 0) {
      const b = g.buildings[g.buildingIdx];
      drawBuilding(ctx, b, b.x + ox, b.y + oy, g.lang, true);
    }
  }

  const chestList = g.inBuilding >= 0
    ? g.buildings[g.inBuilding].chests : g.chests;
  drawGroundItems(ctx, g, ox, oy);
  if (g.inBuilding < 0) {
    // (buildings already drawn above their items? C++ draws buildings AFTER
    // the floor but BEFORE items — see render order; keep items on top.)
  }
  drawChests(ctx, chestList, ox, oy, g.chestIdx, g.lang);
  drawEntities(ctx, g, ox, oy);
  drawAttackFx(ctx, g, ox, oy);
  drawNight(ctx, g);
}
