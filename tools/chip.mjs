// Builds the chip: cells -> netlist -> places -> wires, then checks the finished drawing. Result: src/chip/zerre.chip (another file with CHIP=...)
//   node tools/chip.mjs [seed] [tries]     build and check
//   node tools/chip.mjs check              only check what is stored
// Without numbers it makes exactly the stored chip again, byte for byte.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { buildNet } from '../src/chip/zerre.js';
import { CELLS, cellByName } from '../src/cells/library.js';
import { drawCell } from '../src/cells/draw.js';
import { drc, checkCell } from '../src/cells/check.js';
import { timeLibrary } from '../src/spice/timing.js';
import { synthesize, proveNetlist } from '../src/synth/synth.js';
import { Floor } from '../src/layout/place.js';
import { strengthen } from '../src/layout/drive.js';
import { analyse, guess } from '../src/layout/sta.js';
import { Router } from '../src/layout/route.js';
import { pack, unpack } from '../src/layout/pack.js';
import { chipShapes, sameAsNetlist } from '../src/layout/chip.js';
import { realWires } from '../src/layout/real.js';
import { HEIGHT } from '../src/cells/tech.js';
const root = new URL('../', import.meta.url), FILE = new URL(process.env.CHIP ?? 'src/chip/zerre.chip', root), CLOCK = 15000;
export const cpuNet = () => buildNet(readFileSync(new URL('src/chip/cpu.tel', root), 'utf8').replaceAll('\r\n', '\n'));
export const loadChip = () => unpack(inflateRawSync(readFileSync(FILE)));
export const library = () => { const p = new URL('src/spice/timing.json', root); if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8')); const t = timeLibrary(CELLS); writeFileSync(p, JSON.stringify(t, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v))); return t; };
const CHECKS = {
  rules({ part, of }) { const chip = loadChip(), H = chip.f.R * HEIGHT, a = part === 0 ? -1e9 : H * part / of, b = part === of - 1 ? 1e9 : H * (part + 1) / of, shapes = []; chipShapes(chip, a - 3000, b + 3000, (s) => shapes.push(s)); const r = drc(shapes, 20, (q) => { const y = (q.y0 + q.y1) / 2; return y >= a && y < b; }); return { bad: r.bad, checks: r.checks, shapes: shapes.length }; },
  circuit() { return sameAsNetlist(loadChip()); },
  proof() { return proveNetlist(cpuNet(), loadChip().nl); },
  time() { const chip = loadChip(), T = library(), { wire, lost } = realWires(chip, T), s = analyse(chip.nl, T, wire, CLOCK); return { needs: Math.round(s.worst.need), slack: Math.round(s.worst.slack), hold: Math.round(s.hold.hold), skew: s.skew.map(Math.round), lost, path: s.path.length }; },
};
const inWorker = (what, data = {}) => new Promise((ok, no) => { const t = performance.now(), w = new Worker(fileURLToPath(import.meta.url), { workerData: { what, ...data }, resourceLimits: { maxOldGenerationSizeMb: 6000 } }); w.once('message', (r) => { ok({ ...r, seconds: +((performance.now() - t) / 1000).toFixed(1) }); }); w.once('error', no); });
/** Runs all checks of the stored chip side by side. */
export async function checkChip(parts = 4) { const [circuit, proof, time, ...rules] = await Promise.all([inWorker('circuit'), inWorker('proof'), inWorker('time'), ...Array.from({ length: parts }, (_, part) => inWorker('rules', { part, of: parts }))]); return { circuit, proof, time, rules: { bad: rules.flatMap((r) => r.bad), checks: rules.reduce((s, r) => s + r.checks, 0), seconds: Math.max(...rules.map((r) => r.seconds)) } }; }
export function buildChip(seed, tries, log) {
  const net = cpuNet(), T = library(), drawn = Object.fromEntries(CELLS.map((c) => [c.name, drawCell(c)])), cols = Object.fromEntries(CELLS.map((c) => [c.name, drawn[c.name].cols])); for (const c of CELLS) if (checkCell(c, drawn[c.name]).length) throw new Error('bad drawing of ' + c.name);
  const nl = synthesize(net, cols, T, 6600), f = new Floor(nl, cols, 0.72); f.spread(26); const help = strengthen(nl, f, T); f.spread(16, true); f.seat(); const r = f.improve(tries, seed, 6), wrong = f.wrong(); if (wrong) throw new Error(wrong); log(`placed ${nl.cells.length} cells on ${f.W} x ${f.R}, average wire ${(r.after / r.nets).toFixed(1)}, clock tree ${help.tree}`); log('guess: ' + Math.round(analyse(nl, T, guess(nl, f), CLOCK).worst.need) + ' ps');
  const route = new Router(nl, f, drawn), done = route.run({ rounds: 60 }); log(JSON.stringify(done)); if (!done.clean) throw new Error('some wires still touch'); const routes = nl.nets.map(() => ({ wires: [], vias: [] })); for (const j of route.jobs) routes[j.n] = route.pieces(j); const length = routes.reduce((s, q) => s + q.wires.reduce((a, [, x0, y0, x1, y1]) => a + x1 - x0 + y1 - y0, 0), 0) * 0.6e-6;
  return { nl, f, routes, drawn, facts: { cells: nl.cells.length, transistors: nl.cells.reduce((s, c) => s + cellByName[c.type].t.length, 0), wires: route.jobs.length, metres: +length.toFixed(3), rounds: done.rounds } };
}
if (!isMainThread && workerData?.what) parentPort.postMessage(CHECKS[workerData.what](workerData));
else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = performance.now(), say = (s) => console.log(((performance.now() - t) / 1000).toFixed(1).padStart(6), s); if (process.argv[2] !== 'check') { const chip = buildChip(+(process.argv[2] ?? 1), +(process.argv[3] ?? 2.4e7), say); const raw = pack(chip), z = deflateRawSync(raw, { level: 9 }); writeFileSync(FILE, z); say(`stored ${raw.length} -> ${z.length} bytes`); }
  const c = await checkChip(); say('rules ' + JSON.stringify({ ...c.rules, bad: c.rules.bad.length }) + (c.rules.bad.length ? '\n' + c.rules.bad.slice(0, 12).map((b) => JSON.stringify(b)).join('\n') : '')); say('circuit ' + JSON.stringify(c.circuit).slice(0, 900)); say('proof ' + JSON.stringify(c.proof)); say('time ' + JSON.stringify(c.time));
}
