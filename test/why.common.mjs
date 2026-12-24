import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine, SECOND_TICKS, RAM_BASE } from '../src/machine/state.js';
import { Recorder } from '../src/record/recorder.js';
import { Why } from '../src/why/why.js';
import { system } from '../tools/system.mjs';
import { script } from '../tools/shot.mjs';
import { powerOn } from '../src/avlu/system.js';
import { Rng } from '../src/base/rng.js';
export const sys = system(), CLOSE = '@1 click 274 34;';
export const ask = (text, secs) => { const m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script(text)) { rec.run(at); rec.input(e); } rec.run(Math.round(secs * SECOND_TICKS)); return { rec, m, why: new Why(rec, new Machine(), { kernel: sys.kernel, ...sys.apps }) }; };
export const dot = (m, c, x0 = 90, x1 = 390) => { const fb = (m.fb - RAM_BASE) >>> 0; for (let q = 480 * 50; q < 480 * 236; q++) if (m.ram[fb + q] === c && q % 480 >= x0 && q % 480 < x1) return [q % 480, q / 480 | 0]; assert.fail('no dot of colour ' + c); };
export const texts = (a) => a.cards.map((c) => c.text?.tr ?? c.kind).join(' | ');
export const randomDots = (part) => test(`random dots in every program get an answer, part ${part}`, () => {
  const g = new Rng(11 + part), rows = []; for (const [i, keys] of [[0, '@2 key up'], [1, '@2 press up;@2.4 press right'], [2, '@2 drag 200 100 250 130'], [3, '@2 type Merhaba'], [4, '@2 key down'], [5, '@2 type 3*4;key enter'], [6, ''], [7, '@2 type abc']].slice(part * 2, part * 2 + 2)) {
    const { rec, why, m } = ask(`${CLOSE}@1.2 app ${i};${keys}`, 3), n = process.env.DEEP ? 60 : 8, w = m.i32.subarray(sys.kernel.symbols.get('windows') >> 2); let noted = 0, proved = 0, ms = 0, worst = 0;
    for (let k = 0; k < n; k++) { const a = why.explain(w[2] + g.int(w[4]), w[3] - 14 + g.int(w[5] + 14), rec.end); assert.ok(a.cards.at(-1).kind === 'pixel'); if (a.cards.some((c) => c.kind === 'note')) noted++; if (a.proof?.changed) proved++; ms += a.ms; worst = Math.max(worst, a.ms); for (const c of a.cards) if (c.text) assert.doesNotMatch(c.text.tr + c.text.en, /undefined|NaN|\{/); }
    rows.push(`      program ${i}: note ${noted}/${n}, input proved ${proved}/${n}, ${(ms / n).toFixed(0)} ms on average, ${worst.toFixed(0)} at worst`); assert.ok(noted >= n * 0.9, rows.at(-1)); }
  console.log(rows.join('\n'));
});
