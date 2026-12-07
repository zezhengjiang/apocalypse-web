// ── Infected — port of enemy.hpp / enemy.cpp ──────────────────────────────
// Deterministic spawn, body variants derived from the id, room-entry alert,
// midnight horde and the airdrop sentries. The web slice keeps the full AI:
// chase / wander / fire avoidance / rattle diversion / room-lock / penetration
// cap are all gameplay, not decoration.
import {
  ROOMS_N, ROOM_PX, WORLD_PX, WALL_THICK, SPRITE_PX, FRAME_DURATION,
  ENEMY_HP, ENEMY_SPEED, ENEMY_DAMAGE, ENEMY_ATTACK_CD, ENEMY_FIRST_HIT_DELAY,
  ENEMY_RUNNER_CHANCE_PCT, ENEMY_BRUTE_CHANCE_PCT,
  ENEMY_RUNNER_SPEED_MULT, ENEMY_RUNNER_HP_MULT,
  ENEMY_BRUTE_SPEED_MULT, ENEMY_BRUTE_HP_MULT, ENEMY_BRUTE_DAMAGE_MULT,
  ENEMY_BRUTE_SCALE, ENEMY_BRUTE_BLEED_STACKS, ENEMY_ELITE_BLEED_STACKS,
  ENEMY_CHASE_SPEED_CAP, ENEMY_RUNNER_GAIT_MULT, ENEMY_BRUTE_GAIT_MULT,
  ENEMY_RUNNER_KNOCKBACK_MULT, ENEMY_BRUTE_KNOCKBACK_MULT,
  HORDE_EVERY_DAYS, HORDE_BASE_COUNT, HORDE_COUNT_PER_STEP,
  HORDE_SPAWN_RADIUS, HORDE_ELITE_HP_MULT, HORDE_ELITE_SCALE,
  HORDE_ELITE_KNOCKBACK_MULT, ENEMY_PLAYER_MAX_OVERLAP,
  ENEMY_HIT_FLASH, ENEMY_KNOCKBACK, TRAP_DAMAGE, TRAP_STUN_SEC,
  NIGHT_ENEMY_SPEED_MULT, NIGHT_FIRST_HIT_MULT, TORCH_NIGHT_SPEED_MULT,
  DANGER_MAX, RATTLE_ARRIVE_PX, AIRDROP_GUARD_COUNT, WIN_DAYS,
  PLAYER_ATTACK_POINT_BLANK, ITEM_BOX, TORCH_BURN_DARK_MIN, Dir, Frame,
} from './config.js';
import { hash32 } from './rng.js';
import { district, DistrictTag } from './district.js';
import { isWallAt } from './world.js';
import {
  ItemType, firePatchCircle, boxTouchesCircle, airdropPos,
} from './items.js';

const SIM_RANGE = 2400; // ~3 rooms: chase/attack window
export const ELITE_ID_BIT = 0x80000000;

export const EnemyVariant = { Shambler: 0, Runner: 1, Brute: 2 };

// ── Body type derived from the id alone (no extra fields, no save bump) ──
export function isEliteId(id) { return (id & ELITE_ID_BIT) !== 0; }

export function enemyVariantRoll(id) {
  let x = (id ^ 0x9e3779b9) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x % 100;
}

export function enemyVariant(id) {
  if (isEliteId(id)) return EnemyVariant.Shambler;
  const roll = enemyVariantRoll(id);
  if (roll < ENEMY_RUNNER_CHANCE_PCT) return EnemyVariant.Runner;
  if (roll < ENEMY_RUNNER_CHANCE_PCT + ENEMY_BRUTE_CHANCE_PCT) return EnemyVariant.Brute;
  return EnemyVariant.Shambler;
}

