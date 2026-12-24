import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, load } from '../src/soz/compile.js';
import { check } from '../src/soz/types.js';
import { Interp, Trap } from '../src/soz/interp.js';
import { Machine, RAM_BASE } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { Rng } from '../src/base/rng.js';
import { randomProgram } from './sozgen.mjs';

const ENTRY = 'li sp, 0x80700000\nla t0, trap\ncsrw mtvec, t0\ncall main\nj stop\ntrap: csrr a0, mcause\nstop: li t0, 0x10000004\nli t1, 1\nsw t1, 0(t0)\nend: j end';
const SAY = 'say: li t0, 0x10000000\nsrli t1, a0, 24\nsw t1, 0(t0)\nsrli t1, a0, 16\nsw t1, 0(t0)\nsrli t1, a0, 8\nsw t1, 0(t0)\nsw a0, 0(t0)\nret';
const m = new Machine();
export function runCompiled(src, passes) {
  const im = compile('main', (n) => (n === 'main' ? src : null), { entry: ENTRY.replace('call main', src.includes('__') ? 'call main' : 'call main'), asm: SAY, passes });
  m.ram.fill(0, 0, im.bytes.length + im.bss + 64); m.loadImage(im.bytes); m.loadRegs({ ...new Machine.Blank(), pc: RAM_BASE | 0 }); m.out = '';
  run(m, 40e6); let end = 'ok';
  if (!m.halted) end = 'time'; else if (m.mcause === 3) { const pc = m.mepc - RAM_BASE >>> 0, kind = im.traps.get(pc); end = `${kind}@${im.locs[im.pcLoc[pc >> 2]].p >> 8}`; } else if (m.mcause) end = 'cause ' + m.mcause + ' at ' + (m.mepc >>> 0).toString(16);
  return { out: m.out, end, ticks: m.tick };
}
Machine.Blank = class { constructor() { Object.assign(this, { x: new Int32Array(32), priv: 3, waiting: 0, tick: 0, mstatus: 0, mie: 0, mcause: 0, mepc: 0, halted: 0, inq: [] }); } };
export function runTree(src) {
  const prog = check(load('main', (n) => (n === 'main' ? src : null)).decls); let out = '', end = 'ok';
  try { const it = new Interp(prog, { say(v) { out += String.fromCharCode(v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255); return 0; } }); it.fuel = 200000; it.call('main'); } catch (e) { if (!(e instanceof Trap)) throw e; end = e.kind === 'fuel' ? 'fuel' : `${e.kind}@${e.p >> 8}`; }
  return { out, end };
}
const N = process.env.DEEP ? 20000 : 1200, SHARD = Number(process.env.SHARD || 0);
let plain = 0, better = 0;
if (!process.argv[1].includes('fuzz')) for (let part = 0; part < 2; part++) test(`random programs, part ${part}`, () => {
  let traps = 0, skipped = 0;
  for (let s = part * N / 2; s < (part + 1) * N / 2; s++) {
    const src = randomProgram(new Rng(s + 1 + SHARD * 1e6)); let want; try { want = runTree(src); } catch (e) { if (!/zero|outside/.test(e.message)) throw e; want = { end: 'fuel' }; } if (want.end === 'fuel') { skipped++; continue; }
    if (want.end !== 'ok') traps++;
    for (const passes of [false, {}]) {
      let got; try { got = runCompiled(src, passes); } catch (e) { e.message = `seed ${s}: ${e.message}`; throw e; }
      if (got.end !== want.end || got.out !== want.out) assert.fail(`seed ${s} passes ${JSON.stringify(passes)}: ${got.end} / ${want.end}, output ${got.out === want.out ? 'same' : 'differs'}`);
      if (passes) better += got.ticks; else plain += got.ticks;
    }
  }
  assert.ok(traps > N / 100 && skipped < N / 5, `traps ${traps}, skipped ${skipped}`);
});
if (!process.argv[1].includes('fuzz')) test('the improvements of the compiler help', () => { console.error(`      plain ${plain}, improved ${better}, ratio ${(plain / better).toFixed(2)}`); assert.ok(plain > better * 1.3); });
