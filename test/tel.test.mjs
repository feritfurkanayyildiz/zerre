import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTel, elaborate } from '../src/tel/tel.js';
import { FastSim } from '../src/tel/fast.js';
import { SlowSim } from '../src/tel/slow.js';
import { Aig, value } from '../src/synth/aig.js';
import { toBits } from '../src/synth/bits.js';
import { Rng } from '../src/base/rng.js';
const cut = (v, w) => v % 2 ** w, both = (a, b, f) => Number(BigInt.asUintN(32, f(BigInt(a), BigInt(b))));
/** A random circuit as text, together with functions that say what it should do. The functions know nothing of Tel. */
function circuit(g) {
  const names = [], W = () => g.pick([1, 1, 2, 3, 5, 8, 13, 16, 31, 32]), inputs = Array.from({ length: 3 }, (_, i) => ({ name: 'i' + i, w: W() })), regs = Array.from({ length: 1 + g.int(3) }, (_, i) => { const w = W(); return { name: 'r' + i, w, init: cut(g.u32() >>> 0, w) }; }); names.push(...inputs, ...regs);
  const leaf = (w) => { const fit = names.filter((n) => n.w >= w); if (!fit.length || g.int(6) === 0) { const v = cut(g.u32() >>> 0, w); return [`width(${v}, ${w})`, () => v]; } const n = g.pick(fit); if (n.w === w) return [n.name, (e) => e[n.name]]; const lo = g.int(n.w - w + 1); return [w === 1 ? `${n.name}[${lo}]` : `${n.name}[${lo + w - 1}:${lo}]`, (e) => cut(Math.floor(e[n.name] / 2 ** lo), w)]; };
  const make = (w, d) => {
    if (d <= 0) return leaf(w); const k = g.int(w === 1 ? 11 : 9), sub = (q) => make(q, d - 1);
    if (k === 0) { const [a, f] = sub(w); return [`~(${a})`, (e) => 2 ** w - 1 - f(e)]; }
    if (k < 4) { const [a, f] = sub(w), [b, h] = sub(w), op = '&|^'[k - 1]; return [`((${a}) ${op} (${b}))`, (e) => both(f(e), h(e), k === 1 ? (x, y) => x & y : k === 2 ? (x, y) => x | y : (x, y) => x ^ y)]; }
    if (k === 4) { const [a, f] = sub(w), [b, h] = sub(w), [c, q] = sub(1); return [`add(${a}, ${b}, ${c})`, (e) => cut(f(e) + h(e) + q(e), w)]; }
    if (k === 5) { const [a, f] = sub(w), [b, h] = sub(w), [c, q] = sub(1); return [`(if ${c} { ${a} } else { ${b} })`, (e) => (q(e) ? f(e) : h(e))]; }
    if (k === 6 && w > 1) { const p = 1 + g.int(w - 1), [a, f] = sub(w - p), [b, h] = sub(p); return [`{ ${a}, ${b} }`, (e) => f(e) * 2 ** p + h(e)]; }
    if (k === 7) { const [a, f] = sub(1); return [`rep(${a}, ${w})`, (e) => (f(e) ? 2 ** w - 1 : 0)]; }
    if (k === 8) { const q = names.filter((n) => n.w > 1 && n.w < 9); if (!q.length) return leaf(w); const n = g.pick(q), x = g.int(2 ** n.w), y = (x + 1) % 2 ** n.w, [a, f] = sub(w), [b, h] = sub(w); return [`(match ${n.name} { ${x}, ${y} => { ${a} } else => { ${b} } })`, (e) => (e[n.name] === x || e[n.name] === y ? f(e) : h(e))]; }
    if (k === 9) { const q = W(), [a, f] = sub(q), [b, h] = sub(q); return g.int(2) ? [`((${a}) == (${b}))`, (e) => +(f(e) === h(e))] : [`any(${a})`, (e) => +(f(e) > 0)]; }
    if (k === 10) { const q = W(), [a, f] = sub(q), [b, h] = sub(q), [c, r] = sub(1); return [`carry(${a}, ${b}, ${c})`, (e) => +(f(e) + h(e) + r(e) >= 2 ** q)]; } return leaf(w);
  };
  const lines = ['module Top {'], steps = [], next = [], outs = []; for (const i of inputs) lines.push(`  in ${i.name}: ${i.w}`); const ow = [W(), W()]; ow.forEach((w, i) => lines.push(`  out o${i}: ${w}`)); for (const r of regs) lines.push(`  reg ${r.name}: ${r.w} = ${r.init}`);
  for (let k = 0; k < 3 + g.int(5); k++) { const w = W(), [t, f] = make(w, 3), name = 'n' + k; lines.push(`  let ${name} = ${t}`); steps.push([name, f]); names.push({ name, w }); }
  ow.forEach((w, i) => { const [t, f] = make(w, 2); lines.push(`  o${i} = ${t}`); outs.push(['o' + i, f]); });
  for (const r of regs) { const [c, q] = make(1, 1), [a, f] = make(r.w, 2), [b, h] = make(r.w, 2), way = g.int(3); lines.push(way === 0 ? `  ${r.name} = ${a}` : way === 1 ? `  when ${c} { ${r.name} = ${a} }` : `  when ${c} { ${r.name} = ${a} } else { ${r.name} = ${b} }`); next.push([r, way === 0 ? f : way === 1 ? (e) => (q(e) ? f(e) : e[r.name]) : (e) => (q(e) ? f(e) : h(e))]); } lines.push('}');
  return { text: lines.join('\n'), inputs, regs, steps, next, outs };
}
const N = process.env.DEEP ? 4000 : 400, SHARD = +(process.env.SHARD ?? 0);
test(`${N} random circuits: both simulators, the single bits and plain arithmetic agree`, () => {
  let size = 0; for (let s = 0; s < N; s++) {
    const g = new Rng(s + 1 + SHARD * 1e6), c = circuit(g), where = (k, n) => `seed ${s} cycle ${k} ${n}\n${c.text}`; let net; try { net = elaborate(parseTel(c.text), 'Top'); } catch (e) { e.message += '\n' + where(0, ''); throw e; } const fast = new FastSim(net), slow = new SlowSim(net), aig = new Aig(), bits = toBits(net, aig, g.int(2) ? 'chain' : 'tree'), e = Object.fromEntries(c.regs.map((r) => [r.name, r.init])), full = Object.fromEntries(net.regs.map((r) => [r.name.split('.').at(-1), r.name])); size += net.list.length;
    for (let k = 0; k < 12; k++) {
      const rst = +(g.int(10) === 0); for (const i of net.inputs) { const w = c.inputs.find((q) => q.name === i.name)?.w, v = i.name === 'rst' ? rst : g.int(4) ? cut(g.u32() >>> 0, w) : g.int(2) * (2 ** w - 1); e[i.name] = v; fast.set('in ' + i.name, v | 0); slow.in[i.name] = v; }
      const v = aig.evaluate((name) => { const m = /^(?:in )?(.*)\[(\d+)\]$/.exec(name), short = m[1].split('.').at(-1); return -(Math.floor(e[short] / 2 ** m[2]) % 2) | 0; }), word = (name) => bits.filter((b) => b.name.startsWith(name + '[')).reduce((a, b) => a + (value(v, b.lit) & 1) * 2 ** +/\[(\d+)\]$/.exec(b.name)[1], 0);
      for (const [n, f] of c.steps) e[n] = f(e); const want = c.outs.map(([n, f]) => [n, f(e)]), after = c.next.map(([r, f]) => [r.name, rst ? r.init : f(e)]); fast.cycle(); slow.cycle();
      for (const [n, x] of want) { assert.equal(slow.out[n], x, where(k, n)); assert.equal(fast.get('out ' + n) >>> 0, x, where(k, n)); assert.equal(word('out ' + n), x, where(k, n)); }
      for (const [n, x] of after) { if (!(n in full)) continue; assert.equal(slow.reg[full[n]], x, where(k, n)); assert.equal(fast.get(full[n]) >>> 0, x, where(k, n)); assert.equal(word('next ' + full[n]), x, where(k, n)); e[n] = x; }
    }
  } console.log(`      ${(size / N).toFixed(0)} signals on average`);
});
