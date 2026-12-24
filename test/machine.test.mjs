import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../src/machine/state.js';
import { runRef, step, last } from '../src/machine/ref.js';
import { run } from '../src/machine/fast.js';
import { assemble, disasm } from '../src/machine/asm.js';
import { Rng } from '../src/base/rng.js';
import { setupRandom, diffState } from './randprog.mjs';

const N = process.env.DEEP ? 10000 : 1000;
test(`fast model equals reference on ${N} random programs`, () => {
  const a = new Machine(), b = new Machine(); let traps = 0;
  for (let s = 1; s <= N; s++) {
    setupRandom(a, new Rng(s)); setupRandom(b, new Rng(s));
    const start = a.tick;
    for (let k = 1; k <= 4; k++) {           // four pieces, so different stopping points are covered too
      while (a.tick < start + k * 250 && !a.halted) { step(a); if (last.trap) traps++; }
      run(b, start + k * 250);
      const d = diffState(a, b); assert.equal(d, '', `seed ${s}: ${d}`);
    }
  }
  assert.ok(traps > N, 'traps are really exercised: ' + traps);
});
test('assembler, disassembler and a small program', () => {
  const src = 'li a0, 10\nli a1, 0\nloop: add a1, a1, a0\naddi a0, a0, -1\nbnez a0, loop\nli t0, 0x10000004\nsw a1, 0(t0)';
  const { words } = assemble(src); const m = new Machine(); m.i32.set(words); runRef(m, 1000);
  assert.equal(m.halted, 55); assert.equal(disasm(words[2], 8), 'add a1, a1, a0');
});
test('waiting stops exactly at the timer', () => {
  const { words } = assemble('li t0, 0x80\ncsrw mie, t0\nli t1, 0x10001000\nli t2, 5000\nsw zero, 12(t1)\nsw t2, 8(t1)\nwfi\ncsrr a0, time\nli t0, 0x10000004\nsw a0, 0(t0)');
  for (const f of [run, runRef]) { const m = new Machine(); m.i32.set(words); while (!m.halted) f(m, m.tick + 137); assert.equal(m.x[10], 5000); }
});
