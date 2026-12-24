// The finished circuit as a list of cells. Wires are numbers. Each cell knows which line of the processor's source it serves.
import { cellByName } from '../cells/library.js';
export class Netlist {
  constructor() { this.cells = []; this.nets = []; this.names = new Map(); this.ins = []; this.outs = []; this.srcs = []; }
  net(name) { const i = this.nets.push({ name: name ?? null, from: -1, pin: '', to: [] }) - 1; if (name) this.names.set(name, i); return i; }
  /** pins: { A: net, ... } including the outputs. */
  cell(type, pins, src = 0, name = '') { const c = cellByName[type], outs = c.outs ?? [c.out], i = this.cells.push({ type, pins, src, name }) - 1; for (const p in pins) { const n = this.nets[pins[p]]; if (outs.includes(p)) { if (n.from < 0) { n.from = i; n.pin = p; } else (n.more ??= []).push([i, p]); } else n.to.push([i, p]); } return i; }
  /** Moves one input of a cell to another wire. */
  rewire(i, pin, net) { const c = this.cells[i], old = this.nets[c.pins[pin]]; old.to = old.to.filter(([j, p]) => j !== i || p !== pin); c.pins[pin] = net; this.nets[net].to.push([i, pin]); }
  /** Exchanges a cell for one of another strength with the same pins. */
  resize(i, type) { this.cells[i].type = type; }
}
/** Builds the cells from a cover. outs: [{ name, lit }]; regs: [{ name, w }]. */
export function buildNetlist(g, outs, cover, net) {
  const nl = new Netlist(), wire = new Map(); nl.srcs = net.srcs; const at = (i) => { let n = wire.get(i); if (n === undefined) wire.set(i, (n = nl.net())); return n; }; const clk = nl.net('clk'); nl.ins.push({ name: 'clk', net: clk });
  for (const { name, n } of g.inputs) { const w = nl.net(name); wire.set(2 * n, w); if (name.startsWith('in ')) nl.ins.push({ name: name.slice(3), net: w }); }
  for (const c of cover.chosen) { const cell = cellByName[c.cell], pins = {}; cell.pins.forEach((p, k) => { pins[p] = at(c.pins[k]); }); pins[cell.out] = at(c.out); nl.cell(c.cell, pins, g.src[c.out >> 1]); }
  const by = new Map(outs.map((o) => [o.name, o])), need = (name) => { const o = by.get(name); if (o.lit < 2) throw new Error('a constant is needed as a wire: ' + name); return at(o.lit); };
  for (const o of outs) if (o.name.startsWith('out ')) nl.outs.push({ name: o.name.slice(4), net: need(o.name) });
  for (const o of outs) if (o.name.startsWith('next ')) { const q = nl.names.get(o.name.slice(5)); if (q === undefined) continue; nl.cell('DFF', { D: need(o.name), CK: clk, Q: q }, o.src, o.name.slice(5)); }
  // the register file: 31 rows of bits, one row of hard-wired zeros, and the drivers of the lines that run along each row
  const files = new Set(outs.map((o) => /^(file\d+)\./.exec(o.name)?.[1]).filter(Boolean)); for (const f of files) { const src = by.get(f + '.D[0]').src; const Q = ['a', 'b'].map((p) => Array.from({ length: 32 }, (_, b) => nl.names.get(`${f}.${p}[${b}]`) ?? nl.net(`${f}.${p}[${b}]`)));
    for (let r = 0; r < 32; r++) { const line = (p) => { const s = need(`${f}.${p}[${r}]`), low = nl.net(`${f}.${p}n[${r}]`), up = nl.net(`${f}.${p}p[${r}]`); nl.cell('INV2', { A: s, Y: low }, src); nl.cell('INV8', { A: low, Y: up }, src); const down = nl.net(`${f}.${p}b[${r}]`); nl.cell('BUF8', { A: low, Y: down }, src); return [up, down]; };
      const [E, EB] = line('E'), [F, FB] = line('F'); if (r === 0) { for (let b = 0; b < 32; b++) nl.cell('RZERO', { E, EB, F, FB, QA: Q[0][b], QB: Q[1][b] }, src, `${f}[0][${b}]`); continue; }
      // written while the clock is low: W = we and not clk
      const s = need(`${f}.W[${r}]`), sb = nl.net(), g1 = nl.net(`${f}.Wx[${r}]`), WB = nl.net(`${f}.Wb[${r}]`), W = nl.net(`${f}.Wp[${r}]`); nl.cell('INV1', { A: s, Y: sb }, src); nl.cell('NOR2X2', { A: clk, B: sb, Y: g1 }, src); nl.cell('INV8', { A: g1, Y: WB }, src); nl.cell('BUF8', { A: g1, Y: W }, src);
      for (let b = 0; b < 32; b++) nl.cell('RBIT', { D: need(`${f}.D[${b}]`), W, WB, E, EB, F, FB, QA: Q[0][b], QB: Q[1][b] }, src, `${f}[${r}][${b}]`); } }
  return nl;
}
const tables = new Map();
/** Truth table of a cell as a list of its output for every input pattern. */
export function truth(cell) { let t = tables.get(cell.name); if (!t) { t = Array.from({ length: 1 << cell.pins.length }, (_, v) => cell.fn(...cell.pins.map((_, i) => v >> i & 1)) & 1); tables.set(cell.name, t); } return t; }
/** Reads the cells back into AND gates, knowing nothing but their truth tables. Returns the same list of outputs as toBits. */
export function readBack(nl, g) {
  const lit = new Map(), clk = nl.names.get('clk'); const val = (n) => { const st = [n]; while (st.length) { const k = st.at(-1); if (lit.has(k)) { st.pop(); continue; } const d = nl.nets[k], c = nl.cells[d.from]; if (k === clk) throw new Error('the clock is used as a value'); if (!c || c.type === 'DFF' || c.type === 'RBIT' || c.type === 'RZERO') { lit.set(k, g.input(d.name)); st.pop(); continue; } const cell = cellByName[c.type], ins = cell.pins.map((p) => c.pins[p]), miss = ins.filter((i) => !lit.has(i)); if (miss.length) { st.push(...miss); continue; } g.s = c.src; const t = truth(cell), a = ins.map((i) => lit.get(i)); const pick = (k2, lo, len) => { if (len === 1) return t[lo]; const h = len / 2; return g.mux(a[k2 - 1], pick(k2 - 1, lo + h, h), pick(k2 - 1, lo, h)); }; lit.set(k, pick(a.length, 0, t.length)); st.pop(); } return lit.get(n); };
  const out = new Map(); for (const o of nl.outs) out.set('out ' + o.name, val(o.net)); for (const c of nl.cells) if (c.type === 'DFF' && !isClock(nl, c.pins.CK, clk)) throw new Error('a flip-flop without a clock'); for (const c of nl.cells) if (c.type === 'DFF') out.set('next ' + c.name, val(c.pins.D));
  // rows of the register file: look at the wires that really reach the bits
  for (const c of nl.cells) if (c.type === 'RBIT' || c.type === 'RZERO') { const [, f, r, b] = /^(file\d+)\[(\d+)\]\[(\d+)\]$/.exec(c.name); const put = (name, l) => { const old = out.get(name); if (old !== undefined && old !== l) throw new Error(`the bits of ${name} disagree`); out.set(name, l); }; for (const p of ['E', 'F']) { put(`${f}.${p}[${r}]`, val(c.pins[p])); put(`${f}.${p}[${r}]`, val(c.pins[p + 'B']) ^ 1); } if (c.type === 'RZERO') continue; put(`${f}.D[${b}]`, val(c.pins.D)); put(`${f}.W[${r}]`, strobe(nl, c.pins.W, 0, val, clk)); put(`${f}.W[${r}]`, strobe(nl, c.pins.WB, 1, val, clk)); }
  return out;
}
/** The write line is "wanted and the clock is low". Follows inverters and buffers back to that one gate. */
function strobe(nl, n, flip, val, clk) { let odd = flip; for (;;) { const c = nl.cells[nl.nets[n].from]; if (/^INV/.test(c.type)) { odd ^= 1; n = c.pins.A; } else if (/^BUF/.test(c.type)) n = c.pins.A; else { if (!/^NOR2/.test(c.type) || odd || !isClock(nl, c.pins.A, clk)) throw new Error('odd write line'); return val(c.pins.B) ^ 1; } } }
/** Is this wire the clock itself, or a copy of it behind an even number of inverters? */
export function isClock(nl, n, clk) { let odd = 0; while (n !== clk) { const c = nl.cells[nl.nets[n].from]; if (!c || !/^(INV|BUF)/.test(c.type)) return false; if (c.type[0] === 'I') odd ^= 1; n = c.pins.A; } return !odd; }
