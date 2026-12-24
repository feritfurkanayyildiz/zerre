import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { build } from '../tools/build.mjs';
import { checkLayers } from '../tools/check-layers.mjs';
test('the page is one small file, the same every time, and never talks to the network', () => {
  const a = build().html, b = build().html; assert.ok(a === b); assert.ok(Buffer.byteLength(a) < 5e6); assert.match(a, /Content-Security-Policy[^>]*default-src 'none'/);
  const outside = [...a.matchAll(/\b(?:src|href)\s*=\s*["']?(?!data:|#)([^"'\s>]+)/g)].map((m) => m[1]).filter((u) => /^(https?:)?\/\//.test(u)); assert.deepEqual(outside, []); assert.doesNotMatch(a, /\bfetch\(|XMLHttpRequest|new WebSocket|sendBeacon/);
  for (const m of a.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(m[1]);
});
test('every folder uses only the folders it may use', () => {
  assert.deepEqual(checkLayers().wrong, []); const bad = (name, text) => checkLayers([[name, text]]).wrong.length; assert.equal(bad('machine/x.js', "import { a } from '../page/main.js';"), 1); assert.equal(bad('base/x.js', "import fs from 'fs';"), 1); assert.equal(bad('record/x.js', 'export const a = () => Math.random();'), 1); assert.equal(bad('page/x.js', "export const a = () => fetch('/x');"), 1);
});
