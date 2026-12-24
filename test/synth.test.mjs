import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildNet } from '../src/chip/zerre.js';
import { CELLS, cellByName } from '../src/cells/library.js';
import { drawCell } from '../src/cells/draw.js';
import { timeLibrary } from '../src/spice/timing.js';
import { synthesize, proveNetlist } from '../src/synth/synth.js';
import { proveRules } from '../src/synth/rules.js';
import { Solver } from '../src/synth/sat.js';
import { Checker } from '../src/synth/check.js';
import { GateSim } from '../src/synth/gates.js';
import { Board } from '../src/chip/board.js';
import { Machine } from '../src/machine/state.js';
import { step } from '../src/machine/ref.js';
import { Rng } from '../src/base/rng.js';
import { setupRandom, diffState } from './randprog.mjs';
const net = buildNet(readFileSync(new URL('../src/chip/cpu.tel', import.meta.url), 'utf8').replaceAll('\r\n', '\n')), cols = Object.fromEntries(CELLS.map((c) => [c.name, drawCell(c).cols])), nl = synthesize(net, cols, timeLibrary(CELLS));
test('the solver agrees with trying everything, and its proofs hold', () => {
  const g = new Rng(3); let no = 0; for (let k = 0; k < 1500; k++) { const n = 4 + g.int(8), m = Math.round(n * (3.5 + g.float() * 2)), cl = Array.from({ length: m }, () => Array.from({ length: 1 + g.int(3) + (g.chance(0.7) ? 1 : 0) }, () => 2 * g.int(n) + g.int(2))).map((c) => [...new Set(c)]).filter((c) => !c.some((l) => c.includes(l ^ 1))); let can = false; for (let v = 0; v < 1 << n && !can; v++) can = cl.every((c) => c.some((l) => (v >> (l >> 1) & 1) !== (l & 1)));
    const c = new Checker(n); cl.forEach((q) => c.given(q)); let fine = true; const s = new Solver(n, (q) => { if (!c.follows(q)) fine = false; }); cl.forEach((q) => s.add([...q])); const r = s.solve([]); assert.equal(r, can, `case ${k}`); if (r) assert.ok(cl.every((q) => q.some((l) => s.value(l) > 0))); else { no++; assert.ok(fine && c.follows([]), `proof ${k}`); } } assert.ok(no > 100);
});
test('the checker refuses a step that does not follow', () => { const g = new Rng(9); let refused = 0; for (let k = 0; k < 400; k++) { const n = 8, cl = Array.from({ length: 14 }, () => { const v = g.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, 3); return v.map((x) => 2 * x + g.int(2)); }), q = [2 * g.int(n) + g.int(2)]; let follows = true; for (let v = 0; v < 256; v++) { const ok = (c) => c.some((l) => (v >> (l >> 1) & 1) !== (l & 1)); if (cl.every(ok) && !ok(q)) { follows = false; break; } } const c = new Checker(n); cl.forEach((x) => c.given(x)); if (c.follows(q)) assert.ok(follows); else refused++; } assert.ok(refused > 300); });
test('the cells do the same as the source of the processor, for every possible situation', () => { const r = proveNetlist(net, nl); console.log(`      ${nl.cells.length} cells, ${nl.cells.reduce((s, c) => s + cellByName[c.type].t.length, 0)} transistors, ${r.outputs} outputs proved with ${r.checked} checked steps`); assert.ok(r.equal); });
test('one wrong cell is always found', () => {
  const g = new Rng(12), swap = { NAND2: 'NOR2', NOR2: 'NAND2', AOI21: 'OAI21', OAI21: 'AOI21', NAND3: 'NOR3', NOR3: 'NAND3', XNOR2: 'XOR2', INV1: 'BUF2' }, some = nl.cells.map((c, i) => i).filter((i) => swap[nl.cells[i].type]); let hidden = 0; for (let k = 0; k < 6; k++) { const i = g.pick(some), old = nl.cells[i].type; nl.cells[i].type = swap[old]; const r = proveNetlist(net, nl, { check: false }); if (r.equal) hidden++; nl.cells[i].type = old; } assert.equal(hidden, 0);
});
test('rules that hold whatever program runs', () => { for (const r of proveRules(net)) assert.ok(r.holds, r.name); });
test('random programs run the same on the cells', () => { const a = new Machine(), b = new Machine(), board = new Board(new GateSim(nl, net), b); for (let s = 1; s <= 40; s++) { setupRandom(a, new Rng(s)); setupRandom(b, new Rng(s)); board.load(); for (let k = 0; k < 300 && !a.halted; k++) { step(a); assert.ok(board.tick()); } board.save(); assert.equal(diffState(a, b), '', 'seed ' + s); } });
