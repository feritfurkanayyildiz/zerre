// Measures every cell with the transistor simulator: how long it takes, how steep its output is, how much charge its inputs need.
// Each path from an input to an output becomes two straight lines (output rising, output falling):
//   delay = d + r * load + s * input slope,   output slope = t + q * load      (picoseconds, femtofarads)
import { Circuit, CAP, cross, ramp } from './spice.js';
import { VDD } from '../cells/tech.js';
import { cellByName } from '../cells/library.js';
const H = VDD / 2, LO = 0.2 * VDD, HI = 0.8 * VDD, ps = 1e-12, fF = 1e-15, bit = (f, v) => f(...v) & 1;
/** Charge an input needs, in femtofarads. */
export const inputCap = (cell, pin) => cell.t.reduce((s, [type, g]) => s + (g === pin ? 2 * CAP.gate * (type === 'p' ? 1.5 : 1) : 0), 0) / fF;
/** Switches one input up and down again; returns delay and output slope for a rising and a falling output. */
function swing(cell, pin, side, load, slope) {
  const c = new Circuit(), wide = 4e-9; cell.pins.forEach((p, i) => { if (p !== pin) c.source('p' + p, side[i] ? VDD : 0); }); const up = ramp(0, VDD, 0.2e-9, slope * ps / 0.6), down = ramp(0, VDD, 0.2e-9 + wide, slope * ps / 0.6); c.source('in', (t) => up(t) - down(t));
  c.cell(cell, Object.fromEntries([...cell.pins.map((p) => [p, p === pin ? 'in' : 'p' + p]), [cell.out, 'out']])); c.cap('out', 'VSS', load * fF); const w = c.run(2 * wide, ['in', 'out'], { tol: 1e-3 }), res = {}; const high = w.v[1][0] > H;
  for (const [t0, inUp] of [[0, true], [0.2e-9 + wide, false]]) { const outUp = inUp !== high, a = cross(w, 0, H, inUp, t0), b = cross(w, 1, H, outUp, t0), s0 = cross(w, 1, outUp ? LO : HI, outUp, t0), s1 = cross(w, 1, outUp ? HI : LO, outUp, t0); if (a < 0 || b < 0 || s0 < 0 || s1 < 0) return null; res[outUp ? 'up' : 'down'] = { d: (b - a) / ps, t: (s1 - s0) / ps, inUp }; } return res;
}
const line = (a, b, c, C0, C1, S0, S1) => { const r = (b.d - a.d) / (C1 - C0), s = (c.d - a.d) / (S1 - S0), q = (b.t - a.t) / (C1 - C0); return { d: a.d - r * C0 - s * S0, r, s, t: a.t - q * C0, q }; };
const worse = (a, b) => (!a ? b : a.d + a.r * 20 + a.s * 80 >= b.d + b.r * 20 + b.s * 80 ? a : b);
/** The two lines for each input of a logic cell. inv says whether the output moves against the input (null: both happen). */
export function timeCell(cell) {
  const out = {}, C0 = 5, C1 = 40, S0 = 40, S1 = 160; for (const pin of cell.pins) { const k = cell.pins.indexOf(pin), n = cell.pins.length, r = { cap: inputCap(cell, pin), up: null, down: null, inv: undefined }; for (let v = 0; v < 1 << n; v++) { if (v >> k & 1) continue; const side = cell.pins.map((_, i) => v >> i & 1), on = side.slice(); on[k] = 1; const y0 = bit(cell.fn, side), y1 = bit(cell.fn, on); if (y0 === y1) continue; const inv = y0 === 1; r.inv = r.inv === undefined || r.inv === inv ? inv : null; const a = swing(cell, pin, side, C0, S0), b = swing(cell, pin, side, C1, S0), c = swing(cell, pin, side, C0, S1); for (const e of ['up', 'down']) r[e] = worse(r[e], line(a[e], b[e], c[e], C0, C1, S0, S1)); } out[pin] = r; } return out;
}
const flop = (dataAt, rise, load = 5, slope = 60) => { const c = new Circuit(); c.source('d', rise ? ramp(0, VDD, dataAt, 60 * ps) : ramp(VDD, 0, dataAt, 60 * ps)); c.source('ck', ramp(0, VDD, 3e-9, slope * ps / 0.6)); c.cell(cellByName.DFF, { D: 'd', CK: 'ck', Q: 'q' }); c.cap('q', 'VSS', load * fF); const v = rise ? [1.8, 0, 1.8, 0, 0] : [0, 1.8, 0, 1.8, 1.8]; return c.run(5e-9, ['ck', 'q'], { start: { a: v[0], b: v[1], c: v[2], e: v[3], q: v[4], cb: 1.8, ci: 0 } }); };
/** Clock to output, and how early the data must be there (setup) and how long it must stay (hold). */
export function timeFlop() {
  const arc = (rise, load, slope) => { const w = flop(1e-9, rise, load, slope), at = cross(w, 1, H, rise), s0 = cross(w, 1, rise ? LO : HI, rise), s1 = cross(w, 1, rise ? HI : LO, rise); return { d: (at - cross(w, 0, H, true)) / ps, t: (s1 - s0) / ps }; }, lines = (rise) => line(arc(rise, 5, 40), arc(rise, 40, 40), arc(rise, 5, 160), 5, 40, 40, 160);
  const edge = (keeps) => { let lo = -600, hi = 600; for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (keeps(mid)) hi = mid; else lo = mid; } return hi; }; // smallest margin that still works
  const setup = Math.max(...[true, false].map((r) => edge((m) => { const w = flop(3e-9 + 50 * ps - 30 * ps - m * ps, r); const v = w.v[1].at(-1); return r ? v > HI : v < LO; })));
  const hold = Math.max(...[true, false].map((r) => edge((m) => { const c = new Circuit(), t0 = 3e-9 + 50 * ps - 30 * ps; c.source('d', (t) => { const a = ramp(0, VDD, 1e-9, 60 * ps)(t), b = ramp(0, VDD, t0 + m * ps, 60 * ps)(t), v = a - b; return r ? v : VDD - v; }); c.source('ck', ramp(0, VDD, 3e-9, 100 * ps)); c.cell(cellByName.DFF, { D: 'd', CK: 'ck', Q: 'q' }); c.cap('q', 'VSS', 5 * fF); const v = r ? [1.8, 0, 1.8, 0, 0] : [0, 1.8, 0, 1.8, 1.8]; const w = c.run(5e-9, ['q'], { start: { a: v[0], b: v[1], c: v[2], e: v[3], q: v[4], cb: 1.8, ci: 0 } }).v[0].at(-1); return r ? w > HI : w < LO; })));
  return { CK: { cap: inputCap(cellByName.DFF, 'CK'), up: lines(true), down: lines(false), inv: null }, D: { cap: inputCap(cellByName.DFF, 'D') }, setup, hold };
}
/** The register file bit: from the read line to the shared wire, and how long a write takes. */
export function timeBit() {
  const cell = cellByName.RBIT, read = (one, load) => { const c = new Circuit(); c.source('D', 0); c.source('W', 0); c.source('WB', VDD); c.source('F', 0); c.source('FB', VDD); c.source('E', ramp(0, VDD, 1e-9, 100 * ps)); c.source('EB', ramp(VDD, 0, 1e-9, 100 * ps)); const pins = Object.fromEntries([...cell.pins, 'QA', 'QB'].map((p) => [p, p])); c.cell(cell, pins); c.cell(cell, { ...pins, E: 'EB', EB: 'E', QB: 'qb2' }, 'o.'); c.cap('QA', 'VSS', load * fF); const w = c.run(6e-9, ['QA'], { start: { a: one ? 0 : 1.8, b: one ? 1.8 : 0, 'o.a': one ? 1.8 : 0, 'o.b': one ? 0 : 1.8, QA: one ? 0 : 1.8, QB: 0 } }); const rise = w.v[0].at(-1) > w.v[0][0]; return { d: Math.max(0, (cross(w, 0, H, rise) - 1.05e-9) / ps), t: (cross(w, 0, rise ? HI : LO, rise) - cross(w, 0, rise ? LO : HI, rise)) / ps, rise, end: w.v[0].at(-1) }; };
  const write = Math.max(...[0, 1].map((one) => { const c = new Circuit(); c.source('D', one ? VDD : 0); c.source('W', ramp(0, VDD, 1e-9, 100 * ps)); c.source('WB', ramp(VDD, 0, 1e-9, 100 * ps)); for (const p of ['E', 'F']) { c.source(p, 0); c.source(p + 'B', VDD); } c.cell(cell, Object.fromEntries([...cell.pins, 'QA', 'QB'].map((p) => [p, p]))); const w = c.run(4e-9, ['b'], { start: { a: one ? 1.8 : 0, b: one ? 0 : 1.8 } }); return (cross(w, 0, one ? HI : LO, !!one) - 1.05e-9) / ps; }));
  const caps = Object.fromEntries(cell.pins.map((p) => [p, { cap: inputCap(cell, p) }])), a = read(true, 20), b = read(true, 200), lines = { d: a.d - (b.d - a.d) / 180 * 20, r: (b.d - a.d) / 180, s: 0.4, t: a.t - (b.t - a.t) / 180 * 20, q: (b.t - a.t) / 180 }; return { ...caps, read: lines, write, endCap: (CAP.gate + CAP.end * 0.5) * 2.5 / fF };
}
export function timeLibrary(cells) { const out = {}; for (const c of cells) if (c.fn) out[c.name] = timeCell(c); out.DFF = timeFlop(); out.RBIT = timeBit(); out.RZERO = Object.fromEntries(['E', 'EB', 'F', 'FB'].map((p) => [p, { cap: inputCap(cellByName.RZERO, p) }])); return out; }
