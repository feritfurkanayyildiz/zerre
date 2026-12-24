// Cuts many wires, one at a time, plays the same second of the game on each damaged chip and looks at what happens.
//   node tools/faults.mjs [how many] [seed]      writes build/faults.json
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
import { Machine, SECOND_TICKS, RAM_BASE, applyInput } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { BrokenMachine, copyMachine } from '../src/fault/broken.js';
import { cellByName } from '../src/cells/library.js';
import { cpuNet, loadChip } from './chip.mjs';
import { system } from './system.mjs';
import { powerOn } from '../src/avlu/system.js';
import { script } from './shot.mjs';
import { Rng } from '../src/base/rng.js';
export const picture = (m) => { const at = (m.fb - RAM_BASE) >>> 0; return m.ram.slice(at, at + 129600); };
const FROM = 1.0, PLAY = [['@1.1 key right;@1.4 key down;@1.7 key left', 1.0]];
export function start() { const m = powerOn(new Machine(), system()); run(m, FROM * SECOND_TICKS); return m; }
/** Plays the scene on a machine (or damaged chip); returns pictures at a few moments. */
export function play(base, chip, ms = +(process.env.MS ?? 1500)) { const m = chip ? chip.m : copyMachine(base, new Machine()), go = chip ? (t) => chip.run(t, ms) : (t) => (run(m, t), true), shots = []; const [text, secs] = PLAY[0]; for (const [at, e] of [...script(text), ...[0.25, 0.5, 0.75, 1].map((k) => [(FROM + secs * k) * SECOND_TICKS, null])].sort((a, b) => a[0] - b[0])) { const ok = go(at); if (e !== null) applyInput(m, e); else shots.push(picture(m)); if (!ok) break; } while (shots.length < 4) shots.push(picture(m)); return { shots, m }; }
export function judge(good, bad, chip) { const diff = good.shots.map((s, k) => { let n = 0; for (let i = 0; i < s.length; i++) if (s[i] !== bad.shots[k][i]) n++; return n; }); const log = bad.m.out; return { diff, halted: bad.m.halted, stuck: chip.stuck, slow: bad.m.tick < (FROM + 1) * SECOND_TICKS, out: log.slice(-160), stopped: /stopped/.test(log) }; }
if (!isMainThread && workerData?.faults) { const net = cpuNet(), { nl } = loadChip(), base = start(), good = play(base, null); for (const f of workerData.faults) { const m = copyMachine(base, new Machine()); m.out = ''; const t = performance.now(); let r; try { const chip = new BrokenMachine(net, nl, [f], m), bad = play(base, chip); r = { ...judge(good, bad, chip), cells: chip.sim.size }; } catch (e) { r = { error: e.message }; } parentPort.postMessage({ f, ...r, ms: Math.round(performance.now() - t) }); } }
else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const N = +(process.argv[2] ?? 120), g = new Rng(+(process.argv[3] ?? 1)), { nl } = loadChip(), net = cpuNet(), faults = []; while (faults.length < N) { const i = g.int(nl.cells.length), c = nl.cells[i]; if (/^R/.test(c.type) || c.name === 'clock' || (process.env.ONLY && !new RegExp(process.env.ONLY).test(net.srcs[c.src].path + ' ' + net.srcs[c.src].name))) continue; faults.push({ net: c.pins[cellByName[c.type].out], value: g.int(2) }); }
  const W = 5, out = []; await Promise.all(Array.from({ length: W }, (_, w) => new Promise((ok, no) => { const x = new Worker(fileURLToPath(import.meta.url), { workerData: { faults: faults.filter((_, i) => i % W === w) } }); x.on('message', (r) => out.push(r)); x.on('error', no); x.on('exit', ok); })));
  const kind = (r) => (r.error ? 'error' : r.stuck ? 'stuck' : r.halted ? 'halted' : r.stopped ? 'program stopped' : r.diff.every((d) => d === 0) ? 'nothing to see' : r.slow ? 'slow' : 'different'); const by = {}; for (const r of out) (by[kind(r)] ??= []).push(r); for (const k in by) console.log(k, by[k].length); for (const r of [...(by.different ?? []).sort((a, b) => b.diff[3] - a.diff[3]).slice(0, 40), ...(by['program stopped'] ?? []).slice(0, 10), ...(by.error ?? []).slice(0, 5)]) { const c = nl.cells[nl.nets[r.f.net].from], s = net.srcs[c.src]; console.log(kind(r), JSON.stringify(r.f), c.type, s.path, s.name, nl.nets[r.f.net].name ?? '', JSON.stringify(r.diff), r.cells, r.ms + ' ms', JSON.stringify(r.out?.slice(-90) ?? r.error)); } mkdirSync(new URL('../build/', import.meta.url), { recursive: true }); writeFileSync(new URL(`../build/faults${process.env.TAG ?? ''}.json`, import.meta.url), JSON.stringify(out));
}
