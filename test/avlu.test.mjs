import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine, RAM_BASE, SECOND_TICKS, FRAME_TICKS, DEV, applyInput, event } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { system, read } from '../tools/system.mjs';
import { script } from '../tools/shot.mjs';
import { powerOn, compileApp, PROGRAMS } from '../src/avlu/system.js';
import { readFile, writeFile, listFiles, encode, decode } from '../src/avlu/fs.js';
import { answer, deliver } from '../src/avlu/workshop.js';
import { compile } from '../src/soz/compile.js';
import { Rng } from '../src/base/rng.js';
const sys = system(), CLOSE = '@1 click 274 34;';
const play = (m, text, until) => { for (const [at, e] of script(text)) { run(m, at); applyInput(m, e); } if (until) run(m, Math.round(until * SECOND_TICKS)); return m; };
const boot = (s = sys) => powerOn(new Machine(), s);
/** Kernel variables by name. */
const kv = (m, name) => { const s = sys.kernel.symbols.get(name); assert.ok(s !== undefined, name); return (s >>> 2); };

test('all eight programs open, draw and close without breaking a rule', () => {
  PROGRAMS.forEach((name, i) => {
    const m = boot(); play(m, `${CLOSE}@1.3 app ${i}`, 2.2); assert.equal(m.out, 'Avlu\n', name); const w = m.i32[kv(m, 'shown')]; assert.equal(w, 1, `${name} has a window`);
  });
});
test('typing in Defter and saving puts the text on the disk', () => {
  const m = boot(); play(m, `${CLOSE}@1.2 app 3;@2 type Iğdır'da üç çöp şiş;@3.5 click 110 58`, 4.2); assert.ok(decode(readFile(m.disk, 'oku.txt')).startsWith("Iğdır'da üç çöp şişAvlu"), decode(readFile(m.disk, 'oku.txt')).slice(0, 40));
});
test('the terminal calculates, writes, reads and deletes', () => {
  const m = boot(); play(m, `${CLOSE}@1.2 app 5;@2 type yaz not.txt selam;key enter;type 2*(3+4)-20/3;key enter;type yaz b.txt x;key enter;type sil b.txt;key enter`, 6);
  assert.equal(decode(readFile(m.disk, 'not.txt')), 'selam'); assert.equal(readFile(m.disk, 'b.txt'), null); assert.equal(m.out, 'Avlu\n');
});
test('Atölye: a program written inside is compiled and runs; a mistake is reported', () => {
  const go = (extra) => { const m = boot(); play(m, `${CLOSE}@1.2 app 7;${extra}@2.5 click 74 38`, 3); assert.equal(m.asked, 1); const a = answer(m.disk, read); deliver(m, a); applyInput(m, event(7, a.ok ? 1 : 2)); run(m, 4 * SECOND_TICKS); return [m, a]; };
  const [m, a] = go(''); assert.ok(a.ok, a.said); assert.equal(m.i32[kv(m, 'shown')], 2);
  const [n, b] = go('@2 type hata ;'); assert.ok(!b.ok); assert.match(b.said, /^deneme:1:/); assert.equal(n.i32[kv(n, 'shown')], 1);
});
test('power can fail after any disk write: every file is the old one or the new one', () => {
  const m = boot(), states = []; play(m, `${CLOSE}@1.2 app 3;@2 type Yeni başlangıç`, 3); const before = m.disk.slice(), store = m.devStore; let on = true;
  m.devStore = function (a, v) { store.call(this, a, v); if (on && (a >>> 0) === DEV.disk + 4 && v === 2) states.push(this.disk.slice()); };
  play(m, '@3.1 click 110 58', 4); on = false; const old = decode(readFile(before, 'oku.txt')), now = decode(readFile(m.disk, 'oku.txt')); assert.notEqual(old, now); assert.ok(states.length >= 2);
  let switched = 0; for (const d of states) { const t = decode(readFile(d, 'oku.txt')); assert.ok(t === old || t === now); if (t === now) switched++; for (const f of listFiles(before)) if (f.name !== 'oku.txt') assert.deepEqual(readFile(d, f.name), readFile(before, f.name)); }
  assert.equal(switched, 1, 'exactly one write makes the switch'); const again = powerOn(new Machine(), { ...sys, disk: states[0] }); play(again, `${CLOSE}@1.2 app 3`, 2.2); assert.equal(again.out, 'Avlu\n');
});
const BAD = {
  'writes into the kernel': '*(0x80000000 as *i32) = 1', 'reads a neighbour': 'let v = *(0x80400000 as *i32)\n print("x"[0..v & 1])', 'touches a device': '*(0x10000000 as *i32) = 65', 'runs off its stack': 'deep(1)', 'uses a bad index': 'var a: [4]i32\n a[ticks() | 4] = 1',
  'divides by zero': 'let z = ticks() * 0\n sys(7, 5 / z, 0, 0)', 'follows null': 'let p = null as *i32\n *p = 4',
};
test('programs that break a rule are closed and everything else goes on', () => {
  for (const [what, code] of Object.entries(BAD)) {
    const src = `use app\nvar pixels: [4096]u8\nfn deep(n: i32) -> i32 {\n var big: [64]i32\n big[n & 63] = n\n return deep(n + 1) + big[n & 31]\n}\nfn main() {\n if ticks() == 0 { deep(1) }\n open_window("x", 64, 64, pixels)\n ${code}\n print("alive")\n}`;
    const app = compileApp('kotu', (n) => (n === 'kotu' ? src : read(n))), disk = sys.disk.slice(); writeFile(disk, 'kotu', app.file); const m = powerOn(new Machine(), { ...sys, disk });
    play(m, `${CLOSE}@1.2 app 5;@2 type kotu;key enter;@3 type yaz iyi.txt evet;key enter`, 4); assert.match(m.out, /^Avlu\nstopped kotu cause \d+ at -?\d+ value -?\d+\n$/, what + ': ' + m.out); assert.equal(m.i32[kv(m, 'shown')], 1, what); assert.equal(decode(readFile(m.disk, 'iyi.txt')), 'evet', what);
  }
});
test('random requests never hurt the kernel', () => {
  const src = `use app\nvar pixels: [4096]u8\nvar r: [8]i32\nfn main() {\n seed(ticks() as u32)\n let base = &pixels[0] as i32 & -0x80000\n for i in 0..60000 {\n for k in 0..8 {\n match rand(5) {\n 0 => r[k] = rand(20) - 3\n 1 => r[k] = base + rand(0x80100) - 0x80\n 2 => r[k] = &pixels[rand(4000)] as i32\n 3 => r[k] = rand(300)\n else => r[k] = rand(0x7fffffff) * 2 + 1\n }\n }\n var n = 1 + rand(17)\n if n == 2 || n == 16 || n == 13 { n = 3 }\n if rand(3) == 0 { sys(n, &r[rand(4)] as i32, r[4], r[5]) } else { sys(n, r[3], r[4], r[5]) }\n }\n print("done")\n}`;
  for (const at of [1.31, 1.37, 1.43]) {
    const app = compileApp('sacma', (n) => (n === 'sacma' ? src : read(n))), disk = sys.disk.slice(); writeFile(disk, 'sacma', app.file); const m = powerOn(new Machine(), { ...sys, disk }); play(m, `${CLOSE}@${at} app 5;@2 type sacma;key enter`);
    run(m, (process.env.DEEP ? 60 : 4) * SECOND_TICKS); assert.doesNotMatch(m.out, /kernel fault/); assert.equal(m.halted, 0);
  }
});
test('drawing only what changed gives the same picture as drawing everything', () => {
  const m = boot(), g = new Rng(5); let s = 1.1, text = CLOSE + '@1.2 app 3;@1.6 app 5;@2 app 4;'; for (let i = 0; i < 40; i++) { s = 2.4 + i * 0.8; const x = g.int(470) + 5, y = g.int(262) + 3; text += g.chance(0.5) ? `@${s} drag ${x} ${y} ${g.int(470) + 5} ${g.int(262) + 3};` : g.chance(0.4) ? `@${s} app ${[3, 4, 5, 7, 2][g.int(5)]};` : `@${s} click ${x} ${y};`; }
  const evs = script(text), at = kv(m, 'dirty'), n = kv(m, 'dirty_n'), fb = () => m.ram.slice(m.fb - RAM_BASE >>> 0, (m.fb - RAM_BASE >>> 0) + 129600); let checked = 0;
  for (let i = 0; i < evs.length; i++) {
    run(m, evs[i][0]); applyInput(m, evs[i][1]); const c = m.tick + FRAME_TICKS * 18; if (i + 1 < evs.length && evs[i + 1][0] < c) continue; run(m, c); const a = fb(); m.i32.set([0, 0, 480, 270], at); m.i32[n] = 1; run(m, c + FRAME_TICKS * 4); const b = fb(); let bad = 0; for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) bad++; assert.equal(bad, 0, `after event ${i}`); checked++;
  } assert.ok(checked > 3, String(checked)); assert.equal(m.out, 'Avlu\n');
});
test('Yılan and Dehliz fit into the frame budget', () => {
  for (const [i, keys] of [[0, ''], [1, '@1.5 press up;press right']]) {
    const m = boot(); play(m, `${CLOSE}@1.2 app ${i};${keys}`, 2); let busy = 0, all = 0; for (; all < 3000; all++) { run(m, m.tick + 1000); if (!m.waiting) busy++; } const frames = m.i32[kv(m, 'frames')]; console.log(`${PROGRAMS[i]}: ${(100 * busy / all).toFixed(0)}% of the processor, frame ${frames}`); assert.ok(busy / all < 0.98, PROGRAMS[i]);
  }
});
