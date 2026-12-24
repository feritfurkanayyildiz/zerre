// Two independent checks of a drawing. Neither knows how the drawing was made.
// drc: every width, gap and overlap against the rules. extract: finds the transistors and wires in the picture again.
import { L, LAYERS, RULES } from './tech.js';

/** Buckets rectangles so that neighbours are found quickly. */
class Bins {
  constructor(size = 3000) { this.size = size; this.m = new Map(); }
  add(i, r) { this.each(r, 0, (k) => { let a = this.m.get(k); if (!a) this.m.set(k, (a = [])); a.push(i); }); }
  each(r, d, f) { const s = this.size; for (let x = Math.floor((r.x0 - d) / s); x <= Math.floor((r.x1 + d) / s); x++) for (let y = Math.floor((r.y0 - d) / s); y <= Math.floor((r.y1 + d) / s); y++) f(x * 1048576 + y); }
  near(r, d, f) { const seen = new Set(); this.each(r, d, (k) => { for (const i of this.m.get(k) || []) if (!seen.has(i)) { seen.add(i); f(i); } }); }
}
/** Is the rectangle fully covered by the given ones? */
export function covered(r, list) {
  let rest = [r]; for (const c of list) { const out = []; for (const q of rest) { if (c.x1 <= q.x0 || c.x0 >= q.x1 || c.y1 <= q.y0 || c.y0 >= q.y1) { out.push(q); continue; } if (c.y0 > q.y0) out.push({ ...q, y1: c.y0 }); if (c.y1 < q.y1) out.push({ ...q, y0: c.y1 }); const y0 = Math.max(q.y0, c.y0), y1 = Math.min(q.y1, c.y1); if (c.x0 > q.x0) out.push({ x0: q.x0, x1: c.x0, y0, y1 }); if (c.x1 < q.x1) out.push({ x0: c.x1, x1: q.x1, y0, y1 }); } rest = out; if (!rest.length) return true; } return false;
}
/** A narrow rectangle is fine when it is only a slice of something wide enough: some window of full width around it must be filled. */
function wide(r, list, w) { const w0 = r.x1 - r.x0, h0 = r.y1 - r.y0, tryX = w0 >= w ? [[r.x0, r.x1]] : [[r.x0, r.x0 + w], [r.x1 - w, r.x1], [(r.x0 + r.x1 - w) / 2, (r.x0 + r.x1 + w) / 2]], tryY = h0 >= w ? [[r.y0, r.y1]] : [[r.y0, r.y0 + w], [r.y1 - w, r.y1], [(r.y0 + r.y1 - w) / 2, (r.y0 + r.y1 + w) / 2]]; return tryX.some(([x0, x1]) => tryY.some(([y0, y1]) => covered({ x0, x1, y0, y1 }, list))); }
/** How far a cut or via must be covered on each side: [layer below or above, margin]. */
const COVER = { cut: { below: ['ndiff', 'pdiff', 'poly'], above: 'm1', b: 60, a: 30 }, v1: { below: ['m1'], above: 'm2', b: 0, a: 10 }, v2: { below: ['m2'], above: 'm3', b: 10, a: 10 }, v3: { below: ['m3'], above: 'm4', b: 10, a: 10 }, v4: { below: ['m4'], above: 'm5', b: 10, a: 10 } };
/** inside: only report places for which it returns true (the rest belongs to somebody else's part of the chip). */
export function drc(shapes, limit = 50, inside = () => true) {
  const by = LAYERS.map(() => []), bad = [], say = (rule, r, more = '') => { if (bad.length < limit && inside(r)) bad.push({ rule, x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, more }); }; for (const s of shapes) by[s.l].push(s); const bins = by.map((list) => { const b = new Bins(); list.forEach((r, i) => b.add(i, r)); return b; }); let checks = 0;
  const around = (l, r, d) => { const o = []; bins[l].near(r, d, (i) => o.push(by[l][i])); return o; }, over = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  LAYERS.forEach((name, l) => { const rule = RULES[name], via = COVER[name]; by[l].forEach((r, i) => {
    checks++; const w = r.x1 - r.x0, h = r.y1 - r.y0; if (via ? w !== rule.w || h !== rule.w : Math.min(w, h) < rule.w) { if (via || !wide(r, around(l, r, rule.w), rule.w)) say(`${name} width`, r, `${w} x ${h}`); }
    bins[l].near(r, rule.s, (j) => { if (j <= i) return; const q = by[l][j], dx = Math.max(q.x0 - r.x1, r.x0 - q.x1), dy = Math.max(q.y0 - r.y1, r.y0 - q.y1); if (via && r.x0 === q.x0 && r.y0 === q.y0) return; if (dx <= 0 && dy <= 0 && !via) return; if (dx >= rule.s || dy >= rule.s) return; checks++;
      // a gap that is itself filled by the same layer is not a gap
      const gap = { x0: dx > 0 ? Math.min(r.x1, q.x1) : Math.max(r.x0, q.x0), x1: dx > 0 ? Math.max(r.x0, q.x0) : Math.min(r.x1, q.x1), y0: dy > 0 ? Math.min(r.y1, q.y1) : Math.max(r.y0, q.y0), y1: dy > 0 ? Math.max(r.y0, q.y0) : Math.min(r.y1, q.y1) }; if (gap.x1 <= gap.x0 || gap.y1 <= gap.y0 || via || !covered(gap, around(l, gap, 0))) { if (!via && (gap.x1 <= gap.x0 || gap.y1 <= gap.y0)) return; say(`${name} gap`, gap, `${dx} ${dy}`); } });
    if (via) { const m = (d) => ({ x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d }); if (!via.below.some((b) => covered(m(via.b), around(L[b], r, via.b)))) say(`${name} not covered below`, r); if (!covered(m(via.a), around(L[via.above], r, via.a))) say(`${name} not covered above`, r); }
  }); });
  // a transistor: poly must stick out of the strip, contacts must keep away from gates of other nets, strips must keep away from each other
  for (const d of ['ndiff', 'pdiff']) for (const r of by[L[d]]) { for (const p of around(L.poly, r, 0)) if (over(r, p) && p.x1 > r.x0 && p.x0 < r.x1 && p.y1 > r.y0 && p.y0 < r.y1) { checks++; if (p.y0 > r.y0 - 200 || p.y1 < r.y1 + 200) { if (!covered({ ...p, y0: r.y0 - 200, y1: r.y1 + 200, x0: Math.max(p.x0, r.x0), x1: Math.min(p.x1, r.x1) }, around(L.poly, p, 300))) say('gate too short', p); } } const well = covered({ x0: r.x0 - 0, y0: r.y0 - 200, x1: r.x1 + 0, y1: r.y1 }, around(L.nwell, r, 300)); const tap = !around(L.poly, r, 0).some((p) => over(p, r)); if ((d === 'pdiff') !== (tap ? !well : well)) say('strip in the wrong well', r); }
  for (const c of by[L.cut]) for (const p of around(L.poly, c, 120)) { const dx = Math.max(p.x0 - c.x1, c.x0 - p.x1), dy = Math.max(p.y0 - c.y1, c.y0 - p.y1); if ((dx > 0 || dy > 0) && dx < 110 && dy < 110) { const onDiff = around(L.ndiff, c, 0).concat(around(L.pdiff, c, 0)).some((r) => over(r, c)); if (onDiff) say('contact near gate', c, `${dx} ${dy}`); } }
  return { bad, checks };
}

