// ── Constants — 1:1 port of C++ src/config.hpp ──────────────────────
// Solid rectangular world of 25×25 rooms; one room = one screen view.
// Only room-border walls exist (plus midpoint doors to neighbours).

export const ROOMS_N = 25;                       // rooms / axis
export const WORLD_PX = ROOMS_N * 800;           // 20000 px
export const WIN_W = 800;
export const WIN_H = 800;
export const ROOM_PX = 800;                      // room size = one screen
export const WALL_THICK = 16;
export const DOOR_WIDTH = 160;                   // midpoint door opening

export const MOVE_SPEED = 240;
export const SPRITE_PX = 72;                     // max drawn size of player sprite

// ── Animation ──
export const FRAME_DURATION = 0.18;              // seconds per animation frame

// ── District banner ──
export const BANNER_SHOW = 3.0;                  // visible seconds after entering an area
export const BANNER_FADE = 0.8;                  // fade-out seconds at the end

// ── Survival: Minecraft Java, 1:1 ──
export const MC_HP_MAX = 20;
export const MC_FOOD_MAX = 20;
export const MC_SATURATION0 = 5;
export const MC_EXHAUST_TICK = 4.0;
export const MC_EXHAUST_SPRINT = 0.1;
export const MC_WALK_MPS = 4.317;
export const MC_SPRINT_FACTOR = 1.3;
export const MC_REGEN_INTERVAL = 4;
export const MC_REGEN_FOOD_MIN = 18;
export const MC_REGEN_EXHAUST = 6;
export const MC_STARVE_INTERVAL = 4;
export const MC_STARVE_FLOOR_HP = 1;
export const MC_DEHYDRATE_INTERVAL = 4;
export const MC_DEHYDRATE_FLOOR_HP = 1;

// ── Bleeding ──
export const MC_BLEED_MAX_STACKS = 3;
export const MC_BLEED_TICK_SEC = 8;
export const MC_BLEED_HP_PER_TICK = 1;
export const MC_BLEED_FLOOR_HP = 1;
export const TRIAGE_HUNGER_COST = 4;
export const TRIAGE_THIRST_COST = 4;
export const TRIAGE_HEAL = 2;
export const MC_SPRINT_FOOD_MIN = 7;

// ── Sleep (R in a Safe district at night) ──
export const MC_SLEEP_FOOD_MIN = 7;
export const MC_SLEEP_EXHAUST_PER_HOUR = 2;
export const MC_SLEEP_HEAL_PER_HOUR = 1;

// ── Chapel vigil (E at the altar) ──
export const VIGIL_DAY_COST = 8;
export const VIGIL_DAY_HEAL = 5;
export const VIGIL_NIGHT_COST = 6;
export const VIGIL_NIGHT_HEAL = 8;
export const MC_BOOST_INTERVAL = 0.5;
export const METERS_PER_PX = MC_WALK_MPS / MOVE_SPEED;

// ── Day / night cycle ──
// 1 real second = 3 game minutes; full cycle = 480 real seconds.
export const MC_DAY_CYCLE_SEC = 480;
export const MC_DAY_START_HOUR = 6;
export const MC_NIGHT_START_HOUR = 21;
export const MC_TRANSITION_HOURS = 0.5;
export const MC_NIGHT_DEPTH = 0.14;
export const MC_NIGHT_ALPHA = 170;

// ── Survivor-guard patrol ──
export const NPC_PATROL_PX = 40;
export const NPC_PATROL_CYCLES = 24;

// ── Scene post-processing ──
export const POST_AMBIENT = 0.16;

// Derived cycle fractions (t = 0 is midnight)
export const MC_DAY_START_T = MC_DAY_START_HOUR / 24;      // 0.25 → 06:00
export const MC_NIGHT_START_T = MC_NIGHT_START_HOUR / 24;  // 0.875 → 21:00
export const MC_RAMP_T = MC_TRANSITION_HOURS / 24;         // 0.02083 → 30 min
export const MC_DUSK_WARN_T = MC_NIGHT_START_T - MC_RAMP_T;     // 20:30
export const MC_DUSK_WARN_END_T = MC_NIGHT_START_T;             // 21:00
export const DUSK_TOAST_SEC = 2.5;
export const AIRDROP_TOAST_SEC = 3.0;

// ── Airdrop guards ──
export const AIRDROP_GUARD_COUNT = 2;

