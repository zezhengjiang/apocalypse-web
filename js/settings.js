// ── Settings — persisted player options (localStorage) ────────────────────
// Every field here is a *preference*, never run state: it survives a reload
// and is read once at boot. A corrupt / absent store silently falls back to
// the defaults (the C++ game never blocks on a bad options file either).

export const ChestMode = { Auto: 'auto', Panel: 'panel' };

export const DEFAULTS = {
  master: 100,        // 0..100 master volume
  sfx: 100,           // 0..100 one-shot sound effects
  amb: 100,           // 0..100 looping ambience beds
  lang: 0,            // 0 zh / 1 en
  shake: true,        // screen shake on hits / hordes
  autoPickup: true,   // walk over loot to grab it (no E press)
  chestMode: ChestMode.Auto, // E takes everything | E opens the transfer panel
};

const KEY = 'apoc.settings.v1';

function num(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

export const Settings = { ...DEFAULTS };

export function loadSettings() {
  let raw = null;
  try { raw = globalThis.localStorage?.getItem(KEY); } catch { /* private mode */ }
  if (raw) {
    try {
      const o = JSON.parse(raw);
      Settings.master = num(o.master, 0, 100, DEFAULTS.master);
      Settings.sfx = num(o.sfx, 0, 100, DEFAULTS.sfx);
      Settings.amb = num(o.amb, 0, 100, DEFAULTS.amb);
      Settings.lang = num(o.lang, 0, 1, DEFAULTS.lang) | 0;
      Settings.shake = o.shake === undefined ? DEFAULTS.shake : !!o.shake;
      Settings.autoPickup = o.autoPickup === undefined
        ? DEFAULTS.autoPickup : !!o.autoPickup;
      Settings.chestMode = o.chestMode === ChestMode.Panel
        ? ChestMode.Panel : ChestMode.Auto;
    } catch { /* fall through to defaults */ }
  }
  return Settings;
}

export function saveSettings() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(Settings)); }
  catch { /* storage full / disabled: settings stay session-only */ }
}

export function setSetting(key, value) {
  Settings[key] = value;
  saveSettings();
  return value;
}
