// The simplest circuit there is: only two-input AND gates, where every wire may be inverted.
// A literal is 2 * node + (1 if inverted). Node 0 is the constant 0, so literal 0 is false and 1 is true.
export class Aig {
  constructor() { this.a = [-1]; this.b = [-1]; this.src = [0]; this.names = new Map(); this.map = new Map(); this.s = 0; this.inputs = []; }
  get size() { return this.a.length; }
  input(name) { let n = this.names.get(name); if (n === undefined) { n = this.a.push(-2) - 1; this.b.push(-2); this.src.push(this.s); this.names.set(name, n); this.inputs.push({ name, n }); } return n * 2; }
  isAnd(n) { return this.a[n] >= 0; }
  and(x, y) {
    if (x > y) [x, y] = [y, x]; if (x === 0 || x === (y ^ 1)) return 0; if (x === 1 || x === y) return y;
    for (const [p, q] of [[x, y], [y, x]]) { const n = p >> 1; if (this.a[n] < 0) continue; const a = this.a[n], b = this.b[n]; if (!(p & 1)) { if (a === q || b === q) return p; if (a === (q ^ 1) || b === (q ^ 1)) return 0; } else { if (a === (q ^ 1) || b === (q ^ 1)) return q; if (a === q) return this.and(q, b ^ 1); if (b === q) return this.and(q, a ^ 1); } }
    const k = x * 67108864 + y, f = this.map.get(k); if (f !== undefined) return f; const n = this.a.push(x) - 1; this.b.push(y); this.src.push(this.s); this.map.set(k, n * 2); return n * 2;
  }
  or(x, y) { return this.and(x ^ 1, y ^ 1) ^ 1; }
  xor(x, y) { return this.or(this.and(x, y ^ 1), this.and(x ^ 1, y)); }
  mux(s, x, y) { return x === y ? x : this.or(this.and(s, x), this.and(s ^ 1, y)); }
  /** Joins many signals pairwise, so that no path becomes long. */
  all(list) { let l = list.slice(); if (!l.length) return 1; while (l.length > 1) { const o = []; for (let i = 0; i < l.length; i += 2) o.push(i + 1 < l.length ? this.and(l[i], l[i + 1]) : l[i]); l = o; } return l[0]; }
  /** Values of all nodes for 32 random situations at once. get(name) gives 32 values of an input. */
  evaluate(get, v = new Int32Array(this.size)) { for (const i of this.inputs) v[i.n] = get(i.name); const { a, b } = this; for (let n = 1; n < a.length; n++) { const x = a[n], y = b[n]; if (x >= 0) v[n] = (v[x >> 1] ^ -(x & 1)) & (v[y >> 1] ^ -(y & 1)); } return v; }
  /** Marks everything the given literals depend on. */
  cone(lits) { const seen = new Uint8Array(this.size), st = lits.map((l) => l >> 1); while (st.length) { const n = st.pop(); if (seen[n]) continue; seen[n] = 1; if (this.a[n] >= 0) st.push(this.a[n] >> 1, this.b[n] >> 1); } return seen; }
}
export const value = (v, l) => v[l >> 1] ^ -(l & 1);
