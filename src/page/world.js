// Everything the page computes with: the live machine and its recording, a second machine for looking into the past,
// the "why" engine, the chip, and the damaged machine.
import { Machine, SECOND_TICKS, RAM_BASE, SCREEN_W, event } from '../machine/state.js';
import { Recorder } from '../record/recorder.js';
import { Why } from '../why/why.js';
import { buildSystem, powerOn } from '../avlu/system.js';
import { answer, deliver } from '../avlu/workshop.js';
import { buildNet } from '../chip/zerre.js';
import { unpack } from '../layout/pack.js';
import { realWires } from '../layout/real.js';
import { Descent } from '../descent/descent.js';
import { BrokenMachine, copyMachine } from '../fault/broken.js';
import { run } from '../machine/fast.js';
import { ASSETS, text, unsqueeze } from './assets.js';
const LONGEST = 15 * 60 * SECOND_TICKS; // after that the recording starts again from the present
export class World {
  constructor() {
    const t = performance.now(); this.read = (n) => { for (const d of ['', 'lib/', 'apps/']) { const s = ASSETS[`avlu/${d}${n}.soz`]; if (s !== undefined) return s; } return null; };
    this.sys = buildSystem(this.read, text('avlu/boot.s'), [['oku.txt', text('avlu/oku.txt')], ['deneme.soz', text('avlu/deneme.txt')]]); this.compiled = performance.now() - t; const now = new Date();
    this.m = powerOn(new Machine(), this.sys, now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()); this.scout = new Machine(); this.fresh(); this.broken = null; this.speed = 1; this.lag = 0;
  }
  fresh() { this.rec = new Recorder(this.m); this.why = new Why(this.rec, this.scout, { kernel: this.sys.kernel, ...this.sys.apps }); if (this.extra) this.why.add('deneme', this.extra); this.how = null; }
  /** Lets `seconds` pass for the live machine (and the damaged one). */
  pass(seconds) {
    const { m, rec } = this, want = Math.min(seconds, 0.05) * SECOND_TICKS, t = performance.now(), goal = Math.floor(m.tick + want); while (m.tick < goal && performance.now() - t < 14) rec.run(Math.min(goal, m.tick + 250000)); if (m.asked) { m.asked = 0; this.compile(); } if (rec.end - rec.start > LONGEST) this.fresh();
    if (this.broken) this.follow(want);
  }
  /** The damaged machine runs to the same tick as the healthy one, and every input reaches both at the same tick. */
  follow(want) {
    const b = this.broken, goal = this.m.tick, from = b.m.tick, end = performance.now() + 10; let left;
    while (!b.m.halted && !b.stuck && (left = end - performance.now()) > 0) {
      const e = b.todo[0], late = goal - b.m.tick > 0.75 * SECOND_TICKS; if (e && (e[0] <= b.m.tick || late)) { if (e[0] > b.m.tick) b.loose = true; if (b.m.inq.length < 60) b.m.inq.push(e[1]); b.todo.shift(); continue; } // far behind, keys go in at once: better early than never
      if (b.m.tick >= goal) break; const to = Math.min(goal, e ? e[0] : goal); b.run(to, left); if (b.m.tick < to) break;
    }
    if (b.m.asked) { b.m.asked = 0; const a = answer(b.m.disk, this.read); deliver(b.m, a); b.m.inq.push(event(7, a.ok ? 1 : 2)); if (b.m.tick !== goal) b.loose = true; } b.pace = (b.pace ?? 1) * 0.95 + 0.05 * Math.min(1, (b.m.tick - from) / want);
  }
  /** How many dots differ from the healthy machine at the same tick; -1 when they cannot be compared any more. */
  differ() { const b = this.broken, now = b.m.tick === this.m.tick; if (b.loose) return -1; const p = this.picture(b.m), q = this.picture(now ? this.m : this.at(b.m.tick)); let d = 0; for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) d++; return d; }
  /** The Atölye program asked for its text to be compiled. The compiler lives outside the machine and answers through the disk. */
  compile() { const a = answer(this.m.disk, this.read); if (a.ok) { this.extra = a.app; this.why.add('deneme', a.app); } this.rec.input(event(7, a.ok ? 1 : 2), a.sectors); }
  input(kind, payload) { const w = event(kind, payload); this.rec.input(w); if (this.broken) this.broken.todo.push([this.m.tick, w]); }
  /** Bytes of the picture of a machine. */
  picture(m) { const at = (m.fb - RAM_BASE) >>> 0; return m.ram.subarray(at, at + 129600); }
  /** Puts the second machine at a moment of the past and returns it. */
  at(tick) { return this.rec.goTo(this.scout, Math.max(this.rec.start, Math.min(this.rec.end, tick))); }
  explain(x, y, tick) { this.asked = this.why.explain(x, y, tick); return this.asked; }
  /** Where in which program the instruction of a tick stands. */
  where(tick) { this.why.spent ??= { traces: 0, nodes: 0, hops: 0 }; const t = this.why.trace(tick), r = t.row(tick), { p, at } = this.why.program(t, r); if (!p) return null; const chain = p.chain(at).map((l) => ({ ...p.place(l.p), fn: l.fn, src: l.p })), f = chain[0] && p.image.files[Math.floor(chain[0].src / 0x1000000)]; const near = []; for (let q = Math.max(t.first, r - 3); q <= Math.min(t.n - 1, r + 2); q++) near.push({ tick: t.tick(q), pc: t.pc(q), word: t.word(q), value: t.val(q), here: q === r }); return { program: p.name, chain, source: f?.src ?? '', name: f?.name ?? '', near, fn: p.fnAt(at)?.name ?? '', frames: this.frames(t, r) }; }
  /** The line being run and the lines that called it, innermost first. */
  frames(t, r) { const out = []; for (let k = 0, q = r; k < 7 && q >= 0; k++) { const { p, at } = this.why.program(t, q); if (!p) break; const chain = p.chain(at); chain.forEach((l) => { const w = p.place(l.p), f = p.image.files[Math.floor(l.p / 0x1000000)]; if (f && out.length < 7) out.push({ program: p.name, file: w.file, line: w.line, source: f.src, text: p.lineText(l.p) }); }); q = this.why.frame(t, q); } return out; }
  /** Loads the chip the first time it is needed. */
  async chipReady() { if (this.chip) return this.chip; this.loading ??= (async () => { const chip = unpack(await unsqueeze('zerre.chip')); this.net = buildNet(text('cpu.tel')); this.T = JSON.parse(text('timing.json')); this.wires = realWires(chip, this.T); this.chip = chip; return chip; })(); return this.loading; }
  descend(tick, byte = -1) { this.how ??= new Descent({ rec: this.rec, scout: this.scout, net: this.net, chip: this.chip, T: this.T, wires: this.wires }); this.how.rec = this.rec; return this.how.explain(tick, byte); }
  /** The store that lit a dot, as seen at `tick`. */
  storeOf(x, y, tick) { const at = ((this.at(tick).fb - RAM_BASE) >>> 0) + y * SCREEN_W + x; return { byte: at, tick: this.rec.lastWrite(this.scout, at, tick) }; }
  /** A copy of the living computer continues on a damaged chip. */
  damage(faults) { this.spare ??= new Machine(); this.broken = new BrokenMachine(this.net, this.chip.nl, faults, copyMachine(this.m, this.spare)); this.broken.faults = faults; this.broken.todo = []; return this.broken; }
  repair() { this.broken = null; }
  /** Plays a quarter of a second on a damaged copy, out of sight: what does this cut do? A healthy copy plays the same moment. */
  trial(faults) {
    const span = 0.25 * SECOND_TICKS, a = (this.healthy ??= new Machine()), b = (this.hurt ??= new Machine()); if (this.healthyAt !== this.m.tick) { this.healthyAt = this.m.tick; copyMachine(this.m, a); run(a, a.tick + span); } const x = new BrokenMachine(this.net, this.chip.nl, faults, copyMachine(this.m, b)), from = b.tick; x.run(from + span, 160);
    if (b.halted || x.stuck) return 'dead'; if (b.tick - x.rested > 0.03 * SECOND_TICKS) return 'busy'; if (b.tick < from + span) return 'slow'; return a.i32.some((v, i) => v !== b.i32[i]) ? 'changed' : 'same';
  }
}
export { deliver };