export function enemySpeedMul(id) {
  switch (enemyVariant(id)) {
    case EnemyVariant.Runner: return ENEMY_RUNNER_SPEED_MULT;
    case EnemyVariant.Brute: return ENEMY_BRUTE_SPEED_MULT;
    default: return 1;
  }
}
export function enemyGaitMul(id) {
  if (isEliteId(id)) return 1;
  switch (enemyVariant(id)) {
    case EnemyVariant.Runner: return ENEMY_RUNNER_GAIT_MULT;
    case EnemyVariant.Brute: return ENEMY_BRUTE_GAIT_MULT;
    default: return 1;
  }
}
export function enemyKnockbackMul(id) {
  if (isEliteId(id)) return HORDE_ELITE_KNOCKBACK_MULT;
  switch (enemyVariant(id)) {
    case EnemyVariant.Runner: return ENEMY_RUNNER_KNOCKBACK_MULT;
    case EnemyVariant.Brute: return ENEMY_BRUTE_KNOCKBACK_MULT;
    default: return 1;
  }
}
export function enemyBleedStacks(id) {
  if (isEliteId(id)) return ENEMY_ELITE_BLEED_STACKS;
  return enemyVariant(id) === EnemyVariant.Brute ? ENEMY_BRUTE_BLEED_STACKS : 0;
}
export function enemyIsHeavyBody(id) {
  if (isEliteId(id)) return true;
  return enemyVariant(id) === EnemyVariant.Brute;
}
export function enemyFearsFire(id) { return !enemyIsHeavyBody(id); }
export function enemyFallsForRattle(id) { return !enemyIsHeavyBody(id); }
export function enemyDamageMul(id) {
  return enemyVariant(id) === EnemyVariant.Brute ? ENEMY_BRUTE_DAMAGE_MULT : 1;
}
export function enemyDrawScale(id) {
  if (isEliteId(id)) return HORDE_ELITE_SCALE;
  return enemyVariant(id) === EnemyVariant.Brute ? ENEMY_BRUTE_SCALE : 1;
}
export function enemyMaxHp(id) {
  if (isEliteId(id)) return ENEMY_HP * HORDE_ELITE_HP_MULT;
  switch (enemyVariant(id)) {
    case EnemyVariant.Runner: return ENEMY_HP * ENEMY_RUNNER_HP_MULT;
    case EnemyVariant.Brute: return ENEMY_HP * ENEMY_BRUTE_HP_MULT;
    default: return ENEMY_HP;
  }
}

// ── Horde schedule ──
export function isHordeNight(day) {
  return day > 0 && day < WIN_DAYS && day % HORDE_EVERY_DAYS === 0;
}
export function hordeCount(day) {
  const step = Math.floor(day / HORDE_EVERY_DAYS) - 1;
  return HORDE_BASE_COUNT + HORDE_COUNT_PER_STEP * (step < 0 ? 0 : step);
}

// xorshift32 — deterministic per enemy id
function nextRng(s) {
  s ^= (s << 13) >>> 0; s >>>= 0;
  s ^= s >>> 17;
  s ^= (s << 5) >>> 0; s >>>= 0;
  return s;
}

function faceVec(d) {
  switch (d) {
    case Dir.Up: return { x: 0, y: -1 };
    case Dir.Left: return { x: -1, y: 0 };
    case Dir.Right: return { x: 1, y: 0 };
    default: return { x: 0, y: 1 };
  }
}

function districtAtPx(x, y) {
  const rr = Math.min(Math.max(Math.floor(y / ROOM_PX), 0), ROOMS_N - 1);
  const rc = Math.min(Math.max(Math.floor(x / ROOM_PX), 0), ROOMS_N - 1);
  return district(Math.floor(rr / 5), Math.floor(rc / 5)).tag;
}

export function makeEnemy() {
  return {
    id: 0, x: 0, y: 0, hp: 0, alive: false,
    alerted: false, bitOnce: false, bitThisFrame: false,
    dir: Dir.Down, frame: Frame.Idle,
    animTimer: 0, stepToggle: false, moving: false,
    attackCd: 0, hitFlash: 0, stunTimer: 0,
    divertTimer: 0, divertX: 0, divertY: 0,
    wanderTimer: 0, wanderC: 0, wanderR: 0,
    rng: 1,
  };
}

// ── World generation ──
export function generateEnemies(out) {
  out.length = 0;
  for (let r = 0; r < ROOMS_N; r++) {
    for (let c = 0; c < ROOMS_N; c++) {
      if (r === 12 && c === 12) continue; // spawn room is quiet
      const tag = district(Math.floor(r / 5), Math.floor(c / 5)).tag;
      if (tag === DistrictTag.Safe) continue;

      const h = hash32(r * 131 + c + 0xb0b5);
      let n = (h >>> 5) % 2; // 0..1 normal
      if (tag === DistrictTag.Hazard) n += 1;

      for (let i = 0; i < n; i++) {
        const h1 = hash32(h + i * 7919);
        const h2 = hash32(h1);
        const e = makeEnemy();
        e.id = (h1 ^ (h2 >>> 7)) & 0x7fffffff; // 31 bits: never the elite bit
        e.x = c * ROOM_PX + 100 + (h1 % 600);
        e.y = r * ROOM_PX + 100 + (h2 % 600);
        e.hp = enemyMaxHp(e.id);
        e.alive = true;
        e.attackCd = ENEMY_FIRST_HIT_DELAY;
        e.rng = (e.id | 1) >>> 0;
        e.wanderTimer = 0.4 + (nextRng(e.rng) % 160) / 100;
        out.push(e);
      }
    }
  }
}

