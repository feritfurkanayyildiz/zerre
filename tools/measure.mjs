// Measures what the documents claim.   node tools/measure.mjs <part> [seed]      parts: speed, use, history, moments, dots, compiler
// "use" plays a quarter of an hour with random hands; run it with the seeds 1 to 4 for an hour.
import { Machine, SECOND_TICKS, RAM_BASE, event, applyInput } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { Recorder } from '../src/record/recorder.js';
import { Why } from '../src/why/why.js';
import { powerOn, compileApp } from '../src/avlu/system.js';
import { system, read } from './system.mjs';
import { script } from './shot.mjs';
import { Rng } from '../src/base/rng.js';
import { FastSim } from '../src/tel/fast.js';
import { Board } from '../src/chip/board.js';
import { cpuNet } from './chip.mjs';
import { diffState } from '../test/randprog.mjs';
const [part = 'speed', seed = '1'] = process.argv.slice(2), g = new Rng(+seed), sys = system(), start = performance.now(), took = () => ((performance.now() - start) / 1000).toFixed(0) + ' s';
/** Somebody who presses, types, drags and opens things without a plan. Returns [tick, event] pairs. */
function hands(from, to, calm = 1) {
  const out = []; let t = from; const put = (k, p, d) => { out.push([Math.round(t), event(k, p)]); t += d * SECOND_TICKS; }, at = () => g.int(480) << 12 | g.int(270);
  while (t < to) { const k = g.int(12); t += calm * g.int(1000) / 1000 * SECOND_TICKS; if (k < 4) { const c = 1 + g.int(4); put(1, c, 0.1 + g.int(5) / 10); put(2, c, 0.02); } else if (k < 6) for (let i = 0; i < 8; i++) { const c = 32 + g.int(95); put(1, c, 0.03); put(2, c, 0.03); } else if (k < 8) { const p = at(); put(3, p, 0.02); put(4, p, 0.05); put(5, p, 0.02); } else if (k === 8) { put(4, at(), 0.02); for (let i = 0; i < 6; i++) put(3, at(), 0.02); put(5, at(), 0.02); } else if (k === 9) put(6, g.int(2) ? 1 : 0xffffff, 0.05); else { const p = 136 + g.int(8) * 29 << 12 | 256; put(3, p, 0.02); put(4, p, 0.05); put(5, p, 0.3); } } return out;
}
/** Runs in small steps and counts the ticks in which the processor had something to do. */
function busy(m, to) { let n = 0; while (m.tick < to) { const t = m.tick, idle = m.waiting; run(m, Math.min(to, t + 500)); if (!(idle && m.waiting)) n += m.tick - t; } return n; }
if (part === 'speed') {
  for (const [name, i] of [['Yılan', 0], ['Dehliz', 1]]) {
    const m = powerOn(new Machine(), sys); for (const [at, e] of script(`@1 click 274 34;@1.2 app ${i};@2 press up`)) { run(m, at); applyInput(m, e); } run(m, 2.5 * SECOND_TICKS); const c = new Machine(); c.ram.set(m.ram); c.disk.set(m.disk); c.loadRegs(m.saveRegs()); c.dop.fill(0); const n = busy(c, 5.5 * SECOND_TICKS), t = performance.now(); run(m, 5.5 * SECOND_TICKS); const s = (performance.now() - t) / 1000;
    console.log(`${name}: ${(n / 3 / 1e6).toFixed(2)} million instructions for one second of play, ${(n / 180 / 1e3).toFixed(0)} thousand for a sixtieth; ${(n / 1e6 / s).toFixed(0)} million a second on this computer`);
  }
  const a = new Machine(), net = cpuNet(), board = new Board(new FastSim(net), powerOn(a, sys)); board.load(); const t = performance.now(); let c = 0; while (performance.now() - t < 2000) for (let k = 0; k < 20000; k++, c++) board.cycle(); console.log(`the source of the processor: ${(c / (performance.now() - t) / 1e3).toFixed(2)} million clock cycles a second`);
}
if (part === 'use') { const m = powerOn(new Machine(), sys), end = 15 * 60 * SECOND_TICKS, ev = hands(SECOND_TICKS, end); let n = 0; for (const [at, e] of ev) { if (at > m.tick) run(m, at); if (m.asked) m.asked = 0; if (m.inq.length < 200) applyInput(m, e); n++; if (m.halted) break; } run(m, end); const bad = m.halted || /kernel fault/.test(m.out); console.log(`${(m.tick / SECOND_TICKS / 60).toFixed(1)} minutes, ${n} events, ${(m.out.match(/stopped/g) ?? []).length} programs stopped, ${bad ? 'THE SYSTEM FELL OVER' : 'the system still runs'}, ${took()}`); if (bad) process.exitCode = 1; }
if (part === 'history') {
  const m = powerOn(new Machine(), sys), rec = new Recorder(m), end = 10 * 60 * SECOND_TICKS; for (const [at, e] of hands(SECOND_TICKS, end)) { if (at > m.tick) rec.run(at); rec.input(e); } rec.run(end); const s = new Machine(), ms = []; for (let i = 0; i < 200; i++) { const at = g.int(1000000) / 1000000 * end, t = performance.now(); rec.goTo(s, Math.floor(at)); ms.push(performance.now() - t); } ms.sort((a, b) => a - b); console.log(`ten minutes take ${(rec.size() / 1e6).toFixed(0)} MB; going to any moment: ${ms[100].toFixed(0)} ms in the middle, ${ms[199].toFixed(0)} ms at worst; ${took()}`);
}
if (part === 'moments') {
  const m = powerOn(new Machine(), sys), rec = new Recorder(m), end = 40 * SECOND_TICKS; for (const [at, e] of hands(SECOND_TICKS, end, 0.3)) { if (at > m.tick) rec.run(at); rec.input(e); } rec.run(end); const a = new Machine(), b = new Machine(), board = new Board(new FastSim(cpuNet()), b), when = Array.from({ length: 1000 }, () => g.int(end - 2000)).sort((x, y) => x - y); let wrong = 0, awake = 0;
  for (let at of when) { rec.goTo(a, at); for (let k = 0; k < 4 && a.waiting; k++) { at += 250000 >> k; rec.goTo(a, at); } if (!a.waiting) awake++; b.ram.set(a.ram); b.disk.set(a.disk); b.loadRegs(a.saveRegs()); board.load(); run(a, a.tick + 100); for (let k = 0; k < 100; k++) board.tick(); board.save(); if (diffState(a, b)) wrong++; } console.log(`1000 moments put into the processor, ${awake} of them while it was busy; after 100 instructions ${wrong} differ from the machine; ${took()}`); if (wrong) process.exitCode = 1;
}
if (part === 'dots') {
  const from = 'yilan dehliz boya defter dosyalar ucbirim saat atolye'.split(' '), KEYS = ['@2 key up', '@2 press up;@2.4 press right', '@2 drag 200 100 250 130', '@2 type Merhaba', '@2 key down', '@2 type 3*4;key enter', '', '@2 type abc'], i = (+seed - 1) % 8, m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script(`@1 click 274 34;@1.2 app ${i}${KEYS[i] ? ';' + KEYS[i] : ''}`)) { rec.run(at); rec.input(e); } rec.run(3 * SECOND_TICKS); const why = new Why(rec, new Machine(), { kernel: sys.kernel, ...sys.apps }), ms = []; let ends = 0, input = 0, proved = 0, cards = 0, cut = 0;
  for (let k = 0; k < 125; k++) { const t = performance.now(), a = why.explain(g.int(480), g.int(270), rec.end); ms.push(performance.now() - t); cards = Math.max(cards, a.cards.length); if (a.cards[0]?.kind === 'input') { input++; if (a.proof?.changed) proved++; } if (a.cards.length > 1) ends++; if (a.short) cut++; } ms.sort((x, y) => x - y); console.log(`${from[i].padEnd(9)} 125 dots: ${ends} with a cause, ${input} lead to an input, ${proved} of these change without it; ${ms.filter((x) => x < 1000).length} answered within a second, middle ${ms[62].toFixed(0)} ms, worst ${ms[124].toFixed(0)} ms; at most ${cards} cards; ${cut} stopped early; ${took()}`);
}
if (part === 'compiler') {
  const one = (n) => `fn work${n}(a: i32, b: i32) -> i32 {\n  var s = a + ${n}\n  for i in 0..10 {\n    if s > b {\n      s = s - b * 3\n    } else {\n      s = s + i\n    }\n  }\n  return s\n}\n`; let text = 'use app\nvar total = 0\n'; for (let n = 0; n < 900; n++) text += one(n); text += `fn main() {\n  var t = 0\n${Array.from({ length: 900 }, (_, n) => `  t = work${n}(t, ${n + 1})`).join('\n')}\n  total = t\n}\n`;
  const lines = text.split('\n').length, src = (n) => (n === 'big' ? text : read(n)); compileApp('saat', read); const t = performance.now(); try { compileApp('big', src); } catch (e) { console.log(e.text ?? e.message); } console.log(`${lines} lines compiled in ${(performance.now() - t).toFixed(0)} ms`);
  const cost = (s, i) => { const m = powerOn(new Machine(), s); for (const [at, e] of script(`@1 click 274 34;@1.2 app ${i};@2 press up`)) { run(m, at); applyInput(m, e); } run(m, 2.5 * SECOND_TICKS); return m; }, plain = system({ passes: false }); // the same drawing, in instructions
  const frame = (s) => { const m = cost(s, 0), a = busy(m, 4.5 * SECOND_TICKS); return a; }; const x = frame(plain), y = frame(sys); console.log(`two seconds of Yılan: ${(x / 1e6).toFixed(2)} million instructions without the improvements, ${(y / 1e6).toFixed(2)} with them, ${(x / y).toFixed(2)} times fewer`);
}