// ── Night gameplay (all lerp on darkness() ∈ [0,1]) ──
export const NIGHT_ENEMY_SPEED_MULT = 1.3;
export const NIGHT_FIRST_HIT_MULT = 0.5;
export const NIGHT_SAFE_HEAL_MULT = 0.7;
export const TORCH_NIGHT_SPEED_MULT = 1.10;

// ── Danger escalation ──
export const DANGER_STEP_PER_DAY = 0.06;
export const DANGER_GRACE_DAYS = 2;
export const DANGER_MAX = 1.4;

// ── Victory ──
// 30 days, down from the C++ game's 50: the web slice is meant to be
// finishable in one sitting, and every WIN_DAYS reader (horde cadence,
// airdrop sweep, HUD "/ 30", win copy) reads this one constant.
export const WIN_DAYS = 30;

// ── Lantern ──
export const LANTERN_RADIUS_DAY = 0.45;
export const LANTERN_RADIUS_NIGHT = 0.22;
export const LIGHT_RADIUS_TORCH_NIGHT = 0.38;
export const LIGHT_R_SMOOTH_STEP = 0.012;

// ── Torch burning ──
export const TORCH_BURN_TICK_SEC = 0.5;
export const TORCH_BURN_DARK_MIN = 0.05;
export const TORCH_START_DUR = 240;
export const TORCH_BURN_TOAST_SEC = 2.0;
export const TORCH_LOW_FUEL_WARN = 60;

// ── HUD display scale ──
export const STAT_DISPLAY_SCALE = 5;
export const STAT_DISPLAY_MAX = MC_HP_MAX * STAT_DISPLAY_SCALE;

// ── Inventory geometry (items.hpp) ──
export const HOTBAR_SLOTS = 9;
export const BACKPACK_SLOTS = 27;
export const INV_SLOTS = HOTBAR_SLOTS + BACKPACK_SLOTS; // 36
export const STACK_MAX = 64;
export const ITEM_BOX = 26;      // drawn size in world px (square)
export const ITEM_PICKUP_TOL = 6; // pickup slightly reaches out

// ── District effects ──
export const SAFE_HEAL_INTERVAL = 2;
export const HAZARD_EXHAUST_MULT = 2;

// ── Combat ──
export const ENEMY_HP = 20;
export const ENEMY_SPEED = 150;
export const ENEMY_DAMAGE = 2;
export const ENEMY_ATTACK_CD = 0.6;
export const ENEMY_FIRST_HIT_DELAY = 0.35;
export const PLAYER_ATTACK_CD = 0.6;
export const PLAYER_ATTACK_DMG = 7;
export const ATTACK_RANGE = 110;

// ── Infected body types ──
export const ENEMY_RUNNER_CHANCE_PCT = 22;
export const ENEMY_BRUTE_CHANCE_PCT = 10;
export const ENEMY_RUNNER_SPEED_MULT = 1.15;
export const ENEMY_RUNNER_HP_MULT = 0.70;
export const ENEMY_BRUTE_SPEED_MULT = 0.80;
export const ENEMY_BRUTE_HP_MULT = 2.20;
export const ENEMY_BRUTE_DAMAGE_MULT = 1.50;
export const ENEMY_BRUTE_SCALE = 1.15;
export const ENEMY_BRUTE_BLEED_STACKS = 1;
export const ENEMY_ELITE_BLEED_STACKS = 2;
export const ENEMY_CHASE_SPEED_CAP = MOVE_SPEED * MC_SPRINT_FACTOR * 0.98;
export const ENEMY_RUNNER_GAIT_MULT = 1.45;
export const ENEMY_BRUTE_GAIT_MULT = 0.75;
export const ENEMY_RUNNER_KNOCKBACK_MULT = 1.25;
export const ENEMY_BRUTE_KNOCKBACK_MULT = 0.45;

// ── Midnight horde ──
export const HORDE_EVERY_DAYS = 10;
export const HORDE_BASE_COUNT = 4;
export const HORDE_COUNT_PER_STEP = 2;
export const HORDE_SPAWN_RADIUS = 250;
export const HORDE_ELITE_HP_MULT = 6;
export const HORDE_ELITE_SCALE = 1.40;
export const HORDE_ELITE_KNOCKBACK_MULT = 0.30;
export const HORDE_TOAST_SEC = 3.5;
export const ENEMY_PLAYER_MAX_OVERLAP = 21.6;
export const WEAPON_DURABILITY_PER_HIT = 1;
export const PLAYER_ATTACK_POINT_BLANK = 28;
export const ENEMY_HIT_FLASH = 0.15;
export const PLAYER_ATTACK_FLASH = 0.15;
export const PLAYER_HURT_FLASH = 0.25;

