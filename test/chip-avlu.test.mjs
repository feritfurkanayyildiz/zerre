import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Machine, applyInput, SECOND_TICKS } from '../src/machine/state.js';
import { step, last } from '../src/machine/ref.js';
import { run } from '../src/machine/fast.js';
import { FastSim } from '../src/tel/fast.js';
import { SlowSim } from '../src/tel/slow.js';
import { Board } from '../src/chip/board.js';
import { buildNet } from '../src/chip/zerre.js';
import { Rng } from '../src/base/rng.js';
import { setupRandom, diffState } from './randprog.mjs';
import { system } from '../tools/system.mjs';
import { script } from '../tools/shot.mjs';
import { powerOn } from '../src/avlu/system.js';
const src = readFileSync(new URL('../src/chip/cpu.tel', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), net = buildNet(src);
test('Avlu starts on the processor and draws the same picture', () => {
  const sys = system(), a = powerOn(new Machine(), sys), b = powerOn(new Machine(), sys), board = new Board(new FastSim(net), b); board.load(); const evs = script('@0.55 key up;@0.6 app 6'), end = Math.round((process.env.DEEP ? 3 : 0.75) * SECOND_TICKS), t0 = performance.now(); let i = 0;
  for (const [at, e] of evs) { run(a, at); applyInput(a, e); } run(a, end); while (b.tick < end) { while (i < evs.length && evs[i][0] === b.tick) applyInput(b, evs[i++][1]); board.cycle(); }
  board.save(); assert.equal(diffState(a, b), ''); assert.equal(b.out, 'Avlu\n'); assert.ok(Buffer.from(a.ram.buffer).equals(Buffer.from(b.ram.buffer))); const s = (performance.now() - t0) / 1000; console.log(`      ${(board.cycles / 1e6).toFixed(1)} million cycles, ${(board.cycles / s / 1e6).toFixed(1)} million per second, ${(board.cycles / end).toFixed(2)} cycles per tick`);
});