// ── Midnight horde: a ring around the room centre, all alert from birth ──
export function spawnHorde(out, playerX, playerY, day) {
  const roomR = Math.min(Math.max(Math.floor(playerY / ROOM_PX), 0), ROOMS_N - 1);
  const roomC = Math.min(Math.max(Math.floor(playerX / ROOM_PX), 0), ROOMS_N - 1);
  const cx = roomC * ROOM_PX + ROOM_PX * 0.5;
  const cy = roomR * ROOM_PX + ROOM_PX * 0.5;

  const n = hordeCount(day);
  for (let i = 0; i < n; i++) {
    const h = hash32(day * 977 + i * 31 + 0x5eed);
    const base = (Math.PI * 2 * i) / n;
    const ang = base + ((h % 1000) / 1000 - 0.5) * 0.45;
    const rad = HORDE_SPAWN_RADIUS * (0.82 + ((h >>> 10) % 100) / 278);
    const e = makeEnemy();
    e.id = ((hash32(h ^ 0xabcd) & 0x7fffffff) | (i + 1)) >>> 0;
    e.x = Math.min(Math.max(cx + Math.cos(ang) * rad, roomC * ROOM_PX + 100),
                   roomC * ROOM_PX + 700);
    e.y = Math.min(Math.max(cy + Math.sin(ang) * rad, roomR * ROOM_PX + 100),
                   roomR * ROOM_PX + 700);
    if (isWallAt(e.x, e.y + SPRITE_PX * 0.5)) { e.x = cx; e.y = cy; }
    e.hp = enemyMaxHp(e.id);
    e.alive = true;
    e.alerted = true;
    e.attackCd = ENEMY_FIRST_HIT_DELAY;
    e.rng = (e.id | 1) >>> 0;
    e.wanderTimer = 0.4;
    out.push(e);
  }

  const boss = makeEnemy();
  boss.id = ((hash32(day * 7919 + 0xb055) & 0x7fffffff) | ELITE_ID_BIT) >>> 0;
  const dx = playerX - cx, dy = playerY - cy;
  const dlen = Math.sqrt(dx * dx + dy * dy);
  const ox = dlen > 1 ? -dx / dlen : 0;
  const oy = dlen > 1 ? -dy / dlen : -1;
  boss.x = Math.min(Math.max(cx + ox * 190, roomC * ROOM_PX + 100),
                    roomC * ROOM_PX + 700);
  boss.y = Math.min(Math.max(cy + oy * 190, roomR * ROOM_PX + 100),
                    roomR * ROOM_PX + 700);
  if (isWallAt(boss.x, boss.y + SPRITE_PX * 0.5)) { boss.x = cx; boss.y = cy; }
  boss.hp = enemyMaxHp(boss.id);
  boss.alive = true;
  boss.alerted = true;
  boss.attackCd = ENEMY_FIRST_HIT_DELAY * 2;
  boss.rng = (boss.id | 1) >>> 0;
  boss.wanderTimer = 0.4;
  out.push(boss);
}

// ── Airdrop sentries ──
export function airdropGuarded(day) {
  if (day <= 0) return false;
  const p = airdropPos(day);
  const r = Math.min(Math.max(Math.floor(p.y / ROOM_PX), 0), ROOMS_N - 1);
  const c = Math.min(Math.max(Math.floor(p.x / ROOM_PX), 0), ROOMS_N - 1);
  return district(Math.floor(r / 5), Math.floor(c / 5)).tag !== DistrictTag.Safe;
}

export function airdropGuardId(day, i) {
  let s = ((hash32(day * 7919 + i * 131 + 0xa1d0) & 0x7fffffff) | 1) >>> 0;
  for (let k = 0; k < 512 && enemyVariant(s) !== EnemyVariant.Brute; k++)
    s = ((hash32(s) & 0x7fffffff) | 1) >>> 0;
  return s;
}

