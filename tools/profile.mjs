// Which functions use the processor: node tools/profile.mjs "script" from to [program]
import { Machine, applyInput, SECOND_TICKS } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { step } from '../src/machine/ref.js';
import { system } from './system.mjs';
import { script } from './shot.mjs';
import { powerOn, SLOT_BASE, SLOT_SIZE, APP_AT } from '../src/avlu/system.js';
const [text, from, to] = process.argv.slice(2), sys = system(), m = powerOn(new Machine(), sys), names = [];
for (const [at, e] of script(text)) { run(m, at); applyInput(m, e); } run(m, Math.round(from * SECOND_TICKS)); const end = Math.round(to * SECOND_TICKS), count = new Map(); let idle = 0, all = m.tick;
if (process.argv[5] === 'full') { m.i32.set([0, 0, 480, 270], sys.kernel.symbols.get('dirty') >> 2); m.i32[sys.kernel.symbols.get('dirty_n') >> 2] = 1; }
const who = (pc) => { const off = (pc - 0x80000000) >>> 0; let im = sys.kernel, at = off, n = 'kernel'; if (off >= SLOT_BASE - 0x80000000) { const s = (off - (SLOT_BASE - 0x80000000)) / SLOT_SIZE | 0, p = (sys.kernel.symbols.get('procs') >> 2) + 0; void p; at = off - (SLOT_BASE - 0x80000000) - s * SLOT_SIZE - APP_AT; n = names[s] ??= slotName(s); im = sys.apps[n]; } const f = im?.fns.find((q) => at >= q.at && at < q.end); return n + '.' + (f?.name ?? '?'); };
const slotName = (s) => { for (const [n, a] of Object.entries(sys.apps)) { const b = SLOT_BASE - 0x80000000 + s * SLOT_SIZE + APP_AT; let same = true; for (let i = 0; i < 4096 && same; i += 4) same = a.bytes[i] === m.ram[b + i]; if (same) return n; } return 'slot' + s; };
const cache = new Map(); while (m.tick < end) { const pc = m.pc, t = m.tick; if (m.waiting) { step(m); idle += m.tick - t; continue; } step(m); let w = cache.get(pc); if (!w) cache.set(pc, (w = who(pc))); count.set(w, (count.get(w) || 0) + m.tick - t); }
all = m.tick - all; console.log(`idle ${(100 * idle / all).toFixed(1)}%`); for (const [n, c] of [...count].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(n.padEnd(28), String(c).padStart(9), (100 * c / all).toFixed(1) + '%');
