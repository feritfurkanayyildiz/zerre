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
test('the processor does the same as the reference, instruction by instruction', () => {
  const a = new Machine(), b = new Machine(), board = new Board(new FastSim(net), b), N = process.env.DEEP ? 15000 : 400; let cycles = 0, ticks = 0, most = 0;
  for (let s = 1; s <= N; s++) {
    setupRandom(a, new Rng(s)); setupRandom(b, new Rng(s)); board.load();
    for (let k = 0; k < 800 && !a.halted; k++) { step(a); const c = board.tick(); assert.ok(c, `seed ${s}: hangs after ${k}`); cycles += c; ticks++; if (c > most) most = c; if (a.pc !== board.sim.get('zerre.pc') || k % 16 === 15) { board.save(); const d = diffState(a, b); assert.equal(d, '', `seed ${s} after ${k} (${last.word.toString(16)}): ${d}`); } }
    board.save(); const d = diffState(a, b); assert.equal(d, '', `seed ${s}: ${d}`);
  } console.log(`      ${(ticks / 1e6).toFixed(1)} million instructions, ${(cycles / ticks).toFixed(2)} cycles each, ${most} at most`); assert.ok(most <= 40);
});
test('plain and fast circuit simulators agree', () => {
  const f = new FastSim(net), s = new SlowSim(net), g = new Rng(4); for (let k = 0; k < 1500; k++) {
    if (k % 50 === 0) for (const r of net.regs) { const v = (g.u32() & (r.w === 32 ? -1 : (1 << r.w) - 1)) >>> 0, z = r.name === 'zerre.st' ? v % 5 : v; f.set(r.name, z | 0); s.reg[r.name] = z; } for (const n of net.inputs) { const v = n.w === 32 ? g.u32() >>> 0 : n.name === 'rst' ? 0 : g.u32() & 1; f.set('in ' + n.name, v | 0); s.in[n.name] = v; }
    f.cycle(); s.cycle(); for (const o of net.outputs) assert.equal(f.get('out ' + o.name) >>> 0, s.out[o.name], `cycle ${k} ${o.name}`); for (const r of net.regs) assert.equal(f.get(r.name) >>> 0, s.reg[r.name], `cycle ${k} ${r.name}`); }
});
