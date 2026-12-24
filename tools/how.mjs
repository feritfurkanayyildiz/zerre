// Follows the store that lit a dot down to the voltages: node tools/how.mjs "script" seconds x y
import { Machine, SECOND_TICKS, RAM_BASE, SCREEN_W } from '../src/machine/state.js';
import { Recorder } from '../src/record/recorder.js';
import { Descent } from '../src/descent/descent.js';
import { disasm } from '../src/machine/asm.js';
import { realWires } from '../src/layout/real.js';
import { system } from './system.mjs';
import { script } from './shot.mjs';
import { powerOn } from '../src/avlu/system.js';
import { cpuNet, loadChip, library } from './chip.mjs';
export function descent(rec, scout = new Machine()) { const chip = loadChip(), T = library(); return new Descent({ rec, scout, net: cpuNet(), chip, T, wires: realWires(chip, T) }); }
if (process.argv[1]?.endsWith('how.mjs')) {
  const [text, secs, ...pts] = process.argv.slice(2), sys = system(), m = powerOn(new Machine(), sys), rec = new Recorder(m); for (const [at, e] of script(text)) { rec.run(at); rec.input(e); } rec.run(Math.round(secs * SECOND_TICKS)); let t = performance.now(); const d = descent(rec); console.log('ready in', (performance.now() - t).toFixed(0), 'ms');
  for (let i = 0; i < pts.length; i += 2) { const at = ((m.fb - RAM_BASE) >>> 0) + pts[i + 1] * SCREEN_W + +pts[i], tick = rec.lastWrite(d.s, at, rec.end), r = d.explain(tick, at); console.log(`\n== ${pts[i]},${pts[i + 1]} tick ${tick}: ${disasm(r.word, r.pc)}  ${r.oldByte.toString(16)} -> ${r.newByte.toString(16)}  ${r.ms.toFixed(0)} ms`); console.log(' cycles', r.cycles.map((c) => c.state + (c.second ? '2' : '')).join(' '), '| watched', r.reason, 'bit', r.bit, 'cycle', r.cycleInTick, 'changes', r.changes); for (const p of r.path) console.log(`   ${p.at.toFixed(0).padStart(6)} ps ${p.type.padEnd(8)} ${p.pin} -> ${p.value}  ${p.src?.path ?? ''} ${p.src?.name ?? ''} ${p.name ?? ''} ${r.volts[r.path.indexOf(p)]?.off?.toFixed(0) ?? ''}`); console.log(' picked', r.path[r.best]?.type, r.checks.map((c) => `${c.name}:${c.ok}`).join(' '), 'average difference', r.error.toFixed(0), 'ps'); }
}
