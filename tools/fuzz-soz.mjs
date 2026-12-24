// Finds and shrinks failing random programs: node tools/fuzz-soz.mjs [from] [count]
import { runCompiled, runTree } from '../test/soz.test.mjs';
import { randomProgram } from '../test/sozgen.mjs';
import { Rng } from '../src/base/rng.js';
const from = Number(process.argv[2] || 1), count = Number(process.argv[3] || 500);
const verdict = (src) => {
  let want; try { want = runTree(src); } catch { return ''; } if (want.end === 'fuel') return '';
  for (const p of [false, {}]) { try { const g = runCompiled(src, p); if (g.end !== want.end || g.out !== want.out) return `${p ? 'improved' : 'plain'} ${g.end} / ${want.end}`; } catch (e) { return 'crash ' + e.message.slice(0, 80); } } return '';
};
for (let s = from; s < from + count; s++) {
  let src = randomProgram(new Rng(s)); let v = verdict(src); if (!v) { try { runTree(src); } catch (e) { if (!/zero|outside/.test(e.message)) { console.log(s, 'generator:', e.message); process.exit(1); } } continue; }
  let lines = src.split('\n'); const same = (x) => verdict(x).split(' ')[0] === v.split(' ')[0];
  for (let size = lines.length >> 1; size >= 1; size = size > 1 ? size >> 1 : 0) for (let i = 0; i + size <= lines.length;) { const t = [...lines.slice(0, i), ...lines.slice(i + size)]; if (same(t.join('\n'))) lines = t; else i++; }
  // drop balanced blocks
  for (let i = 0; i < lines.length; i++) if (lines[i].endsWith('{')) { let d = 0, j = i; do { d += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; j++; } while (d > 0 && j < lines.length); const inner = [...lines.slice(0, i), ...lines.slice(i + 1, j - 1), ...lines.slice(j)], none = [...lines.slice(0, i), ...lines.slice(j)]; if (same(none.join('\n'))) { lines = none; i--; } else if (same(inner.join('\n'))) { lines = inner; i--; } }
  // shrink expressions
  for (let ch = true; ch;) { ch = false; for (let i = 0; i < lines.length; i++) for (const m of [...lines[i].matchAll(/\(/g)]) { let d = 0, j = m.index; do { if (lines[i][j] === '(') d++; if (lines[i][j] === ')') d--; j++; } while (d && j < lines[i].length); for (const by of ['0', '1', 'true', '']) { const t = [...lines]; t[i] = lines[i].slice(0, m.index) + by + lines[i].slice(j); if (t[i].length < lines[i].length && same(t.join('\n'))) { lines = t; ch = true; break; } } if (ch) break; } }
  console.log(`seed ${s}: ${verdict(lines.join('\n'))}\n${lines.join('\n')}`); process.exit(1);
}
console.log('no difference in', count);
