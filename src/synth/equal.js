// Proves that two circuits do the same: same inputs, same outputs, for every possible situation.
// Both are put into one graph. Random situations suggest which wires could be equal; the solver then proves it from the inputs up.
import { Solver } from './sat.js';
import { Checker } from './check.js';
import { Rng } from '../base/rng.js';
/**
 * g: one graph that holds both circuits. pairs: literals that must be equal. samples: extra situations (name -> 32 values).
 * Returns { equal, merges, conflicts, lemmas, checked, failed }.
 */
export function proveEqual(g, pairs, { samples = [], check = true, seed = 1, log = null } = {}) {
  const N = g.size, rng = new Rng(seed), rounds = []; const sim = (get) => { rounds.push(g.evaluate(get)); }; for (const s of samples) sim(s); for (let k = 0; k < 24; k++) sim(() => rng.u32() | 0);
  const checker = check ? new Checker(N) : null; if (checker) { checker.given([1]); for (let n = 1; n < N; n++) if (g.isAnd(n)) { const o = 2 * n, x = g.a[n], y = g.b[n]; checker.given([o ^ 1, x]); checker.given([o ^ 1, y]); checker.given([o, x ^ 1, y ^ 1]); } }
  const used = g.cone(pairs.flat()), rep = new Int32Array(N); for (let n = 0; n < N; n++) rep[n] = 2 * n; const find = (l) => { let r = rep[l >> 1] ^ (l & 1); while (rep[r >> 1] !== (r & ~1)) r = rep[r >> 1] ^ (r & 1); return r; };
  let merges = 0, conflicts = 0, lemmas = 0, refuted = 0, bad = 0, strash = new Map();
  // signature of a wire: its values in all situations, turned so that the first one is 0
  const key = (n) => { const f = rounds[0][n] & 1 ? -1 : 0; let h = 17, k = 5; for (const r of rounds) { const x = r[n] ^ f; h = Math.imul(h ^ x, 0x01000193) ^ h >>> 15; k = Math.imul(k ^ x, 0x85ebca6b) ^ k >>> 13; } return (h >>> 0) * 1048576 + (k >>> 12); };
  /** Can the two literals differ? Looks at a small window first and widens it while that is not enough. */
  const differ = (p, q, cap) => { for (let size = 60; ; size *= 5) {
    const id = new Map(), nodes = [], var_ = (n) => { let i = id.get(n); if (i === undefined) { i = nodes.push(n) - 1; id.set(n, i); } return i; }; var_(p >> 1); var_(q >> 1); const cl = []; let i = 0, open = false;
    for (; i < nodes.length; i++) { const n = nodes[i]; if (n === 0) { cl.push([1 + 2 * i]); continue; } if (!g.isAnd(n)) continue; if (i >= size) { open = true; continue; } const x = find(g.a[n]), y = find(g.b[n]), a = 2 * var_(x >> 1) + (x & 1), b = 2 * var_(y >> 1) + (y & 1), o = 2 * i; cl.push([o ^ 1, a], [o ^ 1, b], a === b ? [o, a ^ 1] : [o, a ^ 1, b ^ 1]); }
    const held = [], out = (c) => { lemmas++; if (checker) { const l = c.map((l) => 2 * nodes[l >> 1] + (l & 1)); if (!checker.follows(l)) bad++; held.push(checker.last); } }; const s = new Solver(nodes.length, out); for (const c of cl) if (!c.some((l) => c.includes(l ^ 1))) s.add(c); const P = p & 1, Q = 2 * id.get(q >> 1) + (q & 1); let r = s.solve([P, Q ^ 1], cap); if (r === false) { say([p ^ 1, q]); r = s.solve([P ^ 1, Q], cap); if (r === false) say([p, q ^ 1]); } conflicts += s.conflicts; for (const h of held) checker?.forget(h);
    if (r === false) return false; if (r === null) return null; if (!open) { const m = new Map(); nodes.forEach((n, k) => m.set(n, s.val[k] > 0 ? 1 : 0)); return m; } } };
  const say = (l) => { lemmas++; if (checker && !checker.follows(l)) bad++; };
  const byKey = new Map(); const insert = (n) => { const k = key(n), c = byKey.get(k); if (c) c.push(n); else byKey.set(k, [n]); }; const rebuild = (upto) => { byKey.clear(); for (let n = 0; n < upto; n++) if ((used[n] || n === 0) && rep[n] === 2 * n) insert(n); };
  insert(0); for (let n = 1; n < N; n++) {
    if (!used[n]) continue; if (g.isAnd(n)) { const x = find(g.a[n]), y = find(g.b[n]), lo = Math.min(x, y), hi = Math.max(x, y), k = lo * 67108864 + hi; let m = lo === 0 || lo === (hi ^ 1) ? 0 : lo === 1 || lo === hi ? hi : strash.get(k); if (m !== undefined) { m = find(m); say([2 * n + 1, m]); say([2 * n, m ^ 1]); rep[n] = m; merges++; continue; } strash.set(k, 2 * n); }
    let tries = 0; for (;;) { const c = byKey.get(key(n)) ?? []; let hit = false, again = false; for (const r of c) { if (++tries > 12) break; const inv = (rounds[0][n] ^ rounds[0][r]) & 1, q = 2 * r + inv; const d = differ(2 * n, q, 20000); if (d === false) { rep[n] = q; merges++; hit = true; break; } if (d) { refuted++; const at = new Map(); sim((name) => { const i = g.names.get(name), v = d.get(i); let x = v === undefined ? rng.u32() | 0 : -v; if (v !== undefined) for (let b = 1; b < 32; b++) if (rng.int(40) === 0) x ^= 1 << b; return x; }); again = true; break; } } if (hit) break; if (again) { rebuild(n); continue; } insert(n); break; }
    if (log && n % 4000 === 0) log(n, N, { merges, refuted, conflicts, lemmas });
  }
  const failed = pairs.filter(([x, y]) => find(x) !== find(y)).length; if (checker) for (const [x, y] of pairs) { if (x === y) continue; if (!checker.follows([x ^ 1, y]) || !checker.follows([x, y ^ 1])) bad++; } return { equal: failed === 0 && bad === 0, failed, merges, conflicts, lemmas, refuted, checked: checker?.steps ?? 0, bad, find };
}
