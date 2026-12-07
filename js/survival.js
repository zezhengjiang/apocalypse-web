// ── Survival stats — Minecraft Java model, 1:1 — port of survival.cpp ──
// No per-second decay: actions accumulate EXHAUSTION; every 4.0 exhaustion
// consumes 1 saturation (hidden buffer) then 1 hunger point. `thirst`
// mirrors hunger as a second meter; its EMPTY end mirrors starvation.
import {
  MC_HP_MAX, MC_FOOD_MAX, MC_SATURATION0, MC_EXHAUST_TICK, MC_EXHAUST_SPRINT,
  MC_BOOST_INTERVAL, MC_REGEN_INTERVAL, MC_REGEN_FOOD_MIN, MC_REGEN_EXHAUST,
  MC_STARVE_INTERVAL, MC_STARVE_FLOOR_HP, MC_DEHYDRATE_INTERVAL,
  MC_DEHYDRATE_FLOOR_HP, MC_BLEED_MAX_STACKS, MC_BLEED_TICK_SEC,
  MC_BLEED_HP_PER_TICK, MC_BLEED_FLOOR_HP, MC_SPRINT_FOOD_MIN,
  SAFE_HEAL_INTERVAL, NIGHT_SAFE_HEAL_MULT, TRIAGE_HUNGER_COST,
  TRIAGE_THIRST_COST, TRIAGE_HEAL, VIGIL_DAY_COST, VIGIL_DAY_HEAL,
  VIGIL_NIGHT_COST, VIGIL_NIGHT_HEAL,
} from './config.js';

export function makeMeter() {
  return { level: MC_FOOD_MAX, saturation: MC_SATURATION0, exhaustion: 0 };
}

export function makeSurvival() {
  return {
    health: MC_HP_MAX,
    hunger: makeMeter(),
    thirst: makeMeter(),
    regenTimer: 0,
    starveTimer: 0,
    dehydrateTimer: 0,
    safeTimer: 0,
    bleedStacks: 0,
    bleedTimer: 0,
  };
}

export function survivalDead(s) { return s.health <= 0; }

// MC: sprint is impossible at hunger ≤ 6 (i.e. needs ≥ 7).
export function canSprint(s) { return s.hunger.level >= MC_SPRINT_FOOD_MIN; }

export function resetSurvival(s) {
  Object.assign(s, makeSurvival());
}

// Add exhaustion to a meter and spend every completed 4.0 tick on
// saturation first, then hunger.
export function addExhaustion(m, amount) {
  m.exhaustion += amount;
  while (m.exhaustion >= MC_EXHAUST_TICK) {
    m.exhaustion -= MC_EXHAUST_TICK;
    if (m.saturation > 0) m.saturation = Math.max(0, m.saturation - 1);
    else m.level = Math.max(0, m.level - 1);
  }
  // Saturation never exceeds the (possibly just-lowered) food level.
  m.saturation = Math.min(m.saturation, m.level);
}

// Safe-zone rest: +1 internal HP per SAFE_HEAL_INTERVAL seconds, shortened
// by night (night = Game::darkness() ∈ [0,1]). Caller gates it on standing
// in a Safe district and must zero safeTimer on exit.
export function applySafeHeal(s, dt, night) {
  if (survivalDead(s) || s.health >= MC_HP_MAX) return;
  const interval = SAFE_HEAL_INTERVAL * (1 + night * (NIGHT_SAFE_HEAL_MULT - 1));
  s.safeTimer += dt;
  while (s.safeTimer >= interval) {
    s.safeTimer -= interval;
    if (s.health < MC_HP_MAX) s.health = Math.min(MC_HP_MAX, s.health + 1);
  }
}

