import test from 'node:test';
import assert from 'node:assert/strict';
import { CELLS, EMPTY } from '../src/cells/library.js';
import { drawCell, drawEmpty } from '../src/cells/draw.js';
import { checkCell, drc } from '../src/cells/check.js';
import { L } from '../src/cells/tech.js';
import { Rng } from '../src/base/rng.js';
const drawn = CELLS.map((c) => [c, drawCell(c)]);
test('every cell is drawn without breaking a rule and gives back its own circuit', () => { for (const [c, d] of drawn) assert.deepEqual(checkCell(c, d), [], c.name); for (const e of EMPTY) if (e.cols > 1) assert.deepEqual(drc(drawEmpty(e).shapes).bad, []); });
test('the checkers notice damage', () => {
  const g = new Rng(8); let caught = 0, tried = 0; const missed = [];
  for (const [c, d] of drawn) for (let k = 0; k < 24; k++) {
    const s = d.shapes.map((q) => ({ ...q })), how = k % 4, i = g.int(s.length), q = s[i]; let what = '';
    if (how === 0) { if (q.l !== L.cut && q.l !== L.v1) continue; s.splice(i, 1); what = 'cut removed'; } else if (how === 1) { if (q.l !== L.m1 || q.y0 < 0 || q.y1 > 5400) continue; q.x1 += 300; what = 'wire longer'; if (!s.some((r) => r.l === L.m1 && r.net !== q.net && r.x0 < q.x1 + 240 && r.x1 > q.x0 - 240 && r.y0 < q.y1 + 240 && r.y1 > q.y0 - 240)) continue; } else if (how === 2) { if (q.l !== L.poly || q.y1 - q.y0 < 1500) continue; q.x1 -= 40; what = 'gate narrower'; } else { if (q.l !== L.cut) continue; q.x0 += 50; q.x1 += 50; what = 'cut moved'; }
    tried++; if (checkCell(c, { ...d, shapes: s }).length) caught++; else missed.push(`${c.name} ${what} ${JSON.stringify(q)}`);
  } console.log(`      damage noticed ${caught} of ${tried}`); assert.ok(tried > 40); assert.ok(caught === tried, missed.slice(0, 6).join('\n'));
});
