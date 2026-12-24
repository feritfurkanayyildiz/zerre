// Solves the transistors of one cell for the moment that was picked, with the voltages its neighbours really gave it.
import { Circuit, cross } from '../spice/spice.js';
import { VDD } from '../cells/tech.js';
import { cellByName } from '../cells/library.js';
const ps = 1e-12;
/** edges: [time, value] changes; first: value before. As a smooth voltage over time. */
export function wave(first, edges, slope) { const len = slope / 0.6; return (t) => { let v = first ? VDD : 0; const x = t / ps; for (const [at, to] of edges) { const a = at - len / 2; if (x <= a) break; const goal = to ? VDD : 0; v = x >= a + len ? goal : v + (goal - v) * (x - a) / len; } return v; }; }
/** A measured waveform as a function of time. */
export const replay = (w, k, shift = 0) => { const { t } = w, v = w.v[k]; let i = 0; return (x) => { x -= shift; if (x <= t[0]) return v[0]; if (x >= t.at(-1)) return v.at(-1); if (t[i] > x) i = 0; while (t[i + 1] < x) i++; return v[i] + (v[i + 1] - v[i]) * (x - t[i]) / (t[i + 1] - t[i]); }; };
/** inputs: pin -> function of time (seconds, 0 = clock edge). from, to in picoseconds. Returns times in picoseconds and the voltage of every wire inside the cell. */
export function solveCell(type, inputs, load, from, to) {
  const cell = cellByName[type], c = new Circuit(), t0 = from * ps; for (const p of cell.pins) c.source(p, (t) => inputs[p](t + t0)); c.cell(cell, {}); c.cap(cell.out, 'VSS', load * 1e-15); const names = [...new Set(cell.t.flatMap((q) => [q[1], q[2], q[3]]))].filter((n) => n[0] !== 'V'); const w = c.run((to - from) * ps, names, { tol: 1.5e-3, max: (to - from) * ps / 120 }); return { names, t: w.t.map((x) => x / ps + from), v: w.v, steps: c.steps, seconds: { t: w.t.map((x) => x + t0), v: w.v } };
}
export const crossing = (w, name, up, after = -Infinity) => { const k = w.names.indexOf(name), at = cross({ t: w.t, v: w.v }, k, VDD / 2, up, after); return at; };