// Advance one frame of the MC survival loop. `sprintMeters` = distance
// covered while sprinting this frame (0 when walking/idle). Call AFTER
// movement and BEFORE the death check.
export function updateSurvival(s, sprintMeters, dt) {
  if (survivalDead(s)) return;

  // ── Exhaustion from movement: sprint only (walking is free) ──
  if (sprintMeters > 0) {
    const e = MC_EXHAUST_SPRINT * sprintMeters;
    addExhaustion(s.hunger, e);
    addExhaustion(s.thirst, e);
  }

  // ── Natural regeneration: one shared if/else-if chain, exactly one path ──
  const fastRegen = s.hunger.level >= MC_FOOD_MAX && s.hunger.saturation > 0;
  if (s.health >= MC_HP_MAX) {
    s.regenTimer = 0;
  } else if (fastRegen) {
    s.regenTimer += dt;
    while (s.regenTimer >= MC_BOOST_INTERVAL) {
      s.regenTimer = 0;
      const heal = Math.min(s.hunger.saturation, 6) / 6;
      s.health = Math.min(MC_HP_MAX, s.health + heal);
      addExhaustion(s.hunger, heal * MC_REGEN_EXHAUST);
    }
  } else if (s.hunger.level >= MC_REGEN_FOOD_MIN) {
    s.regenTimer += dt;
    while (s.regenTimer >= MC_REGEN_INTERVAL) {
      s.regenTimer = 0;
      s.health = Math.min(MC_HP_MAX, s.health + 1);
      addExhaustion(s.hunger, MC_REGEN_EXHAUST);
      addExhaustion(s.thirst, MC_REGEN_EXHAUST);
    }
  } else {
    s.regenTimer = 0;
  }

  // ── Starvation: food = 0 → 1 HP / 4 s, stopping at 1 HP ──
  if (s.hunger.level <= 0) {
    s.starveTimer += dt;
    while (s.starveTimer >= MC_STARVE_INTERVAL) {
      s.starveTimer -= MC_STARVE_INTERVAL;
      if (s.health > MC_STARVE_FLOOR_HP)
        s.health = Math.max(MC_STARVE_FLOOR_HP, s.health - 1);
    }
  } else {
    s.starveTimer = 0;
  }

  // ── Dehydration: thirst = 0 → 1 HP / 4 s down to the floor ──
  if (s.thirst.level <= 0) {
    s.dehydrateTimer += dt;
    while (s.dehydrateTimer >= MC_DEHYDRATE_INTERVAL) {
      s.dehydrateTimer -= MC_DEHYDRATE_INTERVAL;
      if (s.health > MC_DEHYDRATE_FLOOR_HP)
        s.health = Math.max(MC_DEHYDRATE_FLOOR_HP, s.health - 1);
    }
  } else {
    s.dehydrateTimer = 0;
  }

  // ── Bleeding: drains HP every tick per stack, stops at the floor ──
  if (s.bleedStacks > 0) {
    s.bleedTimer += dt;
    while (s.bleedTimer >= MC_BLEED_TICK_SEC) {
      s.bleedTimer -= MC_BLEED_TICK_SEC;
      if (s.health > MC_BLEED_FLOOR_HP) {
        const drop = MC_BLEED_HP_PER_TICK * s.bleedStacks;
        s.health = Math.max(MC_BLEED_FLOOR_HP, s.health - drop);
      }
    }
  } else {
    s.bleedTimer = 0;
  }
}

// A heavy bite leaves a wound. Idempotent at the cap; keeps the clock phase.
export function addBleed(s, stacks) {
  if (stacks <= 0 || s.bleedStacks >= MC_BLEED_MAX_STACKS) return;
  s.bleedStacks = Math.min(MC_BLEED_MAX_STACKS, s.bleedStacks + stacks);
}

// The cure; reports whether it changed anything (a bandage at full HP with
// no wound is not silently eaten).
export function stopBleeding(s) {
  if (s.bleedStacks <= 0) return false;
  s.bleedStacks = 0;
  s.bleedTimer = 0;
  return true;
}

// Clinic triage: both meters pay to close the wound without an item.
export function treatBleeding(s) {
  if (s.bleedStacks <= 0) return 'NotBleeding';
  if (s.hunger.level < TRIAGE_HUNGER_COST) return 'TooHungry';
  if (s.thirst.level < TRIAGE_THIRST_COST) return 'TooThirsty';
  s.hunger.level = Math.max(0, s.hunger.level - TRIAGE_HUNGER_COST);
  s.hunger.saturation = Math.min(s.hunger.saturation, s.hunger.level);
  s.thirst.level = Math.max(0, s.thirst.level - TRIAGE_THIRST_COST);
  s.thirst.saturation = Math.min(s.thirst.saturation, s.thirst.level);
  stopBleeding(s);
  s.health = Math.min(MC_HP_MAX, s.health + TRIAGE_HEAL);
  return 'Ok';
}

// Chapel vigil: both meters pay for a burst of healing (all-or-nothing).
export function keepVigil(s, night) {
  const cost = night ? VIGIL_NIGHT_COST : VIGIL_DAY_COST;
  const heal = night ? VIGIL_NIGHT_HEAL : VIGIL_DAY_HEAL;
  if (s.health > MC_HP_MAX - heal) return 'TooHealthy';
  if (s.hunger.level < cost) return 'TooHungry';
  if (s.thirst.level < cost) return 'TooThirsty';
  s.hunger.level = Math.max(0, s.hunger.level - cost);
  s.hunger.saturation = Math.min(s.hunger.saturation, s.hunger.level);
  s.thirst.level = Math.max(0, s.thirst.level - cost);
  s.thirst.saturation = Math.min(s.thirst.saturation, s.thirst.level);
  s.health = Math.min(MC_HP_MAX, s.health + heal);
  return 'Ok';
}