export function spawnAirdropGuards(out, day) {
  if (!airdropGuarded(day)) return;
  const crate = airdropPos(day);
  const roomR = Math.min(Math.max(Math.floor(crate.y / ROOM_PX), 0), ROOMS_N - 1);
  const roomC = Math.min(Math.max(Math.floor(crate.x / ROOM_PX), 0), ROOMS_N - 1);
  const baseX = roomC * ROOM_PX;
  const baseY = roomR * ROOM_PX;

  const DEG = Math.PI / 180;
  let px = 0, py = 0;
  for (let i = 0; i < AIRDROP_GUARD_COUNT; i++) {
    const h = hash32(day * 7919 + i * 131 + 0x5eed);
    let x, y;
    if (i === 0) {
      const ang = (110 + (h % 16) - 7) * DEG;
      const rad = 110 + ((h >>> 5) % 31);
      x = crate.x + Math.cos(ang) * rad;
      y = crate.y + Math.sin(ang) * rad;
    } else {
      x = px - 120 + ((h >>> 3) % 51) - 25;
      y = py - 50 + ((h >>> 9) % 41) - 20;
    }
    px = Math.min(Math.max(x, baseX + 100), baseX + 700);
    py = Math.min(Math.max(y, baseY + 100), baseY + 700);

    const id = airdropGuardId(day, i);
    let posted = false;
    for (const e of out) if (e.id === id) { posted = true; break; }
    if (posted) continue;

    const e = makeEnemy();
    e.id = id;
    e.x = px;
    e.y = py;
    e.hp = enemyMaxHp(e.id);
    e.alive = true;
    e.alerted = true;
    e.attackCd = ENEMY_FIRST_HIT_DELAY;
    e.rng = (e.id | 1) >>> 0;
    e.wanderTimer = 0.4 + (nextRng(e.rng) % 160) / 100;
    out.push(e);
  }
}

export function airdropGuardsLeft(enemies, day) {
  if (day <= 0 || !airdropGuarded(day)) return 0;
  const ids = [];
  for (let i = 0; i < AIRDROP_GUARD_COUNT; i++) ids.push(airdropGuardId(day, i));
  let left = 0;
  for (const e of enemies) {
    if (!e.alive) continue;
    for (const id of ids) if (e.id === id) { left++; break; }
  }
  return left;
}

// Would a step of (sx, sy) put this box into a burning patch it does NOT
// already touch? hitCx/hitCy = the blocking patch's centre (sidestep uses it).
function entersFire(patches, l, t, r, b, sx, sy, hit) {
  const nl = l + sx, nr = r + sx;
  const nt = t + sy, nb = b + sy;
  for (const g of patches) {
    const c = firePatchCircle(g);
    if (!c) continue;
    const was = boxTouchesCircle(l, t, r, b, c.cx, c.cy, c.radius);
    const now = boxTouchesCircle(nl, nt, nr, nb, c.cx, c.cy, c.radius);
    if (now && !was) { hit.cx = c.cx; hit.cy = c.cy; return true; }
  }
  return false;
}

