// ── Deterministic RNG — port of the C++ hash32 / LCG helpers ────────
// splitmix-style avalanche — stable across platforms/builds (uint32 math).

export function hash32(x) {
  x = (x + 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

// combine two 32-bit ids into one (room hash: row/col → seed)
export function hash2(a, b) {
  return hash32((hash32(a) ^ (b >>> 0) * 0x9e3779b9) >>> 0);
}

// C++ `std::mt19937`-free LCG used by world generation in the original
// (see world gen seeds). Numerical recipe: mm = a*x + c (mod 2^32).
export class Lcg {
  constructor(seed) { this.s = seed >>> 0; }
  next() {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s;
  }
  // uniform float in [0,1)
  float() { return this.next() / 4294967296; }
  // integer in [0, n)
  int(n) { return this.next() % n; }
}
