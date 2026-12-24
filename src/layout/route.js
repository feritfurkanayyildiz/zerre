// Draws the wires. Four metal layers on a grid: 0 and 2 run sideways, 1 and 3 run up and down.
// At first wires may share places; every shared place becomes more expensive each round, until all wires have found their own way.
import { cellByName } from '../cells/library.js';
export const LAYERS = 4, VIA = 2.2;
/** Grid places: x = column, y = nine per row. drawn: drawing of each cell type. */
export class Router {
  constructor(nl, f, drawn) {
    this.nl = nl; this.f = f; const W = (this.W = f.W), H = (this.H = f.R * 9 + 1), A = (this.A = W * H); this.own = new Int32Array(A * LAYERS).fill(-1); const own = this.own, wall = -2;
    // supply: two columns of the top layer at every tap, and a tower of vias where they meet the supply wires of the rows
    for (const t of f.taps) for (let y = 0; y < H; y++) { own[3 * A + y * W + t] = own[3 * A + y * W + t + 1] = wall; if (y % 9 === 0) { const x = t + ((y / 9) & 1 ? 0 : 1); for (let l = 0; l < 3; l++) own[l * A + y * W + x] = wall; } }
    const put = (i, c, t) => { const r = f.y[i]; return (r * 9 + (r & 1 ? 9 - t : t)) * W + f.x[i] + c; }; this.ends = nl.nets.map(() => []); const netAt = (i, p) => nl.cells[i].pins[p];
    nl.cells.forEach((c, i) => { const d = drawn[c.type]; for (const [x, t] of d.block) own[put(i, x, t)] = wall; }); nl.cells.forEach((c, i) => { const d = drawn[c.type]; for (const p in d.pins) { const n = netAt(i, p), spots = d.pins[p].map(([x, t]) => put(i, x, t)); const cell = cellByName[c.type]; this.ends[n].push({ cell: i, pin: p, spots, out: (cell.outs ?? [cell.out]).includes(p) }); const blocked = new Set(d.block.map(([x, t]) => put(i, x, t))); for (const s of spots) if (blocked.has(s)) own[s] = n; else if (spots.length === 1) own[s] = n; } });
    for (const p of f.pads) { const l = p.side === 'left' || p.side === 'right' ? 0 : 1, s = l * A + p.y * W + p.x; this.ends[p.net].push({ cell: -1, pin: p.name, spots: [s], out: nl.nets[p.net].from < 0 }); own[s] = p.net; }
    this.jobs = []; this.ends.forEach((e, n) => { if (e.length < 2) return; e.sort((a, b) => b.out - a.out); let x0 = W, x1 = 0, y0 = H, y1 = 0; for (const q of e) { const s = q.spots[0] % A, x = s % W, y = (s / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } this.jobs.push({ n, x0, x1, y0, y1, hp: x1 - x0 + y1 - y0, tree: null, back: null }); });
    this.occ = new Uint8Array(A * LAYERS); this.hist = new Float32Array(A * LAYERS); this.g = new Float32Array(A * LAYERS); this.from = new Int32Array(A * LAYERS); this.stamp = new Int32Array(A * LAYERS); this.st = 0; this.hk = new Float32Array(1 << 18); this.hv = new Int32Array(1 << 18); this.steps = 0;
  }
  push(k, v) { let i = this.hn++; if (i === this.hk.length) { const a = new Float32Array(i * 2), b = new Int32Array(i * 2); a.set(this.hk); b.set(this.hv); this.hk = a; this.hv = b; } const hk = this.hk, hv = this.hv; while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; }
  pop() { const hk = this.hk, hv = this.hv, r = hv[0], n = --this.hn, k = hk[n], v = hv[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; return r; }
  /** Finds a way for one net. Returns false when some end cannot be reached at all. */
  net(job, share, margin) {
    const { W, H, A, own, occ, hist, g, from, stamp } = this, n = job.n, ends = this.ends[n], bx0 = Math.max(0, job.x0 - margin), bx1 = Math.min(W - 1, job.x1 + margin), by0 = Math.max(0, job.y0 - margin), by1 = Math.min(H - 1, job.y1 + margin), tree = [], back = new Map(), taps = []; const free = (s) => { const o = own[s]; return o === -1 || o === n; };
    let left = ends.slice(1); const root = ends[0]; let start = root.spots.reduce((a, b) => (occ[b] + hist[b] * 0.1 < occ[a] + hist[a] * 0.1 ? b : a)); tree.push(start); back.set(start, -1); taps.push(start); const sx = start % A % W, sy = (start % A / W) | 0, dist = (e) => { const s = e.spots[0] % A; return Math.abs(s % W - sx) + Math.abs(((s / W) | 0) - sy); }; left.sort((a, b) => dist(a) - dist(b));
    for (const e of left) {
      let tx0 = W, tx1 = 0, ty0 = H, ty1 = 0; const goal = e.spots; let hit = -1; for (const s of goal) { const a = s % A, x = a % W, y = (a / W) | 0; if (x < tx0) tx0 = x; if (x > tx1) tx1 = x; if (y < ty0) ty0 = y; if (y > ty1) ty1 = y; if (back.has(s)) hit = s; } if (hit >= 0) { taps.push(hit); continue; }
      const st = ++this.st; this.hn = 0; const far = (x, y) => (x < tx0 ? tx0 - x : x > tx1 ? x - tx1 : 0) + (y < ty0 ? ty0 - y : y > ty1 ? y - ty1 : 0); for (const v of tree) { const l = (v / A) | 0, a = v - l * A; g[v] = 0; stamp[v] = st; from[v] = -1; this.push(far(a % W, (a / W) | 0) + (l > 0 ? VIA * 0.9 : 0), v); }
      while (this.hn) { const v = this.pop(), gv = g[v]; if (gv < 0) continue; const l = (v / A) | 0, a = v - l * A, x = a % W, y = (a / W) | 0; if (l === (goal[0] / A | 0) && x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1 && goal.includes(v)) { hit = v; break; } g[v] = -gv - 1e-6; this.steps++;
        for (let d = 0; d < 4; d++) { let u, ux = x, uy = y, c = 1, ul = l; if (d === 0) { if (l & 1) { if (y >= by1) continue; u = v + W; uy++; } else { if (x >= bx1) continue; u = v + 1; ux++; } } else if (d === 1) { if (l & 1) { if (y <= by0) continue; u = v - W; uy--; } else { if (x <= bx0) continue; u = v - 1; ux--; } } else if (d === 2) { if (l === 3) continue; u = v + A; c = VIA; ul++; } else { if (l === 0) continue; u = v - A; c = VIA; ul--; } if (!free(u)) continue; const cost = gv + c * (1 + hist[u]) * (1 + occ[u] * share); if (stamp[u] === st && (g[u] < 0 || g[u] <= cost)) continue; stamp[u] = st; g[u] = cost; from[u] = v; this.push(cost + far(ux, uy) + (ul > 0 ? VIA * 0.9 : 0), u); } }
      if (hit < 0) return false; taps.push(hit); for (let v = hit; !back.has(v); v = from[v]) { tree.push(v); back.set(v, from[v]); }
    } job.tree = tree; job.back = back; job.taps = taps; job.order = [root, ...left]; return true;
  }
  /** All nets, round after round. Returns the number of places still shared. */
  run({ rounds = 60, log = null } = {}) {
    const { occ, hist, jobs } = this, order = jobs.slice().sort((a, b) => a.hp - b.hp); let share = 0.5, over = 0; for (let k = 1; k <= rounds; k++, share *= 1.6) {
      let moved = 0, stuck = 0; const t = performance.now(); for (const j of order) { if (j.tree && !j.tree.some((v) => occ[v] > 1)) continue; if (j.tree) for (const v of j.tree) occ[v]--; moved++; const old = j.tree; if (!this.net(j, Math.min(share, 1e4), 10 + 4 * k)) { stuck++; j.tree = old; } if (j.tree) for (const v of j.tree) occ[v]++; } over = 0; for (let i = 0; i < occ.length; i++) if (occ[i] > 1) { over++; hist[i] += 0.4; }
      log?.({ round: k, moved, shared: over, stuck, seconds: +((performance.now() - t) / 1000).toFixed(1), steps: this.steps }); if (!over && !stuck) return { clean: true, rounds: k }; } return { clean: false, shared: over };
  }
  /** Straight pieces and vias of one net: { wires: [layer, x0, y0, x1, y1], vias: [layer below, x, y] }; layer -1 is the cell's own metal. */
  pieces(job) {
    const { W, A } = this, wires = [], vias = [], on = new Set(job.tree), link = new Map(); for (const [v, p] of job.back) if (p >= 0) { const d = Math.abs(v - p); if (d === A) { const s = Math.min(v, p), a = s % A; vias.push([(s / A) | 0, a % W, (a / W) | 0]); } else link.set(Math.min(v, p), d); } for (const [s, d] of link) { if (link.get(s - d) === d) continue; let e = s; while (link.get(e) === d) e += d; const l = (s / A) | 0, a = s - l * A, b = e - l * A; wires.push([l, a % W, (a / W) | 0, b % W, (b / W) | 0]); } void on;
    for (const s of new Set(job.taps)) if (s < A && job.order.some((e) => e.cell >= 0 && e.spots.includes(s))) vias.push([-1, s % W, (s / W) | 0]); return { wires, vias };
  }
}
