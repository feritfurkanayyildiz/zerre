// From the source of a circuit to cells, in one call.
import { Aig } from './aig.js';
import { toBits } from './bits.js';
import { patterns, cover } from './map.js';
import { buildNetlist, readBack } from './netlist.js';
import { proveEqual } from './equal.js';
import { CELLS } from '../cells/library.js';
/** cols: width of each cell; timing: from timeLibrary; limit: longest path to aim for, in picoseconds. */
export function synthesize(net, cols, timing, limit = 8000) {
  const slow = {}; for (const c of CELLS) if (c.fn) slow[c.name] = Math.max(...Object.values(timing[c.name]).map((a) => Math.max(a.up.d + a.up.r * 15, a.down.d + a.down.r * 15) + 30));
  const g = new Aig(), outs = toBits(net, g, 'tree').filter((o) => !/^file\d+\.W\[0\]$/.test(o.name)), chosen = cover(g, outs.map((o) => o.lit), patterns(CELLS), { area: (n) => cols[n], delay: (n) => slow[n] }, { limit }); return buildNetlist(g, outs, chosen, net);
}
/** Proves that the cells do the same as the source. The source is read in its plainest form, the cells by their truth tables. */
export function proveNetlist(net, nl, options) {
  const g = new Aig(), want = toBits(net, g, 'chain'), got = readBack(nl, g), missing = want.filter((o) => !got.has(o.name) && !/^file\d+\.W\[0\]$/.test(o.name)); const pairs = want.filter((o) => got.has(o.name)).map((o) => [o.lit, got.get(o.name)]); const r = proveEqual(g, pairs, options); delete r.find; return { ...r, gates: g.size, outputs: pairs.length, missing: missing.length, equal: r.equal && missing.length === 0 };
}
