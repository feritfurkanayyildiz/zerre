import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Machine, SECOND_TICKS, RAM_BASE, applyInput } from '../src/machine/state.js';
import { PRESETS } from '../src/fault/presets.js';
import { run } from '../src/machine/fast.js';
import { GateSim } from '../src/synth/gates.js';
import { Board } from '../src/chip/board.js';
import { BrokenSim, BrokenMachine, copyMachine } from '../src/fault/broken.js';
import { cellByName } from '../src/cells/library.js';
import { cpuNet, loadChip } from '../tools/chip.mjs';
import { system } from '../tools/system.mjs';
import { powerOn } from '../src/avlu/system.js';
import { setupRandom, diffState } from './randprog.mjs';
import { Rng } from '../src/base/rng.js';
const there = existsSync(new URL('../src/chip/zerre.chip', import.meta.url)), opt = { skip: !there };
/** A random piece of damage: a whole wire or one end of it, cut (0) or shorted to the supply (1). */
export function randomFault(nl, g) { for (;;) { const i = g.int(nl.cells.length), c = nl.cells[i], cell = cellByName[c.type]; if (c.type === 'RZERO' || c.name === 'clock' || (c.type === 'DFF' && g.chance(0.7))) continue; const pins = cell.pins.filter((p) => p !== 'CK'); if (g.int(2)) { const o = cell.out; if (c.type === 'RBIT') continue; return { net: c.pins[o], value: g.int(2) }; } return { cell: i, pin: c.type === 'RBIT' ? g.pick(['D', 'E', 'F']) : g.pick(pins), value: c.type === 'RBIT' ? 0 : g.int(2) }; } }
test('damage: the quick way gives the same as computing every cell', opt, () => {
  const net = cpuNet(), { nl } = loadChip(), g = new Rng(77), N = process.env.DEEP ? 500 : 24; let same = 0, size = 0; for (let k = 0; k < N; k++) { const f = [randomFault(nl, g)], a = new Machine(), b = new Machine(), x = new Board(new GateSim(nl, net, f), a), q = new BrokenSim(net, nl, f), y = new Board(q, b); size += q.size; for (let s = 0; s < 3; s++) { const seed = 1 + g.int(5000); setupRandom(a, new Rng(seed)); setupRandom(b, new Rng(seed)); x.load(); y.load(); let hung = false; for (let j = 0; j < 220 && !hung && !a.halted; j++) { const p = x.tick(), r = y.tick(); assert.equal(p, r, `${JSON.stringify(f)} seed ${seed} step ${j}`); hung = !p; } x.save(); y.save(); assert.equal(diffState(a, b), '', JSON.stringify(f)); } same++; } console.log(`      ${same} pieces of damage, on average ${(size / N).toFixed(0)} cells had to be computed`);
});
test('without damage the game runs on the chip as on the machine', opt, () => { const net = cpuNet(), { nl } = loadChip(), m = powerOn(new Machine(), system()); run(m, 1.0 * SECOND_TICKS); const b = new BrokenMachine(net, nl, [], copyMachine(m, new Machine())); applyInput(m, 1 << 24 | 2); applyInput(b.m, 1 << 24 | 2); const t = performance.now(); run(m, 2 * SECOND_TICKS); b.run(2 * SECOND_TICKS); const ms = performance.now() - t; b.board.save(); assert.equal(diffState(m, b.m), ''); console.log(`      one second of the game in ${ms.toFixed(0)} ms`); });
test('the ready-made damage does what its text says', opt, () => {
  const net = cpuNet(), { nl } = loadChip(), base = powerOn(new Machine(), system()); run(base, 1.5 * SECOND_TICKS); const end = 2.6 * SECOND_TICKS, good = copyMachine(base, new Machine()); run(good, end); const pic = (m) => m.ram.subarray((m.fb - RAM_BASE) >>> 0, ((m.fb - RAM_BASE) >>> 0) + 129600);
  for (const p of PRESETS) { const b = new BrokenMachine(net, nl, [p], copyMachine(base, new Machine())); b.run(end); const q = pic(b.m), g = pic(good); let d = 0; for (let i = 0; i < q.length; i++) if (q[i] !== g[i]) d++; if (p.name.en === 'Nothing happened') assert.equal(d, 0); else if (p.name.en === 'No heartbeat') assert.ok(b.stuck); else assert.ok(d > (p.name.en === 'Lying clock' ? 20 : 100), `${p.name.en}: only ${d} dots differ`); if (p.name.en === 'Crashed program') assert.match(b.m.out, /stopped yilan/); }
});
test('skipping the waiting of a damaged chip changes nothing', opt, () => {
  const net = cpuNet(), { nl } = loadChip(), base = powerOn(new Machine(), system()); run(base, 1.5 * SECOND_TICKS); const g = new Rng(+(process.env.SEED ?? 11)), N = +(process.env.CUTS ?? 8), end = base.tick + 0.025 * SECOND_TICKS, stop = performance.now() + 80000; let skipped = 0, k = 0;
  for (; k < N && performance.now() < stop; k++) { const f = [randomFault(nl, g)], key = g.int(4), two = [true, false].map((jump) => { const b = new BrokenMachine(net, nl, f, copyMachine(base, new Machine())); b.jump = jump; b.run(base.tick + 0.012 * SECOND_TICKS + 0.4); assert.ok(Number.isInteger(b.m.tick)); applyInput(b.m, 1 << 24 | 1 + key); b.run(end); return b; }); const [x, y] = two; if (x.board.cycles < y.board.cycles / 2) skipped++; assert.equal(x.m.tick, y.m.tick, JSON.stringify(f)); assert.deepEqual(x.state(), y.state(), JSON.stringify(f)); assert.equal(x.stuck, y.stuck); assert.equal(Buffer.compare(x.m.ram, y.m.ram), 0, JSON.stringify(f)); assert.equal(x.m.out, y.m.out); }
  assert.ok(skipped > 0); console.log(`      ${k} cuts, ${skipped} of them could skip most of the waiting`);
});
