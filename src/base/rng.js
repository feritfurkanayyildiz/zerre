// Seeded random numbers. The same seed always gives the same sequence, so every random failure can be replayed.
export class Rng {
  constructor(seed = 1) { this.s = seed >>> 0; }
  u32() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  int(n) { return this.u32() % n; }
  float() { return this.u32() / 4294967296; }
  range(a, b) { return a + this.int(b - a + 1); }
  chance(p) { return this.float() < p; }
  pick(list) { return list[this.int(list.length)]; }
  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}

/** FNV-style hash over 32-bit words; used to compare whole memories. */
export function hashWords(words, h = 0x811c9dc5) {
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 0x01000193) ^ (h >>> 15);
  return h >>> 0;
}
