// One clock cycle of the real chip in slow motion: every signal change with its time, in picoseconds after the clock.
import { cellByName } from '../cells/library.js';
import { truth } from '../synth/netlist.js';
import { baseName } from '../synth/gates.js';
import { capOf } from '../layout/drive.js';
import { analyse } from '../layout/sta.js';
import { Heap } from '../base/heap.js';
const PINS = ['A', 'B', 'C', 'D', 'S'];
export class Motion {
  /** T: timing library, wires: from realWires. */
  constructor(nl, T, wires, period = 15000) {
    this.nl = nl; this.T = T; this.period = period; const s = analyse(nl, T, wires.wire, period); this.load = s.load; const n = nl.cells.length; this.ck = new Float64Array(n); this.readers = nl.nets.map((q, k) => { const w = wires.wire(k); return q.to.filter(([c]) => !/^(DFF|RBIT|RZERO)$/.test(nl.cells[c].type)).map(([c, p]) => [c, p, w.delay(c, p)]); }); nl.cells.forEach((c, i) => { if (c.type === 'DFF') this.ck[i] = s.up[c.pins.CK] + wires.wire(c.pins.CK).delay(i, 'CK'); });
    this.flops = []; nl.cells.forEach((c, i) => { if (c.type === 'DFF') this.flops.push(i); }); this.pin = nl.cells.map((c) => cellByName[c.type].pins); this.tt = nl.cells.map((c) => (cellByName[c.type].fn ? truth(cellByName[c.type]) : null));
    this.bus = []; nl.nets.forEach((q, k) => { if (/^file\d+\.[ab]\[\d+\]$/.test(q.name ?? '')) this.bus.push(k); }); this.busRows = new Map(this.bus.map((k) => { const q = nl.nets[k], all = [[q.from, q.pin], ...(q.more ?? [])]; return [k, all.map(([c, p]) => ({ cell: c, line: nl.cells[c].pins[p === 'QA' ? 'E' : 'F'], pin: p === 'QA' ? 'E' : 'F' }))]; })); this.lines = new Map(); for (const [k, rows] of this.busRows) for (const r of rows) { if (!this.lines.has(r.line)) this.lines.set(r.line, []); this.lines.get(r.line).push([k, r]); }
  }
  /** before, after: settled value of every wire in the cycle before and in this one. Returns the changes of each wire: [time, value, cell, pin]. */
  play(before, after) {
    const { nl, T, load, readers, pin, tt } = this, now = Uint8Array.from(before), slope = new Float32Array(now.length).fill(80), log = new Map(), heap = new Heap(4096), ev = [], plan = now.slice(), turn = new Int32Array(now.length); let count = 0; const at = (t, kind, a, b, v, c = -1) => heap.push(t, ev.push([kind, a, b, v, c, turn[a]]) - 1);
    const seen = nl.cells.map(() => 0); nl.cells.forEach((c, i) => { if (!tt[i]) return; let m = 0; pin[i].forEach((p, k) => { m |= now[c.pins[p]] << k; }); seen[i] = m; }); const set = (n, t, v, c, p) => { plan[n] = v; turn[n]++; at(t, 0, n, p, v, c); };
    for (const i of this.flops) { const q = nl.cells[i].pins.Q, v = after[q]; if (v !== now[q]) { const a = v ? T.DFF.CK.up : T.DFF.CK.down; slope[q] = a.t + a.q * load[q]; set(q, this.ck[i] + a.d + a.r * load[q] + a.s * 60, v, i, 'CK'); } } for (const p of nl.ins) if (after[p.net] !== now[p.net]) set(p.net, this.period * 0.25, after[p.net], -1, p.name);
    while (heap.n) {
      const e = ev[heap.pop()], t = heap.topKey; if (e[0] === 0) { const [, n, p, v, c, id] = e; if (id !== turn[n] || now[n] === v) continue; now[n] = v; count++; if (!log.has(n)) log.set(n, []); log.get(n).push([t, v, c, p]); for (const r of readers[n]) at(t + r[2], 1, n, r, v); const l = this.lines.get(n); if (l && v) for (const [k, r] of l) { const y = after[k]; if (plan[k] !== y) { const a = T.RBIT.read; slope[k] = a.t + a.q * load[k]; set(k, t + a.d + a.r * load[k], y, r.cell, r.pin); } } continue; }
      const [, n, [i, p], v] = e, c = nl.cells[i], k = pin[i].indexOf(p), m = (seen[i] = seen[i] & ~(1 << k) | v << k), y = tt[i][m], o = c.pins.Y; if (y === plan[o]) continue; if (y === now[o]) { plan[o] = y; turn[o]++; continue; } const a = y ? T[c.type][p].up : T[c.type][p].down; slope[o] = a.t + a.q * load[o]; set(o, t + a.d + a.r * load[o] + a.s * slope[n], y, i, p);
    }
    for (const k of this.bus) if (now[k] !== after[k]) { now[k] = after[k]; count++; } let wrong = 0; for (let n = 0; n < now.length; n++) if (now[n] !== after[n]) wrong++; return { log, wrong, count, slope };
  }
  /** Walks back from a wire through whatever switched last. Returns the cells from the first to the last. */
  path(played, before, net) { const out = []; let n = net, limit = Infinity; for (let k = 0; k < 120; k++) { const all = played.log.get(n)?.filter((e) => e[0] < limit); if (!all?.length) break; const [t, v, c, p] = all.at(-1); out.push({ net: n, at: t, value: v, cell: c, pin: p }); if (c < 0 || this.nl.cells[c].type === 'DFF') break; n = this.nl.cells[c].pins[p]; limit = t; } return out.reverse(); }
}
export const isPlain = (t) => /^(INV|BUF|DLY)$/.test(baseName(t)); export { PINS, capOf };
