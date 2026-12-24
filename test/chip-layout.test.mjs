// The stored chip (tools/chip.mjs builds it) is checked again from its drawing: rules, circuit, proof, speed. And the checks must notice damage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { checkChip, loadChip } from '../tools/chip.mjs';
import { chipShapes } from '../src/layout/chip.js';
import { drc } from '../src/cells/check.js';
import { Rng } from '../src/base/rng.js';
import { L } from '../src/cells/tech.js';
const there = existsSync(new URL('../src/chip/zerre.chip', import.meta.url));
test('the finished chip', { skip: !there && 'run "node tools/chip.mjs" first' }, async () => {
  const c = await checkChip(3); assert.deepEqual(c.rules.bad, []); assert.deepEqual(c.circuit.problems, []); assert.ok(c.proof.equal); assert.equal(c.time.lost, 0); assert.ok(c.time.slack > 0, 'too slow'); assert.ok(c.time.hold > 0, 'too fast');
  console.log(`      ${c.circuit.shapes} rectangles, ${c.rules.checks} rule checks, ${c.circuit.transistors} transistors read back, ${(1e6 / c.time.needs).toFixed(0)} MHz`);
});
test('a via that is moved or a wire that comes too close breaks a rule', { skip: !there }, () => {
  const chip = loadChip(), g = new Rng(4), shapes = [], y0 = 200000, y1 = 230000; chipShapes(chip, y0, y1, (s) => shapes.push(s)); const inside = (r) => r.x0 > 0 && r.x1 < 570000 && r.y0 > y0 + 3000 && r.y1 < y1 - 3000, vias = shapes.filter((s) => inside(s) && [L.v2, L.v3].includes(s.l)), gap = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
  const near = (r, d = 4000) => shapes.filter((s) => gap(s, r) < d), metal = shapes.filter((s) => inside(s) && [L.m2, L.m3, L.m4].includes(s.l) && Math.max(s.x1 - s.x0, s.y1 - s.y0) > 2000 && near(s, 420).some((q) => q.l === s.l && gap(q, s) === 320)); const missed = [];
  for (let k = 0; k < 60; k++) { const s = g.pick(k & 1 ? vias : metal), old = { ...s }; if (k & 1) { s.x0 += 150; s.x1 += 150; } else { s.x0 -= 100; s.y0 -= 100; s.x1 += 100; s.y1 += 100; } const mid = (r) => gap(r, old) < 1500; if (!drc(near(old), 5, mid).bad.length) missed.push(JSON.stringify(old)); Object.assign(s, old); } console.log(`      noticed ${60 - missed.length} of 60`); assert.ok(missed.length <= 2, missed.join("\n")); // a neighbour can belong to the same wire, then coming closer is harmless
});
