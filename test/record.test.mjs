import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine, SECOND_TICKS, RAM_BASE, event } from '../src/machine/state.js';
import { step, last } from '../src/machine/ref.js';
import { Recorder, SNAP } from '../src/record/recorder.js';
import { system } from '../tools/system.mjs';
import { script } from '../tools/shot.mjs';
import { powerOn } from '../src/avlu/system.js';
import { hashWords, Rng } from '../src/base/rng.js';
const sys = system(), W = (m) => [new Uint32Array(m.ram.buffer), new Uint32Array(m.disk.buffer)];
export const print = (m) => { const [r, d] = W(m), s = m.saveRegs(); return hashWords(r, hashWords(d, 7)) + JSON.stringify([...s.x, s.pc, s.priv, s.waiting, s.tick, s.mepc, s.mtimecmp, s.inq, [...s.sound], s.diskSector]); };
export function record(text, end) { const m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script(text)) { rec.run(at); rec.input(e); } rec.run(Math.round(end * SECOND_TICKS)); return rec; }
const PLAY = '@1 click 274 34;@1.2 app 1;@2 press up;@2.6 release up;@2.7 press right;@3.1 release right;@3.4 app 2;@4 drag 200 100 260 130;@5 app 3;@5.5 type Merhaba;@6.5 click 110 58;@7 app 0;@8 key up;@8.5 key left';
test('any moment can be rebuilt exactly', () => {
  const g = new Rng(3), marks = []; const m = powerOn(new Machine(), sys), rec = new Recorder(m), evs = script(PLAY).map((e) => [...e]); let t = 0;
  while (t < 9 * SECOND_TICKS) { t += g.int(SECOND_TICKS / 2) + 1000; while (evs.length && evs[0][0] < t) { rec.run(evs[0][0]); rec.input(evs.shift()[1]); } rec.run(t); marks.push([t, print(m)]); }
  const s = new Machine(), s2 = new Machine(); for (const i of g.shuffle([...marks.keys()])) { rec.goTo(i & 1 ? s : s2, marks[i][0]); assert.equal(print(i & 1 ? s : s2), marks[i][1], `moment ${marks[i][0]}`); }
  console.log(`recording: ${(rec.size() / 1e6 / 9).toFixed(2)} MB per second`); let worst = 0, sum = 0; for (let i = 0; i < 40; i++) { const at = g.int(9 * SECOND_TICKS), t0 = performance.now(); rec.goTo(s, at); const d = performance.now() - t0; sum += d; worst = Math.max(worst, d); } console.log(`rewind: ${(sum / 40).toFixed(0)} ms on average, ${worst.toFixed(0)} ms at worst`);
  // go back, take another way, and everything after that is the new way
  const [bt, bp] = marks[Math.floor(marks.length / 2)]; rec.branch(bt); assert.equal(print(rec.m), bp); rec.input(event(1, 65)); rec.run(bt + 3 * SNAP); const now = print(rec.m); rec.goTo(s, bt + 3 * SNAP); assert.equal(print(s), now); rec.goTo(s, bt); assert.equal(print(s), bp);
});
test('the last write to a place is found exactly', () => {
  const rec = record('@1 click 274 34;@1.2 app 3;@1.6 type ab', 2.0 - 0.01), s = new Machine(), g = new Rng(9), m = powerOn(new Machine(), sys), lastAt = new Map(), places = [], fb = (rec.m.fb - RAM_BASE) >>> 0;
  for (let i = 0; i < 14; i++) places.push(fb + g.int(129600)); for (let i = 0; i < 10; i++) places.push(0x100000 + g.int(0x90000)); for (let i = 0; i < 6; i++) places.push(g.int(60000)); const want = new Set(places);
  const end = rec.end; let i = 0; // the slow way: watch every single store
  while (m.tick < end) { while (i < rec.inputs.length && rec.inputs[i].tick <= m.tick) m.inq.push(rec.inputs[i++].word); if (m.waiting && !(m.mie & m.mip())) { m.tick = Math.max(m.tick + 1, Math.min(m.mtimecmp, end, rec.inputs[i]?.tick ?? end)); continue; } const t = m.tick; step(m); if (last.store) { const o = (last.addr - RAM_BASE) >>> 0; for (let k = 0; k < last.size; k++) if (want.has(o + k)) lastAt.set(o + k, t); } }
  assert.equal(print(m), print(rec.m)); for (const p of places) assert.equal(rec.lastWrite(s, p, end), lastAt.get(p) ?? -1, `place ${p.toString(16)}`);
});
