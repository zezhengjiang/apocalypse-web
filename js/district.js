// ── Districts / 区域 — port of src/district.cpp + district.hpp ──────
// The 25×25 rooms are grouped into 5×5 super-blocks of 5×5 rooms each.
// Every super-block is one district: floor colour + HUD banner + gameplay
// tag (Safe = heal / no zombies, Hazard = sprint exhaustion ×2 + extra loot).

export const DistrictTag = { Normal: 0, Safe: 1, Hazard: 2 };
export const LootFlavor = { General: 0, Industrial: 1, Mall: 2, Shelter: 3, Wild: 4 };

// 5 muted earth tones — one per (blockRow + blockCol) % 5 stripe.
const PALETTE = [
  [48, 44, 38],   // 0 ash / 灰烬
  [92, 58, 42],   // 1 rust / 锈红
  [78, 72, 56],   // 2 dust / 尘土
  [104, 76, 40],  // 3 dirt / 泥褐
  [58, 66, 48],   // 4 mold / 苔霉
];

// The 25 districts, indexed [blockRow][blockCol]. Row 0 = north.
const T = DistrictTag;
const F = LootFlavor;
const DISTRICTS = [
  [ // ── north ──
    { zh: '灰烬墓园',     en: 'Ashen Cemetery',    tag: T.Hazard, flavor: F.General },
    { zh: '锈铁工厂',     en: 'Rustworks',         tag: T.Normal, flavor: F.Industrial },
    { zh: '尘暴荒原',     en: 'Dustplain',         tag: T.Normal, flavor: F.Wild },
    { zh: '枯泥沼泽',     en: 'Deadmire',          tag: T.Normal, flavor: F.Wild },
    { zh: '苔侵林地',     en: 'Moldwood',          tag: T.Normal, flavor: F.Wild },
  ],
  [ // ── upper middle ──
    { zh: '断壁街区',     en: 'Ruinblock',         tag: T.Normal, flavor: F.Mall },
    { zh: '塌方矿区',     en: 'Caved Mines',       tag: T.Normal, flavor: F.Industrial },
    { zh: '干涸水库',     en: 'Dry Reservoir',     tag: T.Normal, flavor: F.Wild },
    { zh: '旧城环路',     en: 'Old Ring Road',     tag: T.Normal, flavor: F.Mall },
    { zh: '疫病隔离带',   en: 'Quarantine Zone',   tag: T.Hazard, flavor: F.General },
  ],
  [ // ── centre ──
    { zh: '铁路枢纽',     en: 'Rail Hub',          tag: T.Normal, flavor: F.Industrial },
    { zh: '废弃商场',     en: 'Deadmall',          tag: T.Normal, flavor: F.Mall },
    { zh: '避难中心',     en: 'Shelter Center',    tag: T.Safe,   flavor: F.Shelter },
    { zh: '焚烧坑',       en: 'Burn Pits',         tag: T.Hazard, flavor: F.General },
    { zh: '荒废农田',     en: 'Fallow Fields',     tag: T.Safe,   flavor: F.Shelter },
  ],
  [ // ── lower middle ──
    { zh: '港口仓库',     en: 'Dock Warehouses',   tag: T.Normal, flavor: F.Industrial },
    { zh: '霓虹夜市',     en: 'Neon Nightmarket',  tag: T.Safe,   flavor: F.Mall },
    { zh: '市政废厅',     en: 'Ruined Civic Hall', tag: T.Normal, flavor: F.General },
    { zh: '地下管网',     en: 'Underworks',        tag: T.Normal, flavor: F.Industrial },
    { zh: '黑水河岸',     en: 'Blackwater Bank',   tag: T.Hazard, flavor: F.Wild },
  ],
  [ // ── south ──
    { zh: '空军坟场',     en: 'Aircraft Graveyard',tag: T.Normal, flavor: F.Industrial },
    { zh: '油罐荒原',     en: 'Tanker Flats',      tag: T.Normal, flavor: F.Industrial },
    { zh: '砂石采场',     en: 'Quarry',            tag: T.Normal, flavor: F.Industrial },
    { zh: '蚀骨海岸',     en: 'Corroded Coast',    tag: T.Normal, flavor: F.Wild },
    { zh: '末日圣所',     en: 'Last Sanctuary',    tag: T.Safe,   flavor: F.Shelter },
  ],
];

export function district(blockRow, blockCol) {
  const br = Math.min(Math.max(blockRow, 0), 4);
  const bc = Math.min(Math.max(blockCol, 0), 4);
  return DISTRICTS[br][bc];
}

export function districtFloorColor(blockRow, blockCol) {
  if (blockRow < 0 || blockRow > 4 || blockCol < 0 || blockCol > 4)
    return [30, 30, 30]; // outside the world
  return PALETTE[(blockRow + blockCol) % 5];
}

export function districtAtRoom(roomRow, roomCol) {
  return district(Math.floor(roomRow / 5), Math.floor(roomCol / 5));
}
