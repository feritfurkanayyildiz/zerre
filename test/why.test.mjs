import test from 'node:test';
import assert from 'node:assert/strict';
import { ask, dot, texts, CLOSE } from './why.common.mjs';
test('the head of the snake leads to the key that turned it, and taking the key away proves it', () => {
  const { rec, m, why } = ask('@0.6 key up;@1.1 key left;@1.5 key down;', 2.2), a = why.explain(...dot(m, 0x2a), rec.end);
  assert.match(texts(a), /Yılan aşağı dönecek/); assert.equal(rec.inputs[a.proof.input].word & 255, 2); assert.ok(a.proof.changed); assert.ok(a.path.length > 20); assert.equal(a.cards[0].kind, 'input');
});
test('a letter in the terminal leads to its key', () => { const { rec, m, why } = ask(CLOSE + '@1.2 app 5;@2 type 7', 2.6), a = why.explain(...dot(m, 0x6d, 71), rec.end); assert.match(texts(a), /"7" harfi çizildi/); assert.ok(a.proof.changed); assert.equal(rec.inputs[a.proof.input].word & 255, 55); });
test('a dragged window leads to the pointer', () => { const { rec, why } = ask(CLOSE + '@1.2 app 6;@2 drag 240 40 80 60', 3.2), a = why.explain(30, 57, rec.end); assert.match(texts(a), /Saat penceresi/); assert.ok(a.proof?.changed, JSON.stringify(a.proof)); });
test('the desktop picture leads to the start', () => { const { rec, why } = ask(CLOSE, 1.5), a = why.explain(20, 20, rec.end); assert.match(texts(a), /açılışta bir kez/); });