// ── Per-frame AI. Returns total contact damage dealt to the player. ──
export function updateEnemies(enemies, playerX, playerY, halfW, drawH, dt,
  roomChanged, roomR, roomC, night, danger, lit, firePatches) {
  for (const e of enemies) e.bitThisFrame = false;

  // Room-entry alert: release ALL, then alert the entered room's zombies.
  if (roomChanged) {
    for (const e of enemies) e.alerted = false;
    for (const e of enemies) {
      if (!e.alive) continue;
      const er = Math.min(Math.max(Math.floor(e.y / ROOM_PX), 0), ROOMS_N - 1);
      const ec = Math.min(Math.max(Math.floor(e.x / ROOM_PX), 0), ROOMS_N - 1);
      if (er === roomR && ec === roomC) e.alerted = true;
    }
  }

  const pcx = playerX;
  const pcy = playerY + drawH * 0.5;
  const playerSafe = districtAtPx(playerX, playerY) === DistrictTag.Safe;
  const pl = playerX - halfW, pr = playerX + halfW;
  const pt = playerY, pb = playerY + drawH;
  const litMul = lit ? 1 + night * (TORCH_NIGHT_SPEED_MULT - 1) : 1;
  const baseSpeedMul = (1 + night * (NIGHT_ENEMY_SPEED_MULT - 1)) * danger * litMul;

  let damage = 0;
  for (const e of enemies) {
    if (!e.alive) continue;
    const ecx = e.x;
    const ecy = e.y + drawH * 0.5;
    const dx = pcx - ecx;
    const dy = pcy - ecy;
    const d2 = dx * dx + dy * dy;
    if (d2 > SIM_RANGE * SIM_RANGE) continue;

    if (e.stunTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      e.moving = false;
      e.frame = Frame.Idle;
      e.animTimer = 0;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      continue;
    }

    if (e.divertTimer > 0) e.divertTimer = Math.max(0, e.divertTimer - dt);
    const diverted = e.divertTimer > 0 && enemyFallsForRattle(e.id);

    const chaseSpeed = Math.min(
      ENEMY_SPEED * baseSpeedMul * enemySpeedMul(e.id), ENEMY_CHASE_SPEED_CAP);
    const step = chaseSpeed * dt;

    let dc = 0, dr = 0;
    const chasing = e.alerted;
    const tx = diverted ? e.divertX : pcx;
    const ty = diverted ? e.divertY : pcy;
    if (chasing) {
      const tdx = tx - ecx;
      const tdy = ty - ecy;
      const arrived = diverted &&
        tdx * tdx + tdy * tdy <= RATTLE_ARRIVE_PX * RATTLE_ARRIVE_PX;
      if (!arrived) {
        if (Math.abs(tdx) > Math.abs(tdy)) dc = tdx > 0 ? 1 : -1;
        else dr = tdy > 0 ? 1 : -1;
      }
    } else {
      e.wanderTimer -= dt;
      if (e.wanderTimer <= 0) {
        const roll = nextRng(e.rng) % 5;
        dc = roll === 0 ? -1 : roll === 1 ? 1 : 0;
        dr = roll === 2 ? -1 : roll === 3 ? 1 : 0;
        e.wanderC = dc;
        e.wanderR = dr;
        e.wanderTimer = 0.6 + (nextRng(e.rng) % 200) / 100;
      } else {
        dc = e.wanderC;
        dr = e.wanderR;
      }
    }

    // Fire avoidance (light bodies only): refuse NEW entry into a patch.
    if ((dc !== 0 || dr !== 0) && firePatches.length > 0 && enemyFearsFire(e.id)) {
      const bl = e.x - halfW, br = e.x + halfW;
      const bt = e.y, bb = e.y + drawH;
      const bcx = (bl + br) * 0.5, bcy = (bt + bb) * 0.5;
      const hit = { cx: 0, cy: 0 };
      const blocked = (sx, sy) => entersFire(firePatches, bl, bt, br, bb, sx, sy, hit);
      const stepAcrossX = () => {
        dc = bcx > hit.cx ? 1 : -1;
        if (blocked(dc * step, 0)) dc = -dc;
        if (blocked(dc * step, 0)) dc = 0;
      };
      const stepAcrossY = () => {
        dr = bcy > hit.cy ? 1 : -1;
        if (blocked(0, dr * step)) dr = -dr;
        if (blocked(0, dr * step)) dr = 0;
      };
      if (dc !== 0 && blocked(dc * step, 0)) {
        dc = 0;
        if (chasing) stepAcrossY();
      }
      if (dr !== 0 && blocked(0, dr * step)) {
        dr = 0;
        if (chasing) stepAcrossX();
      }
    }

    e.moving = dc !== 0 || dr !== 0;
    if (e.moving) {
      if (dc !== 0) e.dir = dc > 0 ? Dir.Right : Dir.Left;
      else if (dr !== 0) e.dir = dr > 0 ? Dir.Down : Dir.Up;
    }

    // Step with the player's wall rules; havens are off-limits and the box
    // stays inside its own room (zombies never cross a threshold).
    if (e.moving) {
      const nx = e.x + dc * step;
      const ny = e.y + dr * step;
      const er = Math.floor(e.y / ROOM_PX);
      const ec = Math.floor(e.x / ROOM_PX);
      const rLeft = ec * ROOM_PX;
      const rRight = rLeft + ROOM_PX;
      const rTop = er * ROOM_PX;
      const rBottom = rTop + ROOM_PX;
      if (districtAtPx(nx, ny) !== DistrictTag.Safe) {
        if (dc !== 0) {
          const tw = dc > 0 ? nx + halfW : nx - halfW;
          const inRoom = dc > 0 ? nx + halfW <= rRight : nx - halfW >= rLeft;
          const ovNow = Math.min(pr, e.x + halfW) - Math.max(pl, e.x - halfW);
          const ovNew = Math.min(pr, nx + halfW) -
            Math.max(pl, nx + halfW - dc * step);
          const crossing = Math.min(pb, e.y + drawH) > Math.max(pt, e.y);
          const capOk = !crossing || ovNew <= ENEMY_PLAYER_MAX_OVERLAP ||
            ovNew <= ovNow;
          if (inRoom && capOk && !isWallAt(tw, e.y) && !isWallAt(tw, e.y + drawH))
            e.x = nx;
        }
        if (dr !== 0) {
          const tw = dr > 0 ? ny + drawH : ny;
          const inRoom = dr > 0 ? ny + drawH <= rBottom : ny >= rTop;
          const ovNow = Math.min(pb, e.y + drawH) - Math.max(pt, e.y);
          const ovNew = Math.min(pb, ny + drawH) - Math.max(pt, ny);
          const crossing = Math.min(pr, e.x + halfW) > Math.max(pl, e.x - halfW);
          const capOk = !crossing || ovNew <= ENEMY_PLAYER_MAX_OVERLAP ||
            ovNew <= ovNow;
          if (inRoom && capOk && !isWallAt(e.x - halfW, tw) && !isWallAt(e.x + halfW, tw))
            e.y = ny;
        }
      }
    }
    e.x = Math.min(Math.max(e.x, 0), WORLD_PX - 0.01);
    e.y = Math.min(Math.max(e.y, 0), WORLD_PX - 0.01);

    if (e.moving) {
      const frameDur = FRAME_DURATION / enemyGaitMul(e.id);
      e.animTimer += dt;
      if (e.animTimer >= frameDur) {
        e.animTimer -= frameDur;
        e.stepToggle = !e.stepToggle;
        e.frame = e.stepToggle ? Frame.StepLeft : Frame.StepRight;
      }
    } else {
      e.frame = Frame.Idle;
      e.animTimer = 0;
    }
    e.hitFlash = Math.max(0, e.hitFlash - dt);

    // Contact bite: cooldown ticks only while touching.
    const el = e.x - halfW, er2 = e.x + halfW;
    const et = e.y, eb = e.y + drawH;
    const touching = pl < er2 && pr > el && pt < eb && pb > et;
    if (touching) e.attackCd -= dt;
    if (night > 0 && !e.bitOnce) {
      const mercy = ENEMY_FIRST_HIT_DELAY *
        (1 + night * (NIGHT_FIRST_HIT_MULT - 1));
      e.attackCd = Math.min(e.attackCd, mercy);
    }
    if (!playerSafe && !diverted && e.attackCd <= 0 && touching &&
        !isWallAt((pcx + ecx) * 0.5, (pcy + ecy) * 0.5)) {
      damage += ENEMY_DAMAGE * enemyDamageMul(e.id);
      e.attackCd = ENEMY_ATTACK_CD;
      e.bitOnce = true;
      e.bitThisFrame = true;
    }
  }
  return damage;
}

