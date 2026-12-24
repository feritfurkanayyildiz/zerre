// A chip with damage. The cells that the damage can reach are computed one by one; everything else is computed from the
// source of the processor, which was proved to be equal to the cells. So the result is the same as computing all cells.
import { Code, buildModule, instantiate } from '../base/wasm.js';
import { cellByName } from '../cells/library.js';
import { baseName, gateOrder, EMIT } from '../synth/gates.js';
import { FastSim } from '../tel/fast.js';
import { Board } from '../chip/board.js';
import { RAM_BASE } from '../machine/state.js';
const CHUNK = 350;
/** Everything a broken wire can reach. faults: { net, value } (whole wire) or { cell, pin, value } (one end). */
export function reach(nl, faults) {
  const nets = new Set(), gates = new Set(), flops = new Set(), held = new Set(), outs = new Set(), st = [], outNet = new Map(nl.outs.map((o) => [o.net, o.name])); let file = false, clock = false; const clk = nl.names.get('clk'), onClock = (n) => { for (;;) { if (n === clk) return true; const c = nl.cells[nl.nets[n].from]; if (!c || !/^(BUF|INV)/.test(c.type)) return false; n = c.pins.A; } };
  const pin = (i, p) => { const c = nl.cells[i]; if (c.type === 'DFF') { if (p === 'D') flops.add(i); else held.add(i); } else if (c.type === 'RBIT' || c.type === 'RZERO') { const m = /^(file\d+)\[\d+\]\[(\d+)\]$/.exec(c.name); if (p[0] === 'E') net(c.pins.QA); else if (p[0] === 'F') net(c.pins.QB); else file = true; void m; } else if (!gates.has(i)) { gates.add(i); net(c.pins[cellByName[c.type].out]); } }, net = (n) => { if (nets.has(n)) return; nets.add(n); st.push(n); };
  for (const f of faults) { const start = f.net ?? nl.cells[f.cell].pins[f.pin]; if (onClock(start) && !(f.cell !== undefined && nl.cells[f.cell].type.startsWith('NOR'))) { clock = true; const todo = f.net !== undefined ? nl.nets[f.net].to.slice() : [[f.cell, f.pin]]; while (todo.length) { const [i, p] = todo.pop(), c = nl.cells[i]; if (c.type === 'DFF') held.add(i); else if (/^(BUF|INV)/.test(c.type)) todo.push(...nl.nets[c.pins.Y].to); void p; } continue; } if (f.net !== undefined) net(f.net); else pin(f.cell, f.pin); }
  while (st.length) { const n = st.pop(); if (outNet.has(n)) outs.add(outNet.get(n)); for (const [i, p] of nl.nets[n].to) pin(i, p); } return { nets, gates, flops, held, outs, file, clock };
}
export class BrokenSim {
  constructor(net, nl, faults) {
    this.net = net; this.nl = nl; this.faults = faults; const hit = (this.hit = reach(nl, faults)), memory = new WebAssembly.Memory({ initial: 4 }), fast = (this.fast = new FastSim(net, memory)); this.mem = fast.mem; this.files = fast.files; let top = (fast.files.at(-1) + 128 + 15) & ~15; const word = () => (top += 4) - 4, wire = 65536; if (wire + 4 * nl.nets.length > 4 * 65536) memory.grow(4);
    const stuck = new Map(), ends = new Map(); for (const f of faults) if (f.net !== undefined) stuck.set(f.net, f.value ? -1 : 0); else ends.set(f.cell + f.pin, f.value ? -1 : 0); const cells = nl.cells, isGate = (i) => cellByName[cells[i].type].fn;
    // which cells have to be computed: all that feed the affected flip-flops and pins
    const need = new Set(), inputs = new Set(), ports = new Set(), st = [], want = (n) => { if (inputs.has(n) || ports.has(n)) return; const f = nl.nets[n].from; if (f >= 0 && isGate(f)) { if (!need.has(f)) { need.add(f); st.push(f); } } else if (/^file\d+\.[ab]\[/.test(nl.nets[n].name ?? '')) ports.add(n); else inputs.add(n); }, rows = [], file = net.macros.length ? 0 : -1; cells.forEach((q, i) => { const m = /^file0\[(\d+)\]\[(\d+)\]$/.exec(q.name); if (m) (rows[+m[1]] ??= [])[+m[2]] = i; });
    const outNet = new Map(nl.outs.map((o) => [o.name, o.net])); for (const i of hit.flops) if (!hit.held.has(i)) want(cells[i].pins.D); for (const o of hit.outs) want(outNet.get(o)); if (hit.file) { for (let b = 0; b < 32; b++) want(cells[rows[1][b]].pins.D); for (let r = 1; r < 32; r++) want(cells[rows[r][0]].pins.W); } const drain = () => { while (st.length) { const i = st.pop(); for (const p of cellByName[cells[i].type].pins) want(cells[i].pins[p]); } }; drain(); const usesA = [...ports].some((n) => nl.nets[n].name.startsWith('file0.a')), usesB = [...ports].some((n) => nl.nets[n].name.startsWith('file0.b')), line = (p, r) => nl.names.get(`file0.${p}p[${r}]`); for (let r = 0; r < 32 && file === 0; r++) { if (usesA) want(line('E', r)); if (usesB) want(line('F', r)); } drain();
    const early = new Set(); { const s2 = []; const go = (n) => { const f = nl.nets[n].from; if (f >= 0 && isGate(f) && !early.has(f)) { early.add(f); s2.push(f); } }; for (let r = 0; r < 32; r++) { if (usesA) go(line('E', r)); if (usesB) go(line('F', r)); } while (s2.length) for (const q of [s2.pop()]) for (const p of cellByName[cells[q].type].pins) go(cells[q].pins[p]); }
    const funcs = []; let c = new Code(), local = new Map(); const groups = { look: [], fix: [] }; let into = groups.look; const flush = () => { if (c.b.length) into.push(funcs.push({ params: 0, results: 0, locals: local.size, code: c }) - 1); c = new Code(); local = new Map(); }; const get = (n) => { if (stuck.has(n)) c.const(stuck.get(n)); else if (local.has(n)) c.get(local.get(n)); else c.const(0).load(wire + 4 * n); }, pin = (i, p) => { const k = ends.get(i + p); if (k !== undefined) c.const(k); else get(cells[i].pins[p]); };
    // inputs of the part: single bits of the words that the source model keeps
    let count = 0; for (const n of inputs) { const name = nl.nets[n].name; if (name === 'clk') { c.const(0).const(0).store(wire + 4 * n); continue; } const m = /^(.*)\[(\d+)\]$/.exec(name); c.const(0); c.const(0).load(fast.at.get(m[1])); if (+m[2]) c.const(+m[2]).op('shr_u'); c.store(wire + 4 * n); if (++count % CHUNK === 0) flush(); } flush();
    const order = gateOrder(nl).filter((i) => need.has(i)); this.part = { order, inputs, ports, stuck, ends, rows, outNet, base: wire >> 2 }; this.size = order.length; count = 0; const gate = (i) => { const q = cells[i], y = q.pins.Y; c.const(0); EMIT[baseName(q.type)](c, (p) => pin(i, p)); const l = local.size; local.set(y, l); c.tee(l); c.store(wire + 4 * y); if (++count % CHUNK === 0) flush(); }; order.filter((i) => early.has(i)).forEach(gate); flush(); const cut = (r, pins) => { let m = 0; for (let b = 0; b < 32; b++) for (const p of pins) if (ends.has(rows[r][b] + p)) m |= 1 << b; return m; };
    for (const [on, p, q, z] of [[usesA, 'a', 'E', 'QA'], [usesB, 'b', 'F', 'QB']]) { if (!on) continue; const t = word(); c.const(0); c.const(0); for (let r = 1; r < 32; r++) { c.const(0); get(line(q, r)); c.const(1).op('and').op('sub'); c.const(0).load(this.files[0] + 4 * r); const m = cut(r, [q, q + 'B', z]); if (m) c.const(~m).op('and'); c.op('and').op('or'); } c.store(t); for (const n of ports) { const m = /^file0\.([ab])\[(\d+)\]$/.exec(nl.nets[n].name); if (m[1] !== p) continue; c.const(0); c.const(0).load(t); if (+m[2]) c.const(+m[2]).op('shr_u'); c.store(wire + 4 * n); } flush(); }
    order.filter((i) => !early.has(i)).forEach(gate); flush();
    // collect the affected bits; put them over the results of the source model afterwards
    const words = new Map(), bit = (name, f) => { const m = /^(.*)\[(\d+)\]$/.exec(name); let w = words.get(m[1]); if (!w) words.set(m[1], (w = [])); w.push([+m[2], f]); }; for (const i of hit.held) bit(cells[i].name, null); for (const i of hit.flops) if (!hit.held.has(i)) bit(cells[i].name, () => pin(i, 'D')); for (const o of hit.outs) bit('out ' + o, () => get(outNet.get(o))); const fixes = []; for (const [name, list] of words) { const at = fast.at.get(name), t = word(); let mask = 0; c.const(0); c.const(0); for (const [b, f] of list) { mask |= 1 << b; if (f) { f(); c.const(1).op('and'); if (b) c.const(b).op('shl'); } else c.const(0).load(at).const(1 << b).op('and'); c.op('or'); } c.store(t); fixes.push([at, t, mask]); if (fixes.length % 10 === 0) flush(); } flush();
    let saved = -1; const data = word(); if (hit.file) { saved = top; top += 128; c.const(0); c.const(0); for (let b = 0; b < 32; b++) { get(cells[rows[1][b]].pins.D); c.const(1).op('and'); if (b) c.const(b).op('shl'); c.op('or'); } c.store(data); for (let r = 1; r < 32; r++) { const off = this.files[0] + 4 * r, hold = cut(r, ['W', 'WB']), zero = cut(r, ['D']); c.const(0); c.const(0).load(data); if (zero) c.const(~zero).op('and'); if (hold) { c.const(~hold).op('and'); c.const(0).load(off).const(hold).op('and').op('or'); } c.const(0).load(off); get(cells[rows[r][0]].pins.W); c.const(1).op('and').op('select'); c.store(saved + 4 * r); } flush(); }
    // the cells have no storage for x0, so whatever a damaged chip writes there is gone
    into = groups.fix; c.const(0); c.const(0).store(this.files[0]); for (const [at, t, mask] of fixes) { c.const(0); c.const(0).load(at).const(~mask).op('and'); c.const(0).load(t).op('or'); c.store(at); } if (hit.file) for (let r = 1; r < 32; r++) { c.const(0); c.const(0).load(saved + 4 * r); c.store(this.files[0] + 4 * r); } flush(); if (top > wire) throw new Error('no room'); for (const name of ['look', 'fix']) { const code = new Code(); groups[name].forEach((i) => code.call(i)); funcs.push({ name, params: 0, results: 0, locals: 0, code }); }
    const x = instantiate(buildModule(funcs, 4, true), memory); this.mem = fast.mem = new Int32Array(memory.buffer); const { look, fix } = x, step = fast.cycle; this.cycle = () => { look(); step(); fix(); };
  }
  /**
   * Asked right after a clock cycle: would this cycle have ended in the same state at every moment from tick `from` to tick `to`?
   * (retire: must the cycle end a tick?) Only the clock itself may differ, and it must count as it does without damage.
   * For every wire of the computed part it works out which pairs (value without damage, value with damage) are possible
   * when the changing bits of the clock may be anything. 1 = (0,0), 2 = (0,1), 4 = (1,0), 8 = (1,1).
   */
  calm(from, to, retire) {
    const { nl, hit, mem } = this, { base } = this.part, c = (this.calmPlan ??= this.planCalm()), may = c.may; if (c.never) return false; const now = (n) => mem[base + n] & 1;
    for (const [n, k, f] of c.inputs) { const v = k < 0 ? 1 : k && Math.floor(from / k) !== Math.floor(to / k) ? 9 : now(n) ? 8 : 1; may[n] = f === undefined ? v : force(f, v); }
    for (const [n, hurt, f] of c.ports) { const v = hurt ? (now(n) ? 10 : 5) : now(n) ? 8 : 1; may[n] = f === undefined ? v : force(f, v); } // read from registers: certain, as long as the select lines are certain
    for (const g of c.gates) { const { pins, cuts } = g; let k = 0; for (let j = 0; j < pins.length; j++) k |= (cuts?.[j] === undefined ? may[pins[j]] : force(cuts[j], may[pins[j]])) << 4 * j; const v = g.table[k]; may[g.out] = g.stuck === undefined ? v : force(g.stuck, v); }
    for (const n of c.lines) if (may[n] && !certain(may[n])) return false; for (const n of c.clock) if (may[n] & 6) return false;
    for (const [n, cut, at, bit] of c.flops) if ((cut ?? certain(may[n]) - 1) !== (mem[at] >>> bit & 1)) return false;
    for (const [n, cut] of c.writes) if ((cut ?? certain(may[n]) - 1) !== 0) return false; return (c.valid < 0 || certain(may[c.valid]) === 1) && (c.retire < 0 || certain(may[c.retire]) - 1 === retire);
  }
  planCalm() {
    const { nl, hit } = this, { order, inputs, ports, stuck, ends, rows, outNet } = this.part, cells = nl.cells, TIMER = /^zerre\.(timer\.(lo|hi)|rings)\[/, bit = (v) => (v === undefined ? undefined : v ? 1 : 0), p = { may: new Uint8Array(nl.nets.length), never: hit.clock || [...hit.held].some((i) => TIMER.test(cells[i].name)), lines: [], clock: [], flops: [], writes: [] };
    p.inputs = [...inputs].map((n) => { const name = nl.nets[n].name, m = /^zerre\.timer\.(lo|hi)\[(\d+)\]$/.exec(name); return [n, name === 'clk' ? -1 : m ? 2 ** (+m[2] + (m[1] === 'hi' ? 32 : 0)) : 0, bit(stuck.get(n))]; }); p.ports = [...ports].map((n) => [n, hit.nets.has(n), bit(stuck.get(n))]);
    p.gates = order.map((i) => { const c = cells[i], d = cellByName[c.type], cuts = d.pins.map((q) => bit(ends.get(i + q))); return { pins: d.pins.map((q) => c.pins[q]), cuts: cuts.some((x) => x !== undefined) ? cuts : null, out: c.pins[d.out], table: tableOf(d), stuck: bit(stuck.get(c.pins[d.out])) }; });
    if (ports.size) for (const q of 'EF') for (let r = 0; r < 32; r++) { const n = nl.names.get(`file0.${q}p[${r}]`); if (n !== undefined) p.lines.push(n); }
    for (const i of hit.flops) { if (hit.held.has(i)) continue; const { name, pins } = cells[i], cut = bit(ends.get(i + 'D')), m = /^(.*)\[(\d+)\]$/.exec(name); if (TIMER.test(name)) { if (cut !== undefined) p.never = true; p.clock.push(pins.D); } else p.flops.push([pins.D, cut, this.index(m[1]), +m[2]]); }
    if (hit.file) for (let r = 1; r < 32; r++) p.writes.push([cells[rows[r][0]].pins.W, bit(ends.get(rows[r][0] + 'W'))]); p.valid = hit.outs.has('valid[0]') ? outNet.get('valid[0]') : -1; p.retire = hit.outs.has('retire[0]') ? outNet.get('retire[0]') : -1; return p;
  }
  index(n) { return this.fast.index(n); } get(n) { return this.mem[this.index(n)]; } set(n, v) { this.mem[this.index(n)] = v; }
}
/** The pairs that remain when the damaged value is fixed. */
const force = (e, v) => (v & 3 ? (e ? 2 : 1) : 0) | (v & 12 ? (e ? 8 : 4) : 0);
/** 1 or 2 when the damaged value is certainly 0 or 1, otherwise 0. */
const certain = (v) => (!(v & 10) ? 1 : !(v & 5) ? 2 : 0);
const tables = new Map();
/** For one kind of cell: which pairs can come out when these pairs can go in (4 bits for each input). */
function tableOf(cell) {
  const key = baseName(cell.type ?? cell.name); if (tables.has(key)) return tables.get(key); const n = cell.pins.length, t = new Uint8Array(1 << 4 * n), one = new Uint8Array(1 << 2 * n), val = (bits) => (cell.fn(...Array.from({ length: n }, (_, j) => bits >> j & 1)) & 1 ? 1 : 0);
  for (let k = 0; k < one.length; k++) { let a = 0, b = 0; for (let j = 0; j < n; j++) { a |= (k >> 2 * j + 1 & 1) << j; b |= (k >> 2 * j & 1) << j; } one[k] = 1 << 2 * val(a) + val(b); }
  for (let k = 0; k < t.length; k++) for (let q = 0; q < one.length; q++) { let ok = true; for (let j = 0; j < n && ok; j++) ok = (k >> 4 * j + (q >> 2 * j & 3) & 1) === 1; if (ok) t[k] |= one[q]; } tables.set(key, t); return t;
}
/** A whole computer around the damaged chip. */
export class BrokenMachine {
  /** m: a machine of its own, already holding the state to start from. */
  constructor(net, nl, faults, m) { this.m = m; this.sim = new BrokenSim(net, nl, faults); this.board = new Board(this.sim, m); this.board.load(); this.stuck = false; this.rested = m.tick; const h = this.sim.hit, at = (n) => this.sim.index('zerre.' + n); this.k = { waiting: at('waiting'), st: at('st'), second: at('second'), lo: at('timer.lo'), hi: at('timer.hi'), at_lo: at('timer.at_lo'), at_hi: at('timer.at_hi') }; this.look = 0; this.jump = true; }
  /** Everything the chip remembers, except the clock. */
  state() { const q = this.sim.mem; this.places ??= [...this.sim.net.regs.map((r) => this.sim.index(r.name)).filter((i) => i !== this.k.lo && i !== this.k.hi), ...Array.from({ length: 31 }, (_, i) => this.board.file + 1 + i)]; return this.places.map((i) => q[i]); }
  same(old) { const q = this.sim.mem; return this.places.every((i, j) => q[i] === old[j]); }
  // rested: the last moment at which the processor had nothing to do and waited for the clock
  /** Runs until `tick` or until the time is used up. Returns true when it arrived. */
  run(tick, ms = Infinity) {
    tick = Math.floor(tick); // a machine only ever stands at whole ticks
    const { m, board, sim, k } = this, end = performance.now() + ms, q = sim.mem; let n = 0; while (m.tick < tick && !m.halted && !this.stuck) { if (q[k.waiting]) this.rested = m.tick;
      if (this.jump && m.tick >= this.look && q[k.waiting] && !m.inq.length && q[k.st] === 0 && !q[k.second]) { // will nothing happen before the clock rings? Then jump, and let the chip count from there
        const to = Math.min(tick, (q[k.at_lo] >>> 0) + q[k.at_hi] * 4294967296 - 3), ring = m.tick === (q[k.lo] >>> 0) + q[k.hi] * 4294967296; if (to > m.tick + 40 && ring) { const old = this.state(), from = m.tick, still = () => !board.asked && !q[board.pin.valid]; // waiting is a loop of two clock cycles; both have to be certain
          const one = !board.cycle() && still() && sim.calm(from, to, 0), two = board.cycle() && still() && this.same(old); if (one && two && sim.calm(from, to, 1)) { m.tick = to; q[k.lo] = to | 0; q[k.hi] = Math.floor(to / 4294967296) & 0xffff; } else this.look = m.tick + (one && !two ? 20 : 3000); if (m.tick >= tick) break; if (q[k.waiting]) this.rested = m.tick; } }
      if (!board.tick()) { this.stuck = true; break; } if ((++n & 255) === 0 && performance.now() > end) return false; } return true;
  }
}
/** Copies the present state of one machine into another. */
export function copyMachine(from, to) { to.ram.set(from.ram); to.disk.set(from.disk); to.dop.fill(0); to.loadRegs(from.saveRegs()); to.dirty.fill(1); to.at = null; to.line = null; to.log = null; to.asked = 0; to.out = ''; to.halted = 0; return to; } export { RAM_BASE };
