// ── Audio — port of audio.hpp / audio.cpp ────────────────────────────────
// One-shot SFX (restart semantics: replaying restarts the voice) plus two
// looping ambience beds. Failure-soft: any load error just leaves the game
// silent, never throws into the frame loop.

const SFX_NAMES = [
  'step', 'swing', 'hit', 'hurt', 'pickup', 'use', 'fail', 'death',
  'menumove', 'confirm', 'kill', 'horde',
];
const SFX_VOLUMES = [
  45, 70, 80, 85, 75, 75, 60, 90, 50, 65, 85, 95,
];
const AMB_NAMES = ['amb_day', 'amb_night'];
const AMB_VOLUMES = [26, 30];

export const Sfx = {};
SFX_NAMES.forEach((n, i) => { Sfx[n] = i; });

export const Amb = { Day: 0, Night: 1, Count: 2 };

export class Audio_ {
  constructor(root = 'assets/sounds/') {
    this.root = root;
    this.ok = false;
    this.muted = false;
    this.voices = [];
    this.ambVoices = [];
    this.ambNow = -1;
    for (let i = 0; i < SFX_NAMES.length; i++) {
      const a = new Audio(this.root + SFX_NAMES[i] + '.wav');
      a.volume = SFX_VOLUMES[i] / 100;
      a.preload = 'auto';
      this.voices.push(a);
    }
    for (let i = 0; i < AMB_NAMES.length; i++) {
      const a = new Audio(this.root + AMB_NAMES[i] + '.wav');
      a.volume = AMB_VOLUMES[i] / 100;
      a.loop = true;
      a.preload = 'auto';
      this.ambVoices.push(a);
    }
    this.ok = true;
  }

  play(s, pitch = 1) {
    if (!this.ok || this.muted || s < 0 || s >= this.voices.length) return;
    const base = this.voices[s];
    const v = base.paused || base.ended ? base : base.cloneNode();
    v.volume = SFX_VOLUMES[s] / 100;
    try { v.currentTime = 0; } catch { /* not seekable yet */ }
    v.playbackRate = pitch;
    v.play().catch(() => {});
  }

  // Same-bed calls are a free no-op — the caller drives this every frame.
  ambience(a) {
    if (!this.ok) return;
    if (a === Amb.Count) {
      for (const v of this.ambVoices) { v.pause(); v.currentTime = 0; }
      this.ambNow = -1;
      return;
    }
    if (this.ambNow === a) return;
    if (this.ambNow >= 0) {
      const cur = this.ambVoices[this.ambNow];
      cur.pause();
      cur.currentTime = 0;
    }
    this.ambNow = a;
    const v = this.ambVoices[a];
    v.volume = AMB_VOLUMES[a] / 100;
    if (!this.muted) v.play().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (m) for (const v of this.ambVoices) v.pause();
    else if (this.ambNow >= 0) this.ambVoices[this.ambNow].play().catch(() => {});
  }
}