// Sum the wounds opened this frame (brute/elite bites bleed).
export function bleedStacksFromBites(enemies) {
  let n = 0;
  for (const e of enemies) if (e.alive && e.bitThisFrame) n += enemyBleedStacks(e.id);
  return n;
}

// ── The ONE corpse-loot rule (swing kill and trap kill share it) ──
const NIGHT_MAT = [ItemType.Cloth, ItemType.Plank, ItemType.MetalParts,
  ItemType.Alcohol, ItemType.Herb];

export function spawnCorpseLoot(e, drops, night, drawH) {
  const roll = hash32(e.id ^ 0xd3a7) % 4;
  let t;
  if (isEliteId(e.id)) {
    const m1 = NIGHT_MAT[hash32(e.id ^ 0x41c7) % 5];
    const m2 = NIGHT_MAT[hash32(e.id ^ 0x77e1) % 5];
    drops.push({ type: m1, x: e.x - ITEM_BOX * 0.5, y: e.y + drawH * 0.5 - ITEM_BOX * 0.5, durability: 0 });
    drops.push({ type: m2, x: e.x - ITEM_BOX * 0.5 + 30, y: e.y + drawH * 0.5 - ITEM_BOX * 0.5, durability: 0 });
    drops.push({ type: ItemType.Medkit, x: e.x - ITEM_BOX * 0.5 - 30, y: e.y + drawH * 0.5 - ITEM_BOX * 0.5, durability: 0 });
    return;
  }
  if (night > TORCH_BURN_DARK_MIN) {
    switch (enemyVariant(e.id)) {
      case EnemyVariant.Runner: {
        const m = [ItemType.Cloth, ItemType.Herb, ItemType.Alcohol];
        t = m[hash32(e.id ^ 0x41c7) % 3];
        break;
      }
      case EnemyVariant.Brute: {
        const m = [ItemType.MetalParts, ItemType.Plank, ItemType.Alcohol];
        t = m[hash32(e.id ^ 0x41c7) % 3];
        break;
      }
      default:
        t = NIGHT_MAT[hash32(e.id ^ 0x41c7) % 5];
    }
  } else if (roll !== 0) {
    t = roll === 1 ? ItemType.Bread : roll === 2 ? ItemType.Water : ItemType.CannedFood;
  } else {
    return; // day roll came up empty — bare corpse
  }
  drops.push({ type: t, x: e.x - ITEM_BOX * 0.5,
    y: e.y + drawH * 0.5 - ITEM_BOX * 0.5, durability: 0 });
}

