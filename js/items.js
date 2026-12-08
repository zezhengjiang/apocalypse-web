// ── Items & inventory — port of items.hpp / items.cpp ───────────────
// Deterministic world loot, 36-slot inventory (0..8 hotbar), chests,
// buildings and the daily airdrop crate. Crafting / shop / NPC trade are
// NOT part of the web vertical slice.
import {
  ROOMS_N, ROOM_PX, WALL_THICK, STACK_MAX, HOTBAR_SLOTS, BACKPACK_SLOTS,
  INV_SLOTS, ITEM_BOX, ITEM_PICKUP_TOL, WEAPON_DURABILITY_PER_HIT,
  TORCH_START_DUR, CAMPFIRE_START_DUR, MOLOTOV_PATCH_RADIUS, WIN_DAYS,
  MC_FOOD_MAX, MC_HP_MAX, MC_SPRINT_FOOD_MIN,
} from './config.js';
import { hash32 } from './rng.js';
import { district, districtAtRoom, DistrictTag, LootFlavor } from './district.js';
import { stopBleeding } from './survival.js';

// ── ItemType (append-only order, mirrors the C++ enum) ──
export const ItemType = {
  Bread: 0, CannedFood: 1, Water: 2, Medkit: 3,
  Cloth: 4, Plank: 5, MetalParts: 6, Alcohol: 7,
  Bat: 8, IronPipe: 9, Knife: 10,
  Bandage: 11, Torch: 12,
  Herb: 13, Poultice: 14,
  Rope: 15, Spear: 16, Antiseptic: 17,
  BearTrap: 18, Campfire: 19, Molotov: 20, Rattle: 21,
  Book: 22, Count: 23,
};
export const IT = ItemType;

export const ItemCategory = {
  Consumable: 0, Material: 1, Weapon: 2, Placeable: 3, Throwable: 4,
};

