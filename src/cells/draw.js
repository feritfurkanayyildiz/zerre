// Draws a cell by itself: orders the transistors so that neighbours share their ends, then wires them on a small grid.
import { P, HEIGHT, L, GATE, WN, WP, N0, P0, RAIL } from './tech.js';
import { Rng } from '../base/rng.js';

const T = 10; // wire rows 0..9; rows 0 and 9 are the supply wires
/** Finds an order of transistor pairs with few breaks and short wires. Each slot holds one p and one n transistor. */
function arrange(cell, g, tries) {
  const ps = cell.t.filter((t) => t[0] === 'p'), ns = cell.t.filter((t) => t[0] === 'n'), n = ps.length, left = [...ns], pairs = ps.map((p) => { let i = left.findIndex((q) => q[1] === p[1]); return i < 0 ? { p, n: null, fp: 0, fn: 0 } : { p, n: left.splice(i, 1)[0], fp: 0, fn: 0 }; });
  for (const q of pairs) if (!q.n) q.n = left.shift(); let cur = g.shuffle(pairs.map((q) => ({ ...q })));
  const cost = (a) => { let c = 0, col = 0; const lo = new Map(), hi = new Map(), see = (net, x) => { if (net === 'VDD' || net === 'VSS') return; if (!lo.has(net) || x < lo.get(net)) lo.set(net, x); if (!hi.has(net) || x > hi.get(net)) hi.set(net, x); }; let rp = null, rn = null; for (const q of a) { const [pl, pr] = q.fp ? [q.p[3], q.p[2]] : [q.p[2], q.p[3]], [nl, nr] = q.fn ? [q.n[3], q.n[2]] : [q.n[2], q.n[3]]; if (rp !== null && (rp !== pl || rn !== nl)) { c += 9; col++; } see(pl, col); see(nl, col); see(q.p[1], col + 0.5); see(q.n[1], col + 0.5); col++; see(pr, col); see(nr, col); rp = pr; rn = nr; } for (const [k, v] of lo) c += hi.get(k) - v; return c; };
  let c = cost(cur), best = cur, bc = c; for (let k = 0; k < tries; k++) {
    const next = cur.map((q) => ({ ...q })), m = g.int(5), i = g.int(n), j = g.int(n); if (m === 0) [next[i], next[j]] = [next[j], next[i]]; else if (m === 1) next[i].fp ^= 1; else if (m === 2) next[i].fn ^= 1; else if (m === 3) { const a = Math.min(i, j), b = Math.max(i, j) + 1, part = next.slice(a, b).reverse().map((q) => ({ ...q, fp: q.fp ^ 1, fn: q.fn ^ 1 })); next.splice(a, b - a, ...part); } else if (next[i].n[1] === next[j].n[1]) [next[i].n, next[j].n] = [next[j].n, next[i].n]; else continue;
    const d = cost(next) - c, temp = 4 * (1 - k / tries) + 0.05; if (d <= 0 || g.float() < Math.exp(-d / temp)) { cur = next; c += d; if (c < bc) { bc = c; best = cur; } }
  } return best;
}
/** Lays the pairs out: which net each column and each gate carries. */
function columns(order) {
  const slots = [], pcol = [], ncol = []; let col = 0, rp = null, rn = null; for (const q of order) { const [pl, pr] = q.fp ? [q.p[3], q.p[2]] : [q.p[2], q.p[3]], [nl, nr] = q.fn ? [q.n[3], q.n[2]] : [q.n[2], q.n[3]]; if (rp !== null && (rp !== pl || rn !== nl)) { slots.push(null); col++; } pcol[col] = pl; ncol[col] = nl; slots.push({ p: q.p[1], n: q.n[1] }); col++; pcol[col] = pr; ncol[col] = nr; rp = pr; rn = nr; } return { slots, pcol, ncol, cols: col + 1 };
}
function wire(cell, lay) {
  const { slots, pcol, ncol, cols } = lay, X = 2 * cols + 1, N = X * T * 2, id = (x, t, l) => (l * T + t) * X + x, groups = new Map(); const add = (net, nodes, kind) => { if (!groups.has(net)) groups.set(net, []); groups.get(net).push({ nodes, kind }); };
  const count = new Map(); const bump = (k) => count.set(k, (count.get(k) || 0) + 1); for (const t of cell.t) { bump(t[2]); bump(t[3]); } const gateNets = new Set(cell.t.map((t) => t[1])), outs = cell.outs ?? [cell.out], pins = new Set([...cell.pins, ...outs]);
  for (const [cs, rows, side] of [[pcol, [7, 8], 'p'], [ncol, [2, 1], 'n']]) for (let c = 0; c < cols; c++) { const net = cs[c]; if (!net) continue; const here = (slots[c - 1] ? 1 : 0) + (slots[c] ? 1 : 0); if (!gateNets.has(net) && !pins.has(net) && net[0] !== 'V' && count.get(net) === here) continue; add(net, rows.map((t) => id(2 * c + 1, t, 0)), side); }
  // a gate contact sits on the gate line, or half a step beside it when no other gate stands there
  slots.forEach((s, i) => { if (!s) return; const at = [2 * i + 2, ...(slots[i - 1] ? [] : [2 * i + 1]), ...(slots[i + 1] ? [] : [2 * i + 3])], spots = (rows) => rows.flatMap((t) => at.map((x) => id(x, t, 0))); if (s.p === s.n) add(s.p, spots([4, 3, 5]), `g${i}`); else { add(s.p, spots([5]), `g${i}`); add(s.n, spots([3]), `g${i}`); } });
  for (const pin of cell.pins) { const a = []; for (let c = 0; c < cols; c++) for (let t = 2; t <= 7; t++) a.push(id(2 * c + 1, t, 0)); add(pin, a, 'pin'); }
  // supply nets start from their rail
  const nets = [...groups.keys()], start = new Map(); const rail = (t) => { const a = []; for (let x = 1; x < X - 1; x++) a.push(id(x, t, 0)); return a; }; start.set('VDD', rail(9)); start.set('VSS', rail(0));
  const occ = new Map(), hist = new Float32Array(N), paths = new Map(); // occ: node -> set of nets that use it or its neighbour
  const near = (v) => { const l = v >= X * T ? 1 : 0, x = v % X; return l ? [v] : [v, ...(x > 0 ? [v - 1] : []), ...(x < X - 1 ? [v + 1] : [])]; };
  const put = (net, on) => { for (const v of paths.get(net) ?? []) for (const u of near(v)) { let s = occ.get(u); if (!s) occ.set(u, (s = new Map())); const k = (s.get(net) || 0) + (on ? 1 : -1); if (k > 0) s.set(net, k); else s.delete(net); } };
  const g = new Float64Array(N), from = new Int32Array(N); const route = (net, pf) => {
    const list = groups.get(net).slice(); const tree = new Set(start.get(net) ?? []); const used = []; if (!tree.size) { const f = list.shift(); const v = f.nodes.reduce((a, b) => (others(b, net) < others(a, net) ? b : a)); tree.add(v); used.push([f, v]); }
    while (list.length) { // nearest group next
      g.fill(Infinity); const q = []; for (const v of tree) { g[v] = 0; from[v] = -1; q.push(v); } const goal = new Map(); for (const h of list) for (const v of h.nodes) if (!goal.has(v)) goal.set(v, h); const done = new Uint8Array(N); let hit = -1;
      while (q.length) { let b = 0; for (let i = 1; i < q.length; i++) if (g[q[i]] < g[q[b]]) b = i; const v = q[b]; q[b] = q.at(-1); q.pop(); if (done[v]) continue; done[v] = 1; if (goal.has(v)) { hit = v; break; } const l = v >= X * T ? 1 : 0, r = v - l * X * T, x = r % X, t = r / X | 0; const go = (u, c) => { const k = g[v] + c * (1 + hist[u]) + others(u, net) * pf; if (k < g[u]) { g[u] = k; from[u] = v; q.push(u); } }; if (l === 0) { if (t > 0 && t < 9) { if (x > 1) go(v - 1, 0.5); if (x < X - 2) go(v + 1, 0.5); } if (t > 1) go(v - X, 1); if (t < 8) go(v + X, 1); if (x & 1 && t > 0 && t < 9) go(v + X * T, 3); } else { if (t > 1) go(v - X, 1.4); if (t < 8) go(v + X, 1.4); go(v - X * T, 3); } }
      if (hit < 0) return false; const h = goal.get(hit); used.push([h, hit]); list.splice(list.indexOf(h), 1); for (let v = hit; v !== -1; v = from[v]) tree.add(v);
    } paths.set(net, [...tree]); taps.set(net, used); return true; };
  const others = (v, net) => { const s = occ.get(v); return s ? s.size - (s.has(net) ? 1 : 0) : 0; }, taps = new Map(); // near() already spreads each wire to its neighbours
  for (let round = 0, pf = 1; round < 60; round++, pf *= 1.4) { for (const net of nets) { put(net, false); if (!route(net, pf)) return null; put(net, true); } let bad = 0; for (const net of nets) for (const v of paths.get(net)) if (others(v, net)) { bad++; hist[v] += 0.6; } if (!bad) return { paths, taps, X, id }; } return null;
}
/** Turns the solution into rectangles: { l, x0, y0, x1, y1, net }. */
function shapes(cell, lay, w) {
  const { slots, pcol, ncol, cols } = lay, { paths, taps, X } = w, out = [], R = (l, x0, y0, x1, y1, net = '') => out.push({ l: L[l], x0, y0, x1, y1, net }), width = cols * P; R('nwell', 0, 2650, width, HEIGHT); R('m1', 0, -RAIL / 2, width, RAIL / 2, 'VSS'); R('m1', 0, HEIGHT - RAIL / 2, width, HEIGHT + RAIL / 2, 'VDD');
  for (const [cs, l, y0, y1] of [[pcol, 'pdiff', P0, P0 + WP], [ncol, 'ndiff', N0, N0 + WN]]) for (let a = 0; a < cols;) { if (!cs[a]) { a++; continue; } let b = a; while (b < cols - 1 && slots[b]) b++; R(l, a * P + 300 - 160, y0, b * P + 300 + 160, y1); a = b + 1; }
  const row = (t) => t * P, h = GATE / 2; slots.forEach((s, i) => { if (!s) return; const x = (i + 1) * P; if (s.p === s.n) R('poly', x - h, N0 - 220, x + h, P0 + WP + 220, s.p); else { R('poly', x - h, N0 - 220, x + h, row(3) + 180, s.n); R('poly', x - h, row(5) - 180, x + h, P0 + WP + 220, s.p); } });
  const M = 130; for (const [net, nodes] of paths) { const set = new Set(nodes); for (const v of nodes) { const l = v >= X * T ? 1 : 0, r = v - l * X * T, x = (r % X) * 300, t = r / X | 0; if (t === 0 || t === 9) { continue; } const name = l ? 'm2' : 'm1', m = l ? 140 : M; let joined = false; if (set.has(v + X) && t < 8 || (t === 8 && set.has(v + X) && l === 0)) { R(name, x - m, row(t) - m, x + m, row(t + 1) + m, net); joined = true; } if (t === 1 && set.has(v - X) && l === 0) R(name, x - m, 0, x + m, row(1) + m, net); if (l === 0 && set.has(v + 1)) { R(name, x - m, row(t) - m, x + 300 + m, row(t) + m, net); joined = true; } if (!joined) R(name, x - m, row(t) - m, x + m, row(t) + m, net); if (l === 0 && set.has(v + X * T)) R('v1', x - 130, row(t) - 130, x + 130, row(t) + 130, net); } for (const [h2, v] of taps.get(net)) if (h2.kind !== 'pin') { const x = (v % X) * 300, y = row(v / X | 0); R('cut', x - 100, y - 100, x + 100, y + 100, net); if (h2.kind[0] === 'g') { const gx = (Number(h2.kind.slice(1)) + 1) * P; R('poly', Math.min(x - 180, gx - h), y - 180, Math.max(x + 180, gx + h), y + 180, net); } } }
  // two wires of one net side by side: fill the slit between them
  for (const [net, nodes] of paths) { const set = new Set(nodes); for (const v of nodes) { if (v >= X * T) continue; const x = (v % X) * 300, t = v / X | 0; const up = (q) => set.has(q) && (t === 8 ? net === 'VDD' && set.has(q + X) : set.has(q + X)); if (t >= 1 && t <= 8 && up(v) && up(v + 1)) R('m1', x - M, row(t) - M, x + 300 + M, row(t + 1) + M, net); if (t === 1 && net === 'VSS' && set.has(v - X) && set.has(v + 1) && set.has(v + 1 - X)) R('m1', x - M, 0, x + 300 + M, row(1) + M, net); } }
  return { width, shapes: out };
}
/** Places a via can land on for each pin: [column, row] on the wiring grid. */
function access(cell, w, cols) {
  const { paths, X } = w, m2 = new Set(); for (const [, nodes] of paths) for (const v of nodes) if (v >= X * T) m2.add(v - X * T); const out = {}; for (const pin of [...cell.pins, ...(cell.outs ?? [cell.out])]) { out[pin] = []; const own = new Set(paths.get(pin)); for (const v of own) if (v < X * T && (v % X) & 1) { const t = v / X | 0; if (t > 0 && t < 9 && (!m2.has(v) || own.has(v + X * T))) out[pin].push([(v % X) >> 1, t]); } } const block = [...m2].map((v) => [(v % X) >> 1, v / X | 0]); return { pins: out, block, cols };
}
/** Draws one cell. Returns { name, cols, width, shapes, pins, block, slots } or throws. */
export function drawCell(cell, seed = 1) {
  const g = new Rng(seed); let best = null; for (let k = 0; k < 24; k++) { const lay = columns(arrange(cell, g, 400 + 250 * cell.t.length)); if (best && lay.cols >= best.cols && k > 4) continue; const w = wire(cell, lay); if (!w) continue; const a = access(cell, w, lay.cols); if (Object.values(a.pins).some((p) => !p.length)) continue; const m2 = [...w.paths.values()].flat().filter((v) => v >= w.X * T).length, score = lay.cols * 10 + m2; if (!best || score < best.score) best = { score, cols: lay.cols, ...a, ...shapes(cell, lay, w), slots: lay.slots, pcol: lay.pcol, ncol: lay.ncol }; }
  if (!best) throw new Error('could not draw ' + cell.name); return { name: cell.name, ...best };
}
/** Empty cells: wells, supply wires, and for TAP the contacts to the ground and the well. */
export function drawEmpty(c) {
  const width = c.cols * P, s = [{ l: L.nwell, x0: 0, y0: 2650, x1: width, y1: HEIGHT, net: '' }, { l: L.m1, x0: 0, y0: -RAIL / 2, x1: width, y1: RAIL / 2, net: 'VSS' }, { l: L.m1, x0: 0, y0: HEIGHT - RAIL / 2, x1: width, y1: HEIGHT + RAIL / 2, net: 'VDD' }];
  if (c.tap) for (const [l, y, net, r0, r1] of [['pdiff', 600, 'VSS', 0, 730], ['ndiff', 4800, 'VDD', 4670, HEIGHT]]) { s.push({ l: L[l], x0: 440, y0: y - 160, x1: 760, y1: y + 160, net }, { l: L.cut, x0: 500, y0: y - 100, x1: 700, y1: y + 100, net }, { l: L.m1, x0: 470, y0: r0, x1: 730, y1: r1, net }); } return { name: c.name, cols: c.cols, width, shapes: s, pins: {}, block: [], slots: [] };
}