class Union { constructor(n) { this.p = Int32Array.from({ length: n }, (_, i) => i); } find(a) { while (this.p[a] !== a) { this.p[a] = this.p[this.p[a]]; a = this.p[a]; } return a; } join(a, b) { this.p[this.find(a)] = this.find(b); } }
/** Finds transistors and nets in the drawing. Names in the input are ignored. */
export function extract(shapes) {
  const parts = [], fets = [], polys = shapes.filter((s) => s.l === L.poly), near = new Bins(); polys.forEach((p, i) => near.add(i, p));
  // strips are cut into pieces by the gates that cross them
  for (const s of shapes) { if (s.l !== L.ndiff && s.l !== L.pdiff) { if (s.l !== L.nwell) parts.push({ ...s, src: s }); continue; } const gates = []; near.near(s, 0, (i) => { const p = polys[i]; if (p.x1 > s.x0 && p.x0 < s.x1 && p.y0 < s.y0 && p.y1 > s.y1) gates.push(p); }); gates.sort((a, b) => a.x0 - b.x0); let x = s.x0; const pieces = []; for (const g of gates) { if (g.x0 < x) continue; pieces.push(parts.push({ l: s.l, x0: x, y0: s.y0, x1: g.x0, y1: s.y1, src: s }) - 1); x = g.x1; } pieces.push(parts.push({ l: s.l, x0: x, y0: s.y0, x1: s.x1, y1: s.y1, src: s }) - 1); let k = 0; x = s.x0; for (const g of gates) { if (g.x0 < x) continue; fets.push({ type: s.l === L.pdiff ? 'p' : 'n', gate: g, a: pieces[k], b: pieces[k + 1], w: s.y1 - s.y0, l: g.x1 - g.x0 }); x = g.x1; k++; } }
  const u = new Union(parts.length), bins = LAYERS.map(() => new Bins()); parts.forEach((r, i) => bins[r.l].add(i, r)); const over = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1; const VIA = { [L.cut]: [L.ndiff, L.pdiff, L.poly, L.m1], [L.v1]: [L.m1, L.m2], [L.v2]: [L.m2, L.m3], [L.v3]: [L.m3, L.m4], [L.v4]: [L.m4, L.m5] };
  parts.forEach((r, i) => { if (r.l !== L.ndiff && r.l !== L.pdiff) bins[r.l].near(r, 0, (j) => { if (j > i && over(r, parts[j])) u.join(i, j); }); for (const l of VIA[r.l] || []) bins[l].near(r, 0, (j) => { const q = parts[j]; if (q.x0 < r.x1 && r.x0 < q.x1 && q.y0 < r.y1 && r.y0 < q.y1) u.join(i, j); }); });
  const at = new Map(parts.map((p, i) => [p.src, i])); return { net: (i) => u.find(i), part: (s) => u.find(at.get(s)), parts, fets: fets.map((f) => ({ of: f.gate, type: f.type, g: u.find(at.get(f.gate)), a: u.find(f.a), b: u.find(f.b), w: f.w, l: f.l })) };
}
/** Are two transistor circuits the same? named: Map net -> name for nets that are known from outside. Both get labels that depend only on their surroundings. */
export function sameCircuit(a, namedA, b, namedB) {
  const label = (fets, named) => { let c = new Map(); const nets = new Set(fets.flatMap((f) => [f.g, f.a, f.b])); for (const n of nets) c.set(n, named.get(n) ?? '?'); for (let k = 0; k < 14; k++) { const around = new Map([...nets].map((n) => [n, []])); for (const f of fets) { const ends = [c.get(f.a), c.get(f.b)].sort().join('|'); around.get(f.g).push(`g${f.type}${f.w}(${ends})`); around.get(f.a).push(`s${f.type}${f.w}(${c.get(f.g)},${c.get(f.b)})`); around.get(f.b).push(`s${f.type}${f.w}(${c.get(f.g)},${c.get(f.a)})`); } const next = new Map(); for (const n of nets) next.set(n, named.get(n) ?? hash(c.get(n) + ':' + around.get(n).sort().join())); c = next; } return fets.map((f) => `${f.type}${f.w} ${c.get(f.g)} ${[c.get(f.a), c.get(f.b)].sort().join(' ')}`).sort(); };
  const x = label(a, namedA), y = label(b, namedB); return x.length === y.length && x.every((v, i) => v === y[i]);
}
const hash = (s) => { let h = 0xcbf29ce4, k = 0x9e3779b9; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); k = Math.imul(k ^ s.charCodeAt(i), 0x85ebca6b) ^ k >>> 13; } return (h >>> 0).toString(36) + (k >>> 0).toString(36); };
/** Checks one drawn cell against its circuit. Returns a list of problems. */
export function checkCell(cell, d) {
  const out = drc(d.shapes).bad.map((b) => `${b.rule} at ${b.x},${b.y} ${b.more}`); const x = extract(d.shapes), named = new Map(); const m1 = d.shapes.filter((s) => s.l === L.m1); const pin = (n) => { const s = m1.find((q) => q.net === n); return s && x.part(s); };
  for (const n of ['VDD', 'VSS', ...cell.pins, ...(cell.outs ?? [cell.out])]) { const k = pin(n); if (k === undefined) out.push('no metal on ' + n); else if (named.has(k)) out.push(`${n} touches ${named.get(k)}`); else named.set(k, n); }
  const want = cell.t.map(([type, g, a, b]) => ({ type, g, a, b, w: type === 'p' ? 1500 : 1000 })), names = new Map([...named.values()].map((n) => [n, n])); if (!sameCircuit(x.fets, named, want, names)) out.push(`the drawing is not the circuit (${x.fets.length} of ${want.length} transistors)`); return out;
}