// ── THE item table — one row per ItemType, in enum order ──
// zh/en names, category, fallback colour, consumable effects, weapon stats.
const D = ItemCategory;
export const ITEM_DEFS = [
  //  zh      en             cat          colour            hunger sat   thirst tsat  heal   dmg   rng    cd     dur
  { zh: '面包', en: 'Bread', cat: D.Consumable, color: [198, 158, 66], hunger: 5, hsat: 6.0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '罐头', en: 'Canned Food', cat: D.Consumable, color: [150, 152, 158], hunger: 8, hsat: 12.8, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '净水', en: 'Water', cat: D.Consumable, color: [66, 132, 230], hunger: 0, hsat: 0, thirst: 6, tsat: 9.6, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '医疗包', en: 'Medkit', cat: D.Consumable, color: [224, 64, 56], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 10, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '布', en: 'Cloth', cat: D.Material, color: [206, 200, 178], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '木板', en: 'Plank', cat: D.Material, color: [166, 124, 70], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '金属零件', en: 'Metal Parts', cat: D.Material, color: [146, 152, 162], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '酒精', en: 'Alcohol', cat: D.Material, color: [214, 216, 232], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '木棍', en: 'Bat', cat: D.Weapon, color: [150, 112, 64], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 8, range: 110, cd: 0.60, dur: 40 },
  { zh: '铁管', en: 'Iron Pipe', cat: D.Weapon, color: [130, 136, 146], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 10, range: 120, cd: 0.65, dur: 70 },
  { zh: '小刀', en: 'Knife', cat: D.Weapon, color: [176, 182, 192], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 13, range: 95, cd: 0.45, dur: 55 },
  { zh: '绷带', en: 'Bandage', cat: D.Consumable, color: [236, 232, 222], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 6, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '火把', en: 'Torch', cat: D.Material, color: [240, 170, 60], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: TORCH_START_DUR },
  { zh: '草药', en: 'Herb', cat: D.Material, color: [110, 176, 96], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '药膏', en: 'Poultice', cat: D.Consumable, color: [168, 214, 150], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 4, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '绳索', en: 'Rope', cat: D.Material, color: [196, 174, 124], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '长矛', en: 'Spear', cat: D.Weapon, color: [170, 148, 108], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 9, range: 145, cd: 0.80, dur: 45 },
  { zh: '消毒剂', en: 'Antiseptic', cat: D.Consumable, color: [120, 200, 190], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 7, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '捕兽夹', en: 'BearTrap', cat: D.Placeable, color: [120, 116, 112], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '篝火', en: 'Campfire', cat: D.Placeable, color: [240, 170, 60], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: CAMPFIRE_START_DUR },
  { zh: '燃烧瓶', en: 'Molotov', cat: D.Throwable, color: [226, 121, 58], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '响罐', en: 'Rattle', cat: D.Throwable, color: [222, 184, 92], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
  { zh: '书', en: 'Book', cat: D.Material, color: [108, 96, 156], hunger: 0, hsat: 0, thirst: 0, tsat: 0, heal: 0, damage: 0, range: 0, cd: 0, dur: 0 },
];

export function itemDef(t) { return ITEM_DEFS[t]; }

// The three dressings that close a wound.
export function itemStopsBleeding(t) {
  return t === ItemType.Bandage || t === ItemType.Antiseptic || t === ItemType.Medkit;
}
export function itemPlaceable(t) { return itemDef(t).cat === ItemCategory.Placeable; }
export function itemThrowable(t) { return itemDef(t).cat === ItemCategory.Throwable; }

export function boxTouchesCircle(l, t, r, b, cx, cy, radius) {
  const gx = Math.max(0, Math.max(l - cx, cx - r));
  const gy = Math.max(0, Math.max(t - cy, cy - b));
  return gx * gx + gy * gy <= radius * radius;
}

// Live patch only: a molotov on the floor with fuel left.
export function firePatchCircle(g) {
  if (g.type !== ItemType.Molotov || g.durability <= 0) return null;
  return { cx: g.x + ITEM_BOX * 0.5, cy: g.y + ITEM_BOX * 0.5, radius: MOLOTOV_PATCH_RADIUS };
}

// ── ItemStack / Inventory ──
export function makeStack(type = ItemType.Bread, count = 0, durability = 0) {
  return { type, count, durability };
}

export function makeInventory() {
  const slots = [];
  for (let i = 0; i < INV_SLOTS; i++) slots.push(makeStack());
  return { slots, selected: 0 };
}

// Stack into an existing partial pile of the same type, else the first free
// slot. Weapons never merge (durability lives on the instance).
export function invAdd(inv, t, durability) {
  const d = itemDef(t);
  if (durability < 0) durability = d.dur;
  if (d.dur > 0 && (durability < 1 || durability > d.dur)) return false;
  if (d.dur === 0) durability = 0;

  if (d.cat === ItemCategory.Weapon) {
    for (const s of inv.slots)
      if (s.count === 0) { s.type = t; s.count = 1; s.durability = durability; return true; }
    return false;
  }
  const wornLifetimeItem = d.dur > 0 && durability < d.dur;
  if (!wornLifetimeItem) {
    for (const s of inv.slots)
      if (s.count > 0 && s.type === t && s.count < STACK_MAX) { s.count++; return true; }
  }
  for (const s of inv.slots)
    if (s.count === 0) { s.type = t; s.count = 1; s.durability = durability; return true; }
  return false;
}

// Spend weapon durability after a connected swing. true ⇒ the weapon broke.
export function consumeDurability(inv, slot, hits) {
  if (slot < 0 || slot >= HOTBAR_SLOTS) return false;
  const st = inv.slots[slot];
  if (st.count <= 0) return false;
  if (itemDef(st.type).cat !== ItemCategory.Weapon || hits <= 0) return false;
  st.durability -= hits * WEAPON_DURABILITY_PER_HIT;
  if (st.durability > 0) return false;
  st.type = ItemType.Bread; st.count = 0; st.durability = 0;
  return true;
}

// Consume one from the selected stack and apply its effect (Consumables
// only; MC rule: an item whose meter is FULL cannot be used).
export function useSelected(inv, s) {
  return useSlotAt(inv, inv.selected, s);
}

// Same rule, but for an arbitrary slot — the backpack panel lets the player
// click any consumable, not just the one sitting in the hotbar.
export function useSlotAt(inv, i, s) {
  if (i < 0 || i >= inv.slots.length) return false;
  const st = inv.slots[i];
  if (st.count <= 0) return false;
  const d = itemDef(st.type);
  if (d.cat !== ItemCategory.Consumable) return false;

  const curesBleed = itemStopsBleeding(st.type) && s.bleedStacks > 0;
  const foodFull = d.hunger > 0 && s.hunger.level >= MC_FOOD_MAX;
  const waterFull = d.thirst > 0 && s.thirst.level >= MC_FOOD_MAX;
  const hpFull = d.heal > 0 && s.health >= MC_HP_MAX && !curesBleed;
  if (foodFull || waterFull || hpFull) return false;

  if (d.hunger > 0) {
    s.hunger.level = Math.min(MC_FOOD_MAX, s.hunger.level + d.hunger);
    s.hunger.saturation = Math.min(s.hunger.level, s.hunger.saturation + d.hsat);
  }
  if (d.thirst > 0) {
    s.thirst.level = Math.min(MC_FOOD_MAX, s.thirst.level + d.thirst);
    s.thirst.saturation = Math.min(s.thirst.level, s.thirst.saturation + d.tsat);
  }
  if (d.heal > 0) s.health = Math.min(MC_HP_MAX, s.health + d.heal);
  if (curesBleed) stopBleeding(s);
  st.count--;
  if (st.count <= 0) { st.type = ItemType.Bread; st.durability = 0; }
  return true;
}

// ── Read-only flavour text for the backpack tooltip ───────────────────────
export const ItemCategoryName = {
  zh: ['消耗品', '材料', '武器', '可放置', '可投掷'],
  en: ['Consumable', 'Material', 'Weapon', 'Placeable', 'Throwable'],
};

// One short line: what the item DOES, in the current language. Pure text —
// no state is read, so the same call serves hover and keyboard selection.
export function itemDescription(t, lang) {
  const d = itemDef(t);
  const zh = lang === 0;
  const bits = [];
  if (d.hunger > 0) bits.push(zh ? `饥饿 +${d.hunger}` : `Hunger +${d.hunger}`);
  if (d.thirst > 0) bits.push(zh ? `口渴 +${d.thirst}` : `Thirst +${d.thirst}`);
  if (d.heal > 0) bits.push(zh ? `生命 +${d.heal}` : `Heal +${d.heal}`);
  if (itemStopsBleeding(t) && d.heal > 0) {
    bits.push(zh ? '止血' : 'stops bleeding');
  }
  if (d.cat === ItemCategory.Weapon) {
    bits.push(zh ? `伤害 ${d.damage}` : `DMG ${d.damage}`);
    bits.push(zh ? `范围 ${d.range}` : `range ${d.range}`);
  }
  if (d.cat === ItemCategory.Placeable) {
    bits.push(zh ? '按 E 放置' : 'press E to place');
  }
  if (d.cat === ItemCategory.Throwable) {
    bits.push(zh ? '按 E 投掷' : 'press E to throw');
  }
  if (d.cat === ItemCategory.Material) {
    bits.push(zh ? '制作材料' : 'crafting material');
  }
  if (d.dur > 0) bits.push(zh ? `耐久 ${d.dur}` : `durability ${d.dur}`);
  return bits.join(zh ? ' · ' : ' · ');
}

export function torchHeld(inv) {
  return inv.selected >= 0 && inv.selected < HOTBAR_SLOTS &&
    inv.slots[inv.selected].count > 0 &&
    inv.slots[inv.selected].type === ItemType.Torch;
}

export function burnGate(darkness, held) {
  return held && darkness > 0.05; // TORCH_BURN_DARK_MIN
}

// ── GroundItem / Chest / Building ──
export function makeGroundItem(type, x, y, durability = 0) {
  return { type, x, y, durability };
}

export function makeChest(x, y) {
  const slots = [];
  for (let i = 0; i < 36; i++) slots.push(makeStack());
  return { x, y, slots };
}

export function chestEmpty(chest) {
  return chest.slots.every((st) => st.count <= 0);
}

export function chestFreeSlot(chest) {
  for (let i = 0; i < 36; i++) if (chest.slots[i].count === 0) return i;
  return -1;
}

export function chestAdd(chest, t, count) {
  if (count <= 0) return false;
  const d = itemDef(t);
  if (d.cat !== ItemCategory.Weapon) {
    for (const st of chest.slots) {
      if (st.count > 0 && st.type === t && st.count < STACK_MAX) {
        const room = STACK_MAX - st.count;
        if (count <= room) { st.count += count; return true; }
      }
    }
  }
  if (count > 1) return false;
  const i = chestFreeSlot(chest);
  if (i < 0) return false;
  chest.slots[i] = makeStack(t, 1, d.dur);
  return true;
}

// Move a whole stack from `src` into `inv`, PRESERVING durability.
export function invMoveIn(inv, src) {
  if (src.count <= 0) return false;
  const d = itemDef(src.type);
  if (d.cat === ItemCategory.Weapon) {
    for (const st of inv.slots)
      if (st.count === 0) {
        st.type = src.type; st.count = src.count; st.durability = src.durability;
        src.count = 0; src.durability = 0;
        return true;
      }
    return false;
  }
  let left = src.count;
  for (const st of inv.slots) {
    if (left <= 0) break;
    if (st.count > 0 && st.type === src.type && st.count < STACK_MAX) {
      const room = Math.min(left, STACK_MAX - st.count);
      st.count += room; left -= room;
    }
  }
  for (const st of inv.slots) {
    if (left <= 0) break;
    if (st.count === 0) {
      st.type = src.type; st.count = Math.min(left, STACK_MAX);
      st.durability = src.durability;
      left -= st.count;
      if (left > 0) st.durability = d.dur; // remainder carries fresh front
    }
  }
  const all = left === 0;
  src.count = left;
  if (src.count === 0) src.durability = 0;
  return all;
}

// ── Loot tables by district flavour ──
const LootRow = (type, weight) => ({ type, weight });
const LOOT_GENERAL = [LootRow(ItemType.Bread, 35), LootRow(ItemType.CannedFood, 30), LootRow(ItemType.Water, 25), LootRow(ItemType.Medkit, 10)];
const LOOT_INDUSTRIAL = [LootRow(ItemType.MetalParts, 30), LootRow(ItemType.Plank, 24), LootRow(ItemType.Bread, 14), LootRow(ItemType.CannedFood, 12), LootRow(ItemType.Water, 8), LootRow(ItemType.Cloth, 6), LootRow(ItemType.Alcohol, 6)];
const LOOT_MALL = [LootRow(ItemType.Cloth, 24), LootRow(ItemType.Bread, 22), LootRow(ItemType.CannedFood, 18), LootRow(ItemType.Water, 14), LootRow(ItemType.Plank, 10), LootRow(ItemType.Alcohol, 7), LootRow(ItemType.MetalParts, 5)];
const LOOT_SHELTER = [LootRow(ItemType.Water, 22), LootRow(ItemType.Bread, 17), LootRow(ItemType.CannedFood, 20), LootRow(ItemType.Alcohol, 18), LootRow(ItemType.Cloth, 12), LootRow(ItemType.Herb, 6), LootRow(ItemType.Book, 5)];
const LOOT_WILD = [LootRow(ItemType.Plank, 24), LootRow(ItemType.Cloth, 20), LootRow(ItemType.Herb, 20), LootRow(ItemType.Alcohol, 16), LootRow(ItemType.Bread, 14), LootRow(ItemType.MetalParts, 6)];

function rollLoot(table, roll) {
  let cum = 0;
  for (const row of table) {
    cum += row.weight;
    if (roll < cum) return row.type;
  }
  return table[table.length - 1].type;
}

function lootTypeFor(flavor, roll) {
  switch (flavor) {
    case LootFlavor.Industrial: return rollLoot(LOOT_INDUSTRIAL, roll);
    case LootFlavor.Mall: return rollLoot(LOOT_MALL, roll);
    case LootFlavor.Shelter: return rollLoot(LOOT_SHELTER, roll);
    case LootFlavor.Wild: return rollLoot(LOOT_WILD, roll);
    default: break;
  }
  // General: the legacy 35/30/25/10 cuts.
  if (roll < 35) return ItemType.Bread;
  if (roll < 65) return ItemType.CannedFood;
  if (roll < 90) return ItemType.Water;
  return ItemType.Medkit;
}

// Room item count + rolls, shared by the (unused) floor generator and chests.
function roomLootPlan(r, c) {
  const h = hash32(r * 131 + c + 0x5eed);
  const dist = district(Math.floor(r / 5), Math.floor(c / 5));
  const tag = dist.tag;
  let n = (h >>> 3) % 3; // 0..2 items/room
  if (tag === DistrictTag.Hazard) n++;
  if (tag === DistrictTag.Safe && n === 0) n = 1;
  return { h, tag, flavor: dist.flavor, n };
}

// The world's loot lives in CHESTS (one per room with contents).
export function generateChests() {
  const out = [];
  for (let r = 0; r < ROOMS_N; r++) {
    for (let c = 0; c < ROOMS_N; c++) {
      if (r === 12 && c === 12) continue; // spawn room gets its own chest
      const { h, tag, flavor, n } = roomLootPlan(r, c);
      if (n <= 0) continue;
      const chest = makeChest(c * ROOM_PX + 100 + (h % 600), r * ROOM_PX + 100 + ((h >>> 16) % 600));
      for (let i = 0; i < n; i++) {
        const h1 = hash32(h + i * 7919);
        const roll = (h1 >>> 8) % 100;
        let t = lootTypeFor(flavor, roll);
        if (tag === DistrictTag.Safe && t === ItemType.Medkit) t = ItemType.Water;
        chestAdd(chest, t, 1);
      }
      out.push(chest);
    }
  }
  // Spawn room: ONE chest holding the starter kit, just above the player.
  const C = 12.5 * ROOM_PX;
  const kit = makeChest(C - 60, C - 150);
  for (const t of [ItemType.Bread, ItemType.Bread, ItemType.Bread,
                   ItemType.CannedFood, ItemType.Water, ItemType.Medkit])
    chestAdd(kit, t, 1);
  out.push(kit);
  return out;
}

// ── The daily airdrop crate ──
export const AIRDROP_LOCAL_X = 752;
export const AIRDROP_LOCAL_Y = 40;

export function airdropPos(day) {
  const h = hash32(Math.imul(day, 0x9e3779b9) ^ 0x517cc1b7);
  const r = h % ROOMS_N;
  const c = (h >>> 8) % ROOMS_N;
  return { x: c * ROOM_PX + AIRDROP_LOCAL_X, y: r * ROOM_PX + AIRDROP_LOCAL_Y };
}

// Compass bearing: degrees clockwise from north (north = UP on screen).
export function airdropBearing(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let deg = 0;
  if (dx !== 0 || dy !== 0) {
    deg = Math.atan2(dx, -dy) * (180 / Math.PI);
    if (deg < 0) deg += 360;
  }
  const cell = (v) => Math.floor(v / ROOM_PX);
  const sameRoom = cell(from.x) === cell(to.x) && cell(from.y) === cell(to.y);
  const rooms = sameRoom ? 0
    : Math.max(1, Math.round(Math.sqrt(dx * dx + dy * dy) / ROOM_PX));
  return { deg, rooms, sameRoom };
}

export function airdropLabel(lang, b, guards) {
  let s;
  if (lang === 0 /* ZH */) {
    s = b.sameRoom ? '空投 · 本房间' : `空投 · ${b.rooms} 房间外`;
  } else {
    s = b.sameRoom ? 'Airdrop · same room'
      : `Airdrop · ${b.rooms} ${b.rooms === 1 ? 'room' : 'rooms'} away`;
  }
  if (guards > 0) {
    s += lang === 0 ? ` · ${guards} 守卫`
      : ` · ${guards} ${guards === 1 ? 'guard' : 'guards'}`;
  }
  return s;
}

function fillAirdropChest(c, day) {
  const h = hash32(day ^ 0xa17e10a5);
  chestAdd(c, ItemType.Bread, 1);
  chestAdd(c, ItemType.Bread, 1);
  chestAdd(c, ItemType.Water, 1);
  chestAdd(c, ItemType.Water, 1);
  chestAdd(c, ItemType.Medkit, 1);
  switch ((h >>> 3) % 4) {
    case 0: chestAdd(c, ItemType.Molotov, 1); break;
    case 1: chestAdd(c, ItemType.Rattle, 1); break;
    case 2: chestAdd(c, ItemType.MetalParts, 1); chestAdd(c, ItemType.MetalParts, 1); break;
    default: chestAdd(c, ItemType.Cloth, 1); chestAdd(c, ItemType.Cloth, 1); break;
  }
}

// Exact float match: positions are pure functions of `day`.
function isAirdropAt(c, p) { return c.x === p.x && c.y === p.y; }

// Makes `out` hold EXACTLY `day`'s crate (idempotent; looted stays looted).
export function syncAirdropChest(out, day) {
  const hasDay = day > 0;
  const keep = hasDay ? airdropPos(day) : { x: -1, y: -1 };
  for (let d = 1; d <= WIN_DAYS + 1; d++) {
    if (d === day) continue;
    const p = airdropPos(d);
    if (hasDay && p.x === keep.x && p.y === keep.y) continue;
    for (let i = out.length - 1; i >= 0; i--)
      if (isAirdropAt(out[i], p)) out.splice(i, 1);
  }
  if (!hasDay) return;
  for (const c of out) if (isAirdropAt(c, keep)) return;
  const c = makeChest(keep.x, keep.y);
  fillAirdropChest(c, day);
  out.push(c);
}

// ── Pickup geometry ──
export function pickupOverlap(px, py, halfW, drawH, it) {
  const l = px - halfW, t = py, r = px + halfW, b = py + drawH;
  const il = it.x - ITEM_PICKUP_TOL, it2 = it.y - ITEM_PICKUP_TOL;
  const ir = it.x + ITEM_BOX + ITEM_PICKUP_TOL;
  const ib = it.y + ITEM_BOX + ITEM_PICKUP_TOL;
  return l < ir && r > il && t < ib && b > it2;
}

// Index of the first ground item the player could pick up, or -1.
// Placed traps / burning patches are scenery: never loot.
export function groundPickupIndex(items, px, py, halfW, drawH) {
  for (let i = 0; i < items.length; i++) {
    if (itemPlaceable(items[i].type) || itemThrowable(items[i].type)) continue;
    if (pickupOverlap(px, py, halfW, drawH, items[i])) return i;
  }
  return -1;
}

// ── Buildings ──
export const BUILDING_W = 150;
export const BUILDING_H = 116;
export const INTERIOR_PX = 800;
export const INTERIOR_DOOR_W = 120;
export const BK_LAYOUTS = 3;

export const BK = { HOME: 0, SHOP: 1, CLINIC: 2, WAREHOUSE: 3, WORKSHOP: 4, CHAPEL: 5, COUNT: 6 };
export const BC = { INTACT: 0, STOCKED: 1, RANSACKED: 2, BURNT: 3, COUNT: 4 };

export function buildingNameZh(kind) {
  return ['民居', '杂货铺', '诊所', '仓库', '工坊', '礼拜堂', '建筑'][kind] ?? '建筑';
}
export function buildingNameEn(kind) {
  return ['House', 'General Store', 'Clinic', 'Warehouse', 'Workshop', 'Chapel', 'Building'][kind] ?? 'Building';
}
export function buildingConditionNameZh(condition) {
  return ['', '囤满', '被搜空', '烧毁', '完好'][condition] ?? '完好';
}
export function buildingConditionNameEn(condition) {
  return ['', 'Stocked', 'Ransacked', 'Burnt', 'Intact'][condition] ?? 'Intact';
}

// The archetype's guaranteed cache (first chest always contains these).
export function buildingSignatureLoot(kind) {
  switch (kind) {
    case BK.HOME: return [ItemType.Bread, ItemType.Water];
    case BK.SHOP: return [ItemType.Cloth, ItemType.Bread];
    case BK.CLINIC: return [ItemType.Medkit, ItemType.Bandage];
    case BK.WAREHOUSE: return [ItemType.Plank, ItemType.Cloth];
    case BK.WORKSHOP: return [ItemType.MetalParts, ItemType.Plank];
    case BK.CHAPEL: return [ItemType.Bandage, ItemType.Herb];
    default: return [];
  }
}

function buildingLootFlavor(kind) {
  switch (kind) {
    case BK.SHOP: return LootFlavor.Mall;
    case BK.CLINIC:
    case BK.CHAPEL: return LootFlavor.Shelter;
    case BK.WAREHOUSE:
    case BK.WORKSHOP: return LootFlavor.Industrial;
    default: return LootFlavor.General;
  }
}

// District-coherent archetypes: the district decides the palette of
// possibilities, the `pick` hash varies the exact building.
function kindForFlavor(f, pick) {
  const general = [BK.HOME, BK.SHOP, BK.CHAPEL];
  const industrial = [BK.WAREHOUSE, BK.WORKSHOP, BK.WAREHOUSE];
  const mall = [BK.SHOP, BK.HOME, BK.CLINIC];
  const shelter = [BK.CLINIC, BK.CHAPEL, BK.HOME];
  const wild = [BK.HOME, BK.WAREHOUSE, BK.CHAPEL];
  const i = pick % 3;
  switch (f) {
    case LootFlavor.Industrial: return industrial[i];
    case LootFlavor.Mall: return mall[i];
    case LootFlavor.Shelter: return shelter[i];
    case LootFlavor.Wild: return wild[i];
    default: return general[i];
  }
}

// How much of the building survived (district shifts the odds).
function conditionFor(tag, pick) {
  let roll = pick % 100;
  if (tag === DistrictTag.Hazard) roll += 18;
  else if (tag === DistrictTag.Safe) roll -= 14;
  roll = Math.min(Math.max(roll, 0), 99);
  if (roll < 6) return BC.STOCKED;
  if (roll < 58) return BC.INTACT;
  if (roll < 85) return BC.RANSACKED;
  return BC.BURNT;
}

// Deterministic placement: ~1 in 4 non-spawn rooms, never overlapping a
// chest. Same world every run.
export function generateBuildings(chests) {
  const out = [];
  for (let r = 0; r < ROOMS_N; r++) {
    for (let c = 0; c < ROOMS_N; c++) {
      if (r === 12 && c === 12) continue;
      const h = hash32((Math.imul(r, 73856093) ^ Math.imul(c, 19349663) ^ 0xb01d1) >>> 0);
      if ((h >>> 4) % 100 >= 25) continue; // ~1 in 4 rooms

      const dist = districtAtRoom(r, c);
      const b = {
        kind: kindForFlavor(dist.flavor, h >>> 12),
        condition: conditionFor(dist.tag, h >>> 20),
        layout: (h >>> 6) % BK_LAYOUTS,
        x: 0, y: 0,
        chests: [],
        cleared: false,
      };
      const roomX = c * ROOM_PX;
      const roomY = r * ROOM_PX;
      const span = ROOM_PX - 2 * (WALL_THICK + 60);
      b.x = roomX + WALL_THICK + 60 + ((h >>> 16) % (span - BUILDING_W));
      b.y = roomY + WALL_THICK + 60 + ((h >>> 8) % (span - BUILDING_H));

      const hits = (ox, oy, ow, oh) =>
        b.x < ox + ow && b.x + BUILDING_W > ox && b.y < oy + oh && b.y + BUILDING_H > oy;
      let clash = false;
      for (const ch of chests)
        if (hits(ch.x - 24, ch.y - 24, ITEM_BOX + 48, ITEM_BOX + 48)) clash = true;
      if (clash) continue;
      out.push(b);
    }
  }
  return out;
}

// Hand-placed interior chest spots per archetype AND layout. Spot 0 is the
// signature cache (always present).
const BUILDING_SPOTS = [
  [ // HOME
    [[640, 220], [170, 200], [220, 560], [400, 180]],
    [[150, 120], [640, 140], [600, 600], [150, 600]],
    [[400, 140], [160, 380], [660, 300], [250, 480]],
  ],
  [ // SHOP
    [[690, 180], [180, 190], [250, 330], [250, 520]],
    [[320, 190], [540, 190], [150, 620], [650, 620]],
    [[400, 180], [180, 240], [620, 240], [620, 540]],
  ],
  [ // CLINIC
    [[400, 110], [120, 110], [660, 110], [180, 300]],
    [[160, 300], [620, 300], [160, 520], [620, 520]],
    [[140, 140], [560, 140], [300, 420], [660, 420]],
  ],
  [ // WAREHOUSE
    [[700, 320], [280, 200], [470, 190], [300, 430]],
    [[200, 140], [620, 140], [200, 500], [620, 500]],
    [[400, 220], [140, 260], [660, 260], [400, 470]],
  ],
  [ // WORKSHOP
    [[330, 240], [170, 260], [620, 260], [300, 480]],
    [[200, 320], [600, 320], [170, 610], [610, 610]],
    [[400, 200], [660, 220], [200, 500], [520, 520]],
  ],
  [ // CHAPEL
    [[400, 200], [150, 220], [650, 220], [200, 560]],
    [[120, 200], [650, 200], [120, 620], [650, 620]],
    [[400, 160], [200, 280], [600, 280], [400, 460]],
  ],
];

// Interior chests for one building (positions fixed → the room reads the
// same every visit). Called once, when the building is first entered.
export function generateBuildingInterior(b, districtSeed) {
  b.chests = [];
  const kind = b.kind >= 0 && b.kind < BK.COUNT ? b.kind : BK.HOME;
  const cond = b.condition >= 0 && b.condition < BC.COUNT ? b.condition : BC.INTACT;
  const layout = b.layout >= 0 && b.layout < BK_LAYOUTS ? b.layout : 0;
  const h = hash32((Math.trunc(b.x) * 31 + Math.trunc(b.y) * 17 + districtSeed) >>> 0);

  // Containers left behind, by condition. Spot 0 is ALWAYS used.
  let used = 3 + (h % 2); // intact: 3..4
  if (cond === BC.STOCKED) used = 4;
  else if (cond === BC.RANSACKED) used = 2 + (h % 2);
  else if (cond === BC.BURNT) used = 2;
  const keep = [true, false, false, false];
  const others = [1, 2, 3];
  const shift = (h >>> 8) % 3;
  const rotated = others.slice(shift).concat(others.slice(0, shift));
  for (let i = 0; i < used - 1; i++) keep[rotated[i]] = true;

  const sig = buildingSignatureLoot(kind);
  for (let i = 0; i < 4; i++) {
    if (!keep[i]) continue;
    const c = makeChest(BUILDING_SPOTS[kind][layout][i][0], BUILDING_SPOTS[kind][layout][i][1]);
    const hc = hash32((h ^ Math.imul(i, 2654435761)) >>> 0);
    const roll = (hc >>> 8) % 100;
    chestAdd(c, lootTypeFor(buildingLootFlavor(kind), roll), 1);
    if ((hc >>> 20) % 3 === 0) chestAdd(c, ItemType.Cloth, 1);
    if (i === 0) {
      for (const t of sig) chestAdd(c, t, 1);
      if (cond === BC.STOCKED)
        chestAdd(c, lootTypeFor(buildingLootFlavor(kind), hash32((hc ^ 0x9e3779b9) >>> 0) % 100), 1);
    }
    b.chests.push(c);
  }
  b.cleared = false;
}

// Solid world entities: would the box enter a chest the CURRENT box is not
// already inside? ("you cannot walk INTO it", not "you cannot exist in it".)
export function blockedByWorldEntities(chests, l, t, r, b, cl, ct, cr, cb) {
  const hits = (ex, ey) => {
    const er = ex + ITEM_BOX, eb = ey + ITEM_BOX;
    if (!(l < er && r > ex && t < eb && b > ey)) return false;
    return !(cl < er && cr > ex && ct < eb && cb > ey);
  };
  for (const c of chests) if (hits(c.x, c.y)) return true;
  return false;
}

// Same rule for buildings (a solid footprint).
export function blockedByBuildings(buildings, l, t, r, b, cl, ct, cr, cb) {
  for (const bd of buildings) {
    const br = bd.x + BUILDING_W, bb = bd.y + BUILDING_H;
    if (!(l < br && r > bd.x && t < bb && b > bd.y)) continue;
    if (cl < br && cr > bd.x && ct < bb && cb > bd.y) continue;
    return true;
  }
  return false;
}
