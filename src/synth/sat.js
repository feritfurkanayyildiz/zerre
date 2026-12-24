// A SAT solver: finds values that make every clause true, or shows that there are none.
// Literals are 2 * variable + (1 if negated). Learned clauses are handed to `learn`, so that somebody else can check them.
export class Solver {
  constructor(n, learn = null) { this.n = n; this.watch = Array.from({ length: 2 * n }, () => []); this.val = new Int8Array(n); this.level = new Int32Array(n); this.why = new Array(n).fill(null); this.trail = []; this.lim = []; this.head = 0; this.act = new Float64Array(n); this.inc = 1; this.phase = new Int8Array(n).fill(-1); this.learn = learn; this.seen = new Uint8Array(n); this.ok = true; this.learned = []; this.conflicts = 0; this.heap = []; this.pos = new Int32Array(n).fill(-1); for (let v = 0; v < n; v++) this.put(v); }
  // variables ordered by how often they took part in conflicts
  put(v) { if (this.pos[v] >= 0) return; this.pos[v] = this.heap.length; this.heap.push(v); this.up(this.pos[v]); }
  up(i) { const { heap: h, pos, act } = this, v = h[i]; while (i) { const p = (i - 1) >> 1; if (act[h[p]] >= act[v]) break; h[i] = h[p]; pos[h[i]] = i; i = p; } h[i] = v; pos[v] = i; }
  top() { const { heap: h, pos, act } = this, t = h[0], v = h.pop(); pos[t] = -1; if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && act[h[c + 1]] > act[h[c]]) c++; if (act[h[c]] <= act[v]) break; h[i] = h[c]; pos[h[i]] = i; i = c; } h[i] = v; pos[v] = i; } return t; }
  value(l) { const x = this.val[l >> 1]; return l & 1 ? -x : x; }
  add(c) { if (!this.ok) return; if (c.length === 1) { if (this.value(c[0]) < 0) this.ok = false; else if (this.value(c[0]) === 0) this.set(c[0], null); return; } this.watch[c[0]].push(c); this.watch[c[1]].push(c); }
  set(l, c) { const v = l >> 1; this.val[v] = l & 1 ? -1 : 1; this.level[v] = this.lim.length; this.why[v] = c; this.trail.push(l); }
  propagate() {
    while (this.head < this.trail.length) { const f = this.trail[this.head++] ^ 1, w = this.watch[f]; let j = 0; for (let i = 0; i < w.length; i++) { const c = w[i]; if (c.dead) continue; if (c[0] === f) { c[0] = c[1]; c[1] = f; } if (this.value(c[0]) > 0) { w[j++] = c; continue; } let k = 2; for (; k < c.length; k++) if (this.value(c[k]) >= 0) break; if (k < c.length) { c[1] = c[k]; c[k] = f; this.watch[c[1]].push(c); continue; } w[j++] = c; if (this.value(c[0]) < 0) { for (i++; i < w.length; i++) w[j++] = w[i]; w.length = j; return c; } this.set(c[0], c); } w.length = j; } return null;
  }
  back(lv) { if (this.lim.length <= lv) return; const at = this.lim[lv]; for (let i = this.trail.length - 1; i >= at; i--) { const v = this.trail[i] >> 1; this.phase[v] = this.val[v]; this.val[v] = 0; this.why[v] = null; this.put(v); } this.trail.length = at; this.lim.length = lv; this.head = at; }
  bump(v) { if ((this.act[v] += this.inc) > 1e100) { for (let i = 0; i < this.n; i++) this.act[i] *= 1e-100; this.inc *= 1e-100; } if (this.pos[v] >= 0) this.up(this.pos[v]); }
  analyse(c) {
    const { seen, level, trail, why } = this, now = this.lim.length, out = [0], clean = []; let open = 0, i = trail.length - 1, p = -1; for (;;) { for (const l of c) { const v = l >> 1; if (l === p || seen[v] || level[v] === 0) continue; seen[v] = 1; clean.push(v); this.bump(v); if (level[v] === now) open++; else out.push(l); } while (!seen[trail[i] >> 1]) i--; p = trail[i--]; c = why[p >> 1]; if (--open === 0) break; } out[0] = p ^ 1;
    const kept = [out[0]]; for (let k = 1; k < out.length; k++) { const r = why[out[k] >> 1]; if (!r || r.some((l) => (l >> 1) !== (out[k] >> 1) && !seen[l >> 1] && level[l >> 1] > 0)) kept.push(out[k]); } for (const v of clean) seen[v] = 0; let bt = 0; for (let k = 1; k < kept.length; k++) if (level[kept[k] >> 1] > bt) { bt = level[kept[k] >> 1]; const t = kept[1]; kept[1] = kept[k]; kept[k] = t; } return { c: kept, bt };
  }
  /** true: solvable (see val), false: impossible, null: gave up. */
  solve(assume, limit = Infinity) {
    if (!this.ok || this.propagate()) { this.ok = false; return false; } let since = 0, room = 100, start = this.conflicts;
    for (;;) {
      const c = this.propagate(); if (c) { this.conflicts++; since++; if (this.lim.length === 0) { this.ok = false; return false; } const { c: k, bt } = this.analyse(c); this.learn?.(k); this.back(bt); if (k.length === 1) { this.back(0); if (this.value(k[0]) < 0) { this.ok = false; return false; } if (this.value(k[0]) === 0) this.set(k[0], null); } else { k.lbd = new Set(k.map((l) => this.level[l >> 1])).size; this.watch[k[0]].push(k); this.watch[k[1]].push(k); this.learned.push(k); this.set(k[0], k); } this.inc *= 1.06; if (this.conflicts - start > limit) { this.back(0); return null; } continue; }
      if (since >= room) { since = 0; room = Math.min(room * 1.3, 2000); this.back(0); if (this.learned.length > 3000) { this.learned.sort((a, b) => a.lbd - b.lbd || a.length - b.length); const keep = this.learned.length >> 1; for (let i = keep; i < this.learned.length; i++) if (this.learned[i].lbd > 2 && !this.why.includes(this.learned[i])) this.learned[i].dead = true; this.learned = this.learned.filter((q) => !q.dead); } continue; }
      if (this.lim.length < assume.length) { const a = assume[this.lim.length], v = this.value(a); if (v < 0) { this.back(0); return false; } this.lim.push(this.trail.length); if (v === 0) this.set(a, null); continue; }
      let v = -1; while (this.heap.length) { v = this.top(); if (this.val[v] === 0) break; v = -1; } if (v < 0) return true; this.lim.push(this.trail.length); this.set(2 * v + (this.phase[v] > 0 ? 0 : 1), null);
    }
  }
}
