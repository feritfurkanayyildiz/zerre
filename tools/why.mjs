// Asks "why?" about a dot: node tools/why.mjs "script" seconds x y
import { Machine, SECOND_TICKS, RAM_BASE } from '../src/machine/state.js';
import { Recorder } from '../src/record/recorder.js';
import { Why } from '../src/why/why.js';
import { system } from './system.mjs';
import { script } from './shot.mjs';
import { powerOn } from '../src/avlu/system.js';
const [text, secs, ...pts] = process.argv.slice(2), sys = system(), m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script(text)) { rec.run(at); rec.input(e); } rec.run(Math.round(secs * SECOND_TICKS));
const why = new Why(rec, new Machine(), { kernel: sys.kernel, ...sys.apps });
// "#2a" means: the first dot of that colour inside the front window
for (let i = 0; i < pts.length; i++) if (pts[i][0] === '#') { const c = parseInt(pts[i].slice(1), 16), fb = (m.fb - RAM_BASE) >>> 0; let at = 0; for (let q = 480 * 58; q < 480 * 230; q++) if (m.ram[fb + q] === c && q % 480 > 90 && q % 480 < 390) { at = q; break; } pts.splice(i, 1, String(at % 480 + 1), String((at / 480 | 0) + 1)); i++; }
if (process.env.LIMIT) why.limit = +process.env.LIMIT;
for (let i = 0; i < pts.length; i += 2) {
  const a = why.explain(+pts[i], +pts[i + 1], rec.end); console.log(`\n== ${pts[i]},${pts[i + 1]} colour ${a.colour.toString(16)} in ${a.ms.toFixed(0)} ms ${JSON.stringify(a.spent)} proof ${JSON.stringify(a.proof)} inputs ${a.inputs}`);
  for (const c of a.cards) console.log(`  ${((c.tick - rec.end) / SECOND_TICKS).toFixed(3)} s  ${c.kind}  ${c.text?.tr ?? (c.word !== undefined ? (c.word >>> 24) + ':' + (c.word & 0xffffff) : '')}  ${c.place ? c.program + '/' + c.place.file + ':' + c.place.line : ''}`);
  if (process.env.PATHS) for (const p of a.path) console.log(`     ${((p.tick - rec.end) / SECOND_TICKS).toFixed(4)} ${p.via.padEnd(7)} ${p.program}.${p.fn} ${p.file}:${p.line}  ${p.text}`);
}
