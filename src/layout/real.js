// The finished wires as the timing analysis wants them.
import { cellByName } from '../cells/library.js';
import { capOf } from './drive.js';
import { wireDelays } from './wires.js';
/** Returns { wire(net) -> { c, delay(cell, pin) }, lost: ends that are not connected }. */
export function realWires({ nl, f, routes, drawn }, T) {
  const ends = nl.nets.map(() => []); nl.cells.forEach((c, i) => { const cell = cellByName[c.type], outs = cell.outs ?? [cell.out]; for (const p in c.pins) { const r = f.y[i], e = { cell: i, pin: p, spots: drawn[c.type].pins[p].map(([x, t]) => [f.x[i] + x, r * 9 + (r & 1 ? 9 - t : t)]) }; if (outs.includes(p)) ends[c.pins[p]].unshift(e); else ends[c.pins[p]].push(e); } });
  for (const p of f.pads) { const e = { cell: -1, pin: p.name, spots: [[p.x, p.y]] }; if (nl.nets[p.net].from < 0) ends[p.net].unshift(e); else ends[p.net].push(e); }
  let lost = 0; const all = nl.nets.map((q, n) => { const r = wireDelays(routes[n], ends[n], (e) => (e.cell < 0 ? 50 : capOf(T, nl.cells[e.cell].type, e.pin))); if (ends[n].length > 1) lost += r.lost ?? 0; return r; }); return { wire: (n) => ({ c: all[n].c, delay: (c, p) => all[n].delays.get(c + p) ?? 0 }), lost };
}
