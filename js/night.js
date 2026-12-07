// ── Night — port of game_world_night.cpp (darkness / sky) + the rest and
// danger rules that live in game_update.cpp / enemy.hpp.

import {
  MC_DAY_START_T, MC_NIGHT_START_T, MC_RAMP_T, MC_NIGHT_DEPTH,
  MC_SLEEP_FOOD_MIN, MC_SLEEP_EXHAUST_PER_HOUR, MC_SLEEP_HEAL_PER_HOUR,
  MC_HP_MAX, MC_FOOD_MAX, DANGER_STEP_PER_DAY,
  DANGER_GRACE_DAYS, DANGER_MAX,
} from './config.js';
import { districtAtRoom, DistrictTag } from './district.js';
import { BK } from './items.js';
import { addExhaustion } from './survival.js';

const BASE = 1 - MC_NIGHT_DEPTH;          // 0.86
const DUSK_BEGIN = MC_NIGHT_START_T - MC_RAMP_T; // 20:30
const DAWN_BEGIN = MC_DAY_START_T - MC_RAMP_T;   // 05:30

function easeRamp(x) {
  const c = Math.min(Math.max(x, 0), 1);
  return c * c * (3 - 2 * c);
}

// Cosine swell peaking at midnight; wrap-aware (dusk side 21:00→24:00,
// dawn side 00:00→05:30).
function midnightSwell(t) {
  const dawnEdge = MC_DAY_START_T - MC_RAMP_T; // 0.2291667
  const duskSide = t >= MC_NIGHT_START_T;
  const d = duskSide ? 1 - t : t;
  const side = duskSide ? 1 - MC_NIGHT_START_T : dawnEdge;
  const w = side > 0 ? Math.min(Math.max(1 - d / side, 0), 1) : 0;
  return 0.5 - 0.5 * Math.cos(Math.PI * w);
}

export function darkness(t) {
  if (t >= DUSK_BEGIN && t < MC_NIGHT_START_T)
    return BASE * easeRamp((t - DUSK_BEGIN) / MC_RAMP_T);
  if (t >= DAWN_BEGIN && t < MC_DAY_START_T)
    return BASE * (1 - easeRamp((t - DAWN_BEGIN) / MC_RAMP_T));
  if (t >= MC_NIGHT_START_T || t < DAWN_BEGIN)
    return BASE + MC_NIGHT_DEPTH * midnightSwell(t);
  return 0; // day 06:00..20:30
}

const mixC = (a, b, k0) => {
  const k = Math.min(Math.max(k0, 0), 1);
  return [
    Math.min(Math.max(Math.round(a[0] + (b[0] - a[0]) * k), 0), 255),
    Math.min(Math.max(Math.round(a[1] + (b[1] - a[1]) * k), 0), 255),
    Math.min(Math.max(Math.round(a[2] + (b[2] - a[2]) * k), 0), 255),
  ];
};

const K_NIGHT_TOP = [6, 9, 34], K_NIGHT_TOP_DEEP = [3, 5, 22];
const K_NIGHT_BOT = [15, 19, 58], K_NIGHT_BOT_DEEP = [9, 11, 40];
const K_DAWN_WARM = [152, 80, 48], K_DUSK_COOL = [46, 54, 136];

export function nightSky(t, dark) {
  if (t >= MC_NIGHT_START_T || t < DAWN_BEGIN) {
    const mid = midnightSwell(t);
    return { top: mixC(K_NIGHT_TOP, K_NIGHT_TOP_DEEP, mid),
      bot: mixC(K_NIGHT_BOT, K_NIGHT_BOT_DEEP, mid) };
  }
  const k = Math.min(Math.max(dark / BASE, 0), 1);
  const dawn = t < MC_DAY_START_T;
  const tint = dawn ? K_DAWN_WARM : K_DUSK_COOL;
  return {
    top: mixC(tint, K_NIGHT_TOP, 0.55 + 0.45 * k),
    bot: mixC(tint, K_NIGHT_BOT, k),
  };
}

// ── Rest (R key) ─────────────────────────────────────────────────────────
export function inNightWindow(t) {
  return !(t >= MC_DAY_START_T && t < MC_NIGHT_START_T); // 21:00–06:00
}

export function canRest(g) {
  if (!inNightWindow(g.timeOfDay)) return false;
  if (g.inBuilding >= 0) {
    const kind = g.buildings[g.inBuilding].kind;
    return kind === BK.HOME || kind === BK.CLINIC;
  }
  const r = Math.min(Math.max(Math.floor(g.player.y / 800), 0), 24);
  const c = Math.min(Math.max(Math.floor(g.player.x / 800), 0), 24);
  return districtAtRoom(r, c).tag === DistrictTag.Safe;
}

// Returns {ok, skipped, hours} — the caller advances the clock by
// skipped * DAY_CYCLE_SEC (the ONE time write: cross-midnight, horde and
// victory all ride on updateClock).
export function restPlan(g) {
  const t = g.timeOfDay;
  const skipped = t >= MC_NIGHT_START_T ? (1 - t) + MC_DAY_START_T
    : MC_DAY_START_T - t;
  const hours = skipped * 24;
  return { skipped, hours };
}

export function restApply(g, plan) {
  const s = g.survival;
  // Sleep costs exhaustion (MC model), not a direct level bonus: one big
  // addExhaustion equals C++'s per-hour loop (the 4.0 tick is additive).
  addExhaustion(s.hunger, plan.hours * MC_SLEEP_EXHAUST_PER_HOUR);
  addExhaustion(s.thirst, plan.hours * MC_SLEEP_EXHAUST_PER_HOUR);
  s.health = Math.min(MC_HP_MAX, s.health + plan.hours * MC_SLEEP_HEAL_PER_HOUR);
}

export const SLEEP_FOOD_MIN = MC_SLEEP_FOOD_MIN;

// ── Danger escalation (days survived) ───────────────────────────────────
export function nightDangerMul(days) {
  if (days <= DANGER_GRACE_DAYS) return 1;
  return Math.min(1 + DANGER_STEP_PER_DAY * (days - DANGER_GRACE_DAYS), DANGER_MAX);
}
