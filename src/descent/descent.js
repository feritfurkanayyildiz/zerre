// "How?": takes one instruction of the recorded past and follows it down through every layer:
// instruction, processor cycle, gates, place on the chip, one cell, its transistors, their voltages.
// Each layer is computed on its own and compared with the one above. If a comparison fails, that is reported, not hidden.
import { Machine, RAM_BASE, RAM_SIZE, applyInput } from '../machine/state.js';
import { Board } from '../chip/board.js';
import { FastSim } from '../tel/fast.js';
import { GateSim } from '../synth/gates.js';
import { Motion, isPlain } from './cycle.js';
import { wave, replay, solveCell, crossing } from './volt.js';
import { cellByName } from '../cells/library.js';
import { truth } from '../synth/netlist.js';
import { VDD } from '../cells/tech.js';
const STATES = ['fetch', 'exec', 'mem', 'muldiv', 'trap'], LEAD = 3;
/** Runs the source model and the cells side by side and compares every register after every cycle. */
class Twin {
  constructor(net, nl) { this.net = net; this.fast = new FastSim(net); this.gates = new GateSim(nl, net); this.mem = this.fast.mem; this.files = this.fast.files; this.words = this.files[0] / 4 + 32; this.wrong = 0; this.film = null; this.nets = nl.nets.length; }
  index(n) { return this.fast.index(n); } get(n) { return this.fast.get(n); } set(n, v) { this.fast.set(n, v); }
  sync() { this.gates.mem.set(this.mem.subarray(0, this.words)); }
  cycle() { const { fast, gates, net } = this; for (const i of net.inputs) { const k = fast.index('in ' + i.name); gates.mem[k] = fast.mem[k]; } const before = this.film && Object.fromEntries(net.regs.map((r) => [r.name, fast.get(r.name)])); fast.cycle(); gates.cycle(); for (let k = 0; k < this.words; k++) if (fast.mem[k] !== gates.mem[k]) this.wrong++; if (this.film) { const w = new Uint8Array(this.nets), g = gates.mem, o = gates.wires; for (let n = 0; n < this.nets; n++) w[n] = g[o + n] & 1; this.film.push({ regs: before, wires: w, out: Object.fromEntries(net.outputs.map((q) => [q.name, fast.get('out ' + q.name)])), in: Object.fromEntries(net.inputs.map((q) => [q.name, fast.get('in ' + q.name)])) }); } }
}
export class Descent {
  /** chip: unpacked chip file; T: timing library; wires: realWires(chip, T). */
  constructor({ rec, scout, net, chip, T, wires }) { this.rec = rec; this.s = scout; this.net = net; this.nl = chip.nl; this.chip = chip; this.twin = new Twin(net, chip.nl); this.m = new Machine(); this.board = new Board(this.twin, this.m); this.motion = new Motion(chip.nl, T, wires); this.T = T; const nl = this.nl; this.outNet = new Map(nl.outs.map((o) => [o.name, o.net])); this.flop = new Map(); nl.cells.forEach((c, i) => { if (c.type === 'DFF') this.flop.set(c.name, i); }); }
  /** Follows the instruction of `tick`. byte: RAM offset of a byte it stores (the dot), if any. */
  explain(tick, byte = -1) {
    const t0 = performance.now(), { rec, s, m, board, twin, motion, nl } = this, start = Math.max(rec.start, tick - LEAD), checks = []; const check = (name, ok, tr, en) => checks.push({ name, ok, tr, en });
    rec.goTo(s, start); m.ram.set(s.ram); m.dop.fill(0); m.loadRegs(s.saveRegs()); board.load(); twin.sync(); twin.wrong = 0; twin.film = []; let i = rec.firstInput(start), bad = 0; const marks = []; for (let k = start; k <= tick; k++) { for (; i < rec.inputs.length && rec.inputs[i].tick <= k; i++) if (rec.inputs[i].tick === k) applyInput(m, rec.inputs[i].word); marks.push(twin.film.length); if (!board.tick()) bad++; } marks.push(twin.film.length); board.save();
    const old = byte >= 0 ? s.ram[byte] : 0; rec.goTo(s, tick); const pc = s.pc, word = (pc - RAM_BASE) >>> 0 < RAM_SIZE ? s.i32[(pc - RAM_BASE) >>> 2] : 0, waits = s.waiting; const oldByte = byte >= 0 ? s.ram[byte] : old; rec.goTo(s, tick + 1); let diff = m.pc !== s.pc || m.priv !== s.priv || m.tick !== s.tick ? 1 : 0; for (let r = 1; r < 32; r++) if (m.x[r] !== s.x[r]) diff++; const newByte = byte >= 0 ? s.ram[byte] : 0; if (byte >= 0 && m.ram[byte] !== newByte) diff++;
    check('processor', !bad && !diff, 'İşlemcinin devresi bu komuttan sonra makineyle aynı durumda.', 'After this instruction the circuit of the processor is in the same state as the machine.'); check('gates', twin.wrong === 0, 'Hücreler her çevrimde işlemcinin kaynağıyla aynı değeri verdi.', 'In every cycle the cells gave the same values as the source of the processor.');
    const film = twin.film; twin.film = null; const from = marks.at(-2), cycles = film.slice(from).map((c, k) => ({ ...c, n: from + k, state: STATES[c.regs['zerre.st']], second: c.regs['zerre.second'] })); const store = (word & 0x7f) === 0x23, find = this.watch(cycles, film, store, byte, oldByte, newByte), { cycle, net, reason, bit } = find; const played = this.play(film, cycle); check('motion', played.wrong === 0, 'Gecikmeli benzetim, kapıların son değerleriyle aynı yerde durdu.', 'The simulation with delays came to rest at the same values as the gates.');
    const path = motion.path(played, film[cycle - 1].wires, net), steps = path.map((p) => ({ ...p, type: p.cell >= 0 ? nl.cells[p.cell].type : 'pad', src: p.cell >= 0 ? this.net.srcs[nl.cells[p.cell].src] : null, name: nl.nets[p.net].name })); const volts = this.volts(film, cycle, played, steps), best = this.pick(steps, volts);
    if (best >= 0) { const w = volts[best], end = w.v[w.names.indexOf('Y')].at(-1); check('voltage', end > VDD / 2 === !!steps[best].value, 'Transistör denklemlerinden çıkan voltaj, kapının verdiği değerle aynı yanda.', 'The voltage that comes out of the transistor equations agrees with the value of the gate.'); const all = volts.filter((v) => v?.off !== undefined && Number.isFinite(v.off)); this.error = all.length ? all.reduce((x, v) => x + Math.abs(v.off), 0) / all.length : 0; }
    return { tick, pc, word, waits, byte, oldByte, newByte, cycles, film, cycle, cycleInTick: cycle - from, net, bit, reason, path: steps, volts, best, changes: played.count, log: played.log, checks, error: this.error ?? 0, ms: performance.now() - t0 };
  }
  play(film, k) { return this.motion.play(film[k - 1].wires, film[k].wires); }
  /** Which wire to look at, and in which cycle: a bit of the dot if it changes, otherwise the busiest honest choice. */
  watch(cycles, film, store, byte, a, b) {
    const { outNet, flop, nl } = this, toggles = (k, n) => k > 0 && film[k - 1].wires[n] !== film[k].wires[n]; const decides = (k, n) => this.motion.path(this.play(film, k), film[k - 1].wires, n).some((p) => p.cell >= 0 && cellByName[nl.cells[p.cell].type].fn && !isPlain(nl.cells[p.cell].type));
    if (store) { // the data of the dot; if it only passes through, the line that says "write this byte now"
      const lane = byte >= 0 ? byte & 3 : 0, busy = cycles.filter((c) => c.state === 'exec' || c.state === 'mem'), bits = (want) => { for (let i = 0; i < 8; i++) if (((a ^ b) >> i & 1) === want) for (const c of busy) { const n = outNet.get(`wdata[${lane * 8 + i}]`); if (toggles(c.n, n) && decides(c.n, n)) return { cycle: c.n, net: n, bit: i, reason: want ? 'changed' : 'moving' }; } return null; }; const data = bits(1); if (data) return data;
      for (const c of busy) { const n = outNet.get(`wmask[${lane}]`); if (toggles(c.n, n) && film[c.n].wires[n] && decides(c.n, n)) return { cycle: c.n, net: n, bit: -1, reason: 'strobe' }; } const other = bits(0); if (other) return other; }
    // otherwise: the bit of the result (or of the next address) that is ready last
    let best = null; for (const c of cycles) { if (c.state === 'fetch' && cycles.some((q) => q.state !== 'fetch')) continue; if (c.n < 1) continue; const played = this.play(film, c.n); for (const [name, w] of [['zerre.res', 32], ['zerre.pc', 32], ['zerre.muldiv.lo', 32], ['zerre.st', 3]]) for (let i = 0; i < w; i++) { const f = flop.get(`${name}[${i}]`); if (f === undefined) continue; const n = nl.cells[f].pins.D, l = played.log.get(n); if (!l) continue; const t = l.at(-1)[0] + (name === 'zerre.res' ? 5000 : 0); if (!best || t > best.t) best = { t, cycle: c.n, net: n, bit: i, reason: name === 'zerre.res' ? 'result' : 'state' }; } } return best ?? { cycle: cycles.at(-1).n, net: outNet.get('retire[0]'), bit: 0, reason: 'state' };
  }
  /** Transistor voltages along the path. Every cell gets the waveform its neighbour produced. */
  volts(film, cycle, played, steps) {
    const { nl, motion } = this, before = film[cycle - 1].wires, out = steps.map(() => null); let last = null; steps.forEach((p, k) => { if (p.cell < 0 || !cellByName[p.type].fn) { last = null; return; } const cell = cellByName[p.type], c = nl.cells[p.cell], from = Math.max(0, (steps[k - 1]?.at ?? p.at - 200) - 250), to = p.at + 450 + 7 * motion.load[p.net], inputs = {}; for (const q of cell.pins) { const n = c.pins[q], delay = motion.readers[n].find((r) => r[0] === p.cell && r[1] === q)?.[2] ?? 0, shift = delay * 1e-12; if (q === p.pin && last && last.t[0] <= from + 5) inputs[q] = replay(last.seconds, last.names.indexOf('Y'), shift); else inputs[q] = wave(before[n], (played.log.get(n) ?? []).map(([t, v]) => [t + delay, v]), played.slope[n]); }
      try { const w = solveCell(p.type, inputs, motion.load[p.net], from, to); const at = crossing(w, 'Y', !!p.value, p.at - 320); w.at = at; w.off = at > 0 ? at - p.at : NaN; w.load = motion.load[p.net]; w.first = truth(cell); out[k] = w; last = null; } catch { last = null; } }); return out;
  }
  /** The cell to show: the latest one that decides something; plain copies and inverters only if there is nothing else. */
  pick(steps, volts) { for (let k = steps.length - 1; k >= 0; k--) if (volts[k] && !isPlain(steps[k].type)) return k; for (let k = steps.length - 1; k >= 0; k--) if (volts[k]) return k; return -1; }
}
