// Checks the rules of the house: which folder may use which, no packages, no clocks or dice in the parts that must be repeatable.
//   node tools/check-layers.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';
const ROOT = fileURLToPath(new URL('../src', import.meta.url));
/** folder: the folders it may import from (its own is always allowed). "page" sees everything. Tel borrows the reader of words from Söz. */
export const MAY = {
  base: [], machine: ['base'], soz: ['base', 'machine'], avlu: ['base', 'machine', 'soz'], record: ['base', 'machine'], why: ['base', 'machine', 'soz', 'record'],
  tel: ['base', 'soz'], cells: ['base'], spice: ['base', 'cells'], synth: ['base', 'tel', 'cells'], layout: ['base', 'cells', 'synth'], chip: ['base', 'machine', 'tel', 'cells', 'synth', 'layout'],
  descent: ['base', 'machine', 'record', 'tel', 'cells', 'spice', 'synth', 'layout', 'chip'], fault: ['base', 'machine', 'tel', 'cells', 'synth', 'chip'], view: ['base', 'cells', 'layout'],
};
/** These measure time only to report it, or to stop when the page has no more time; they say so when they stop. */
const CLOCKS = new Set(['descent/descent.js', 'layout/route.js', 'why/why.js', 'fault/broken.js']);
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
/** extra: more files as [name, text], to try the rules themselves. */
export function checkLayers(extra = []) {
  const wrong = [], edges = new Map(); let files = 0, lines = 0;
  for (const [name, text] of [...walk(ROOT).filter((p) => p.endsWith('.js')).map((p) => [relative(ROOT, p).replaceAll('\\', '/'), readFileSync(p, 'utf8')]), ...extra]) {
    const p = join(ROOT, name), layer = name.split('/')[0], n = text.split('\n').length; files++; lines += n; if (n > 800) wrong.push(`${name}: ${n} lines, more than 800`);
    for (const [, from] of text.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm)) { if (!from.startsWith('.')) { wrong.push(`${name}: imports the package ${from}`); continue; } const to = relative(ROOT, resolve(dirname(p), from)).replaceAll('\\', '/').split('/')[0]; if (to === layer) continue; edges.set(layer, (edges.get(layer) ?? new Set()).add(to)); if (layer !== 'page' && !MAY[layer]?.includes(to)) wrong.push(`${name}: ${layer} must not use ${to}`); }
    if (layer !== 'page') { const code = text.replace(/\/\/.*$/gm, ''); if (/Math\.random|\bDate\b|crypto\./.test(code)) wrong.push(`${name}: uses a clock or dice`); if (/performance\.now/.test(code) && !CLOCKS.has(name)) wrong.push(`${name}: measures time`); }
    if (/\bfetch\(|XMLHttpRequest|WebSocket|https?:\/\/(?!www\.w3\.org)/.test(text.replace(/\/\/.*$/gm, ''))) wrong.push(`${name}: could talk to the network`);
  }
  return { wrong, files, lines, edges };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const r = checkLayers(); for (const [k, v] of r.edges) console.log(k.padEnd(8), '→', [...v].sort().join(', ')); console.log(`${r.files} files, ${r.lines} lines`); for (const w of r.wrong) console.log('WRONG', w); process.exit(r.wrong.length ? 1 : 0); }