// ── Combat feel (hit-stop / shake / knockback) ──
export const HIT_STOP_HIT = 0.035;
export const HIT_STOP_KILL = 0.075;
export const SHAKE_HURT_MAG = 5.0;
export const SHAKE_HURT_TIME = 0.20;
export const SHAKE_HIT_MAG = 2.0;
export const SHAKE_HIT_TIME = 0.08;
export const SHAKE_KILL_MAG = 3.0;
export const SHAKE_KILL_TIME = 0.12;
export const SHAKE_HORDE_MAG = 8.0;
export const SHAKE_HORDE_TIME = 0.45;
export const ENEMY_KNOCKBACK = 14;

// ── Bear traps ──
export const TRAP_DAMAGE = 18;
export const TRAP_STUN_SEC = 2.5;

// ── Campfires ──
export const CAMPFIRE_BURN_TICK_SEC = 0.5;
export const CAMPFIRE_START_DUR = 480;
export const CAMPFIRE_LIGHT_RADIUS = 120;
export const CAMPFIRE_OUT_TOAST_SEC = 2.0;

// ── Molotovs ──
export const MOLOTOV_THROW_RANGE = 130;
export const MOLOTOV_PATCH_RADIUS = 60;
export const MOLOTOV_START_DUR = 21;
export const MOLOTOV_DPS = 8;

// ── Rattles ──
export const RATTLE_THROW_RANGE = 240;
export const RATTLE_MIN_RANGE = 120;
export const RATTLE_DIVERT_SEC = 5;
export const RATTLE_ARRIVE_PX = 12;
export const RATTLE_PULSE_RADIUS = 46;

// ── Attack VFX ──
export const FX_SLASH_LIFE = 0.18;
export const FX_SLASH_DRAW = 0.5;
export const FX_SLASH_SCALE0 = 0.94;
export const FX_SLASH_SCALE1 = 1.10;
export const FX_SLASH_SWEEP0 = -9;
export const FX_SLASH_SWEEP1 = 7;
export const FX_SLASH_PUSH = 10;
export const FX_IMPACT_LIFE = 0.22;
export const FX_IMPACT_DRAW = 0.42;
export const FX_IMPACT_SCALE0 = 0.70;
export const FX_IMPACT_SCALE1 = 1.12;
export const FX_IMPACT_BIG = 1.35;
export const FX_SPARK_LIFE = 0.26;
export const FX_SPARK_DRAW = 0.5;
export const FX_SPARK_SPEED = 190;
export const FX_SPARK_DRAG = 7.5;
export const FX_SPARKS_HIT = 6;
export const FX_SPARKS_KILL = 11;

// ── Crafting panel geometry (1:1 port of C++ config.hpp CL_*) ──
// Drawn AND hit-tested from this ONE set of numbers (drawCraftPanel +
// craftRowAt), so the picture and the mouse cannot drift — the same contract
// the C++ panel holds with ui.hpp. Opens from a LIVE run: state flips to
// pause behind it, exactly like the chest panel.
export const CL_W = 560;                        // panel width  (120..680)
export const CL_H = 420;                        // panel height (230..650)
export const CL_X = 120;
export const CL_Y = 230;
export const CL_ROW_Y0 = 310;                   // first recipe row, top (title block above)
export const CL_ROW_H = 52;                     // row pitch (46 box + 6 gap)
export const CL_ROW_BOX = 46;                   // row box height
export const CL_ROW_X = 140;                    // rows inset 20 px from the panel edge
export const CL_ROW_W = 520;
export const CL_ROWS = 6;                       // visible rows (MORE crafts ⇒ a hint line, never a scrollbar)
export const CL_HINT_Y = 610;                   // footer hint line (inside the panel)
export const CRAFT_TOAST_SEC = 1.6;             // 已制作 / Crafted toast lifetime

// ── Shared enums (numeric order matches C++) ──
// Dir: Down→"forward", Up→"backward", Left→"left", Right→"right".
export const Dir = { Down: 0, Up: 1, Left: 2, Right: 3, Count: 4 };
export const Frame = { Idle: 0, StepLeft: 1, StepRight: 2, Count: 3 };
export const GameState = { Menu: 0, Pause: 1, Game: 2, Dead: 3, Won: 4 };
export const Lang = { ZH: 0, EN: 1 };