export function trapSnaps(trap, e, halfW, drawH) {
  if (trap.type !== ItemType.BearTrap || !e.alive) return false;
  const tl = trap.x, tt = trap.y;
  const tr = trap.x + ITEM_BOX, tb = trap.y + ITEM_BOX;
  const el = e.x - halfW, er = e.x + halfW;
  const et = e.y, eb = e.y + drawH;
  if (!(tl < er && tr > el && tt < eb && tb > et)) return false;
  e.hp -= TRAP_DAMAGE;
  e.hitFlash = ENEMY_HIT_FLASH;
  e.stunTimer = TRAP_STUN_SEC;
  return true;
}

// ── Player melee swing. Returns the number of connected bodies. ──
export function playerAttack(enemies, drops, playerX, playerY, facing,
  drawH, night, dmg, range) {
  const pcx = playerX;
  const pcy = playerY + drawH * 0.5;
  const f = faceVec(facing);
  const range2 = range * range;
  let hits = 0;

  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.x - pcx;
    const dy = (e.y + drawH * 0.5) - pcy;
    const d2 = dx * dx + dy * dy;
    if (d2 > range2) continue;
    if (d2 > PLAYER_ATTACK_POINT_BLANK * PLAYER_ATTACK_POINT_BLANK &&
        dx * f.x + dy * f.y <= 0) continue; // behind you
    if (isWallAt((pcx + e.x) * 0.5, (pcy + e.y + drawH * 0.5) * 0.5)) continue;

    e.hp -= dmg;
    e.hitFlash = ENEMY_HIT_FLASH;
    hits++;
    { // knockback, dropped when it would leave the room or hit a wall
      const ecy = e.y + drawH * 0.5;
      const kdx = e.x - pcx;
      const kdy = ecy - pcy;
      const klen = Math.sqrt(kdx * kdx + kdy * kdy);
      const kb = ENEMY_KNOCKBACK * enemyKnockbackMul(e.id);
      const kx = klen > 0.001 ? (kdx / klen) * kb : 0;
      const ky = klen > 0.001 ? (kdy / klen) * kb : -kb;
      const er = Math.min(Math.max(Math.floor(e.y / ROOM_PX), 0), ROOMS_N - 1);
      const ec = Math.min(Math.max(Math.floor(e.x / ROOM_PX), 0), ROOMS_N - 1);
      const rl = ec * ROOM_PX + WALL_THICK;
      const rr = (ec + 1) * ROOM_PX - WALL_THICK;
      const rt = er * ROOM_PX + WALL_THICK;
      const rb = (er + 1) * ROOM_PX - WALL_THICK;
      const nx = e.x + kx;
      const ny = e.y + ky;
      if (nx >= rl && nx <= rr && ny >= rt && ny <= rb &&
          !isWallAt(nx, ny) && !isWallAt(nx, ny + drawH)) {
        e.x = nx;
        e.y = ny;
      }
    }
    if (e.hp <= 0) {
      e.alive = false;
      spawnCorpseLoot(e, drops, night, drawH);
    }
  }
  return hits;
}
