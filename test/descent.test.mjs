import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Machine, SECOND_TICKS, RAM_BASE, SCREEN_W } from '../src/machine/state.js';
import { Recorder } from '../src/record/recorder.js';
import { system } from '../tools/system.mjs';
import { script } from '../tools/shot.mjs';
import { powerOn } from '../src/avlu/system.js';
import { descent } from '../tools/how.mjs';
import { Rng } from '../src/base/rng.js';
const there = existsSync(new URL('../src/chip/zerre.chip', import.meta.url));
test('dots and instructions followed down to the voltages', { skip: !there }, () => {
  const sys = system(), m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script('@0.6 key down;@0.9 click 274 34;@1.1 app 1')) { rec.run(at); rec.input(e); } rec.run(1.9 * SECOND_TICKS); const d = descent(rec), g = new Rng(21), N = process.env.DEEP ? 1000 : 25; let ms = 0, gates = 0, off = 0, offs = 0, n = 0; const why = {};
  for (let k = 0; k < N; k++) { let r; if (k % 3 !== 2) { const at = ((m.fb - RAM_BASE) >>> 0) + g.int(270) * SCREEN_W + g.int(480), t = rec.lastWrite(d.s, at, rec.end); if (t < 0) continue; r = d.explain(t, at); assert.equal(r.newByte, m.ram[at]); } else r = d.explain(1000 + g.int(rec.end - 2000)); n++; for (const c of r.checks) assert.ok(c.ok, `${k}: ${c.name} at tick ${r.tick} word ${(r.word >>> 0).toString(16)}`); ms += r.ms; gates += r.path.length; why[r.reason] = (why[r.reason] || 0) + 1; if (r.best >= 0 && r.error) { off += r.error; offs++; } }
  console.log(`      ${n} followed, ${(ms / n).toFixed(0)} ms each, ${(gates / n).toFixed(1)} cells on the way, transistors and delay table differ by ${(off / offs).toFixed(0)} ps`, JSON.stringify(why)); assert.ok(offs > n * 0.8);
});
