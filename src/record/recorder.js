// Remembers everything the machine did: the starting state, every input with its tick, and a snapshot twice a second.
// Any moment can be rebuilt exactly, because the machine has no other source of change.
import { SECOND_TICKS, BLOCK, BLOCKS, RAM_BLOCKS, applyInput } from '../machine/state.js';
import { run } from '../machine/fast.js';

export const SNAP = SECOND_TICKS / 2;
const WORDS = BLOCK >> 2;

/** Keeps each different 256-byte block once. Blocks are packed: repeated words cost one bit. */
class Store {
  constructor() { this.data = new Uint32Array(1 << 16); this.end = 1; this.at = [0]; this.byHash = new Map(); this.blank = 0; }
  put(w, from) {
    let h = 0x811c9dc5; for (let i = 0; i < WORDS; i++) { h = Math.imul(h ^ w[from + i], 0x01000193); h ^= h >>> 15; } h >>>= 0;
    for (let id = this.byHash.get(h) ?? 0; id; id = this.data[this.at[id] - 1]) if (this.same(id, w, from)) return id;
    if (this.end + WORDS + 4 > this.data.length) { const d = new Uint32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const d = this.data; d[this.end++] = this.byHash.get(h) ?? 0; const at = this.end, id = this.at.push(at) - 1; this.byHash.set(h, id);
    let m0 = 0, m1 = 0, e = at + 2, prev = 0; for (let i = 0; i < WORDS; i++) { const v = w[from + i]; if (v !== prev) { d[e++] = v; if (i < 32) m0 |= 1 << i; else m1 |= 1 << (i - 32); prev = v; } }
    d[at] = m0; d[at + 1] = m1; this.end = e; return id;
  }
  same(id, w, from) {
    const d = this.data, at = this.at[id], m0 = d[at], m1 = d[at + 1]; let e = at + 2, v = 0;
    for (let i = 0; i < WORDS; i++) { if ((i < 32 ? m0 >>> i : m1 >>> (i - 32)) & 1) v = d[e++]; if (v !== w[from + i] >>> 0) return false; } return true;
  }
  get(id, w, from) {
    const d = this.data, at = this.at[id], m0 = d[at], m1 = d[at + 1]; let e = at + 2, v = 0;
    for (let i = 0; i < WORDS; i++) { if ((i < 32 ? m0 >>> i : m1 >>> (i - 32)) & 1) v = d[e++]; w[from + i] = v; }
  }
}

/** Time: an input with tick T arrives before the instruction of tick T. "The state at T" means just before that. */
export class Recorder {
  /** Starts recording at the present state of m. */
  constructor(m) {
    this.m = m; this.line = {}; this.start = m.tick; this.inputs = []; this.snaps = []; this.logs = []; this.store = new Store();
    // for every block: the snapshots in which it changed, and what it held then
    this.when = Array.from({ length: BLOCKS }, () => [0]); this.what = new Array(BLOCKS); const w = words(m);
    for (let b = 0; b < BLOCKS; b++) { this.what[b] = [this.store.put(b < RAM_BLOCKS ? w.ram : w.disk, (b < RAM_BLOCKS ? b : b - RAM_BLOCKS) * WORDS)]; }
    m.dirty.fill(0); this.snaps.push({ tick: m.tick, regs: m.saveRegs(), touched: null, idle: 0, inputs: 0 }); m.idle = 0;
  }
  get end() { return this.m.tick; }
  /** An input reaches the live machine now. sectors: disk contents that arrive together with it. */
  input(word, sectors = null) { this.inputs.push({ tick: this.m.tick, word, sectors }); put(this.m, this.inputs.at(-1)); }
  /** Runs the live machine and takes snapshots on the way. */
  run(until) {
    const m = this.m; while (m.tick < until && !m.halted) { const next = this.start + this.snaps.length * SNAP; run(m, Math.min(until, next)); if (m.tick >= next) this.snap(); }
  }
  snap() {
    const m = this.m, k = this.snaps.length, d32 = new Uint32Array(m.dirty.buffer), touched = new Uint32Array(BLOCKS >> 5), w = words(m); let changed = 0;
    for (let q = 0; q < d32.length; q++) if (d32[q]) for (let b = q * 4; b < q * 4 + 4; b++) if (m.dirty[b]) {
      touched[b >> 5] |= 1 << (b & 31); const ram = b < RAM_BLOCKS, id = this.store.put(ram ? w.ram : w.disk, (ram ? b : b - RAM_BLOCKS) * WORDS); if (id !== this.what[b].at(-1)) { this.what[b].push(id); this.when[b].push(k); changed++; }
    }
    m.dirty.fill(0); this.snaps.push({ tick: m.tick, regs: m.saveRegs(), touched, idle: m.idle, inputs: this.inputs.length, changed }); m.idle = 0;
  }
  /** Bytes used by the recording. */
  size() { return this.store.end * 4 + this.snaps.length * (BLOCKS >> 3) + this.snaps.reduce((n, s) => n + (s.changed || 0) * 16, 0); }
  /** Puts machine s into the state of snapshot k. */
  restore(s, k) {
    const w = words(s), snap = this.snaps[k], had = s.at?.rec === this ? s.at : null; s.at = null;
    for (let b = 0; b < BLOCKS; b++) {
      const when = this.when[b], what = this.what[b]; let i = when.length - 1; while (when[i] > k) i--; const id = what[i];
      if (had && had.ids[b] === id && !s.dirty[b]) continue;
      if (b < RAM_BLOCKS) { this.store.get(id, w.ram, b * WORDS); s.dop.fill(0, b * WORDS, (b + 1) * WORDS); } else this.store.get(id, w.disk, (b - RAM_BLOCKS) * WORDS); if (had) had.ids[b] = id;
    }
    s.at = had ?? { rec: this, ids: Uint32Array.from(this.what, (what, b) => { const when = this.when[b]; let i = when.length - 1; while (when[i] > k) i--; return what[i]; }) };
    s.dirty.fill(0); s.loadRegs(snap.regs); s.log = null;
  }
  before(tick) { return Math.min(this.snaps.length - 1, Math.floor((tick - this.start) / SNAP)); }
  /** Brings machine s to `tick`, just before the inputs of that tick. skip: numbers of inputs to leave out ("what if"). */
  goTo(s, tick, skip = null) {
    const k = this.before(skip ? Math.min(tick, ...[...skip].map((i) => this.inputs[i].tick)) : tick), true_ = s.line === this.line && s.tick <= tick && s.tick >= this.snaps[k].tick;
    if (skip || !true_) this.restore(s, k); this.play(s, tick, skip); s.line = skip ? null : this.line; return s;
  }
  /** Replays from the present state of s, feeding the recorded inputs at their ticks. */
  play(s, tick, skip = null) {
    for (let i = this.firstInput(s.tick); i < this.inputs.length && this.inputs[i].tick < tick; i++) { const e = this.inputs[i]; run(s, e.tick); if (!skip?.has(i)) put(s, e); } run(s, tick);
  }
  /** Number of the first input that arrived at `tick` or later. */
  firstInput(tick) { let lo = 0, hi = this.inputs.length; while (lo < hi) { const q = (lo + hi) >> 1; if (this.inputs[q].tick < tick) lo = q + 1; else hi = q; } return lo; }
  /** All writes to RAM during the piece after snapshot k: byte offset * 4 + log2(size), and ticks since the snapshot. */
  writes(s, k) {
    const end = this.snaps[k + 1]?.tick ?? this.m.tick, had = this.logs.find((l) => l.k === k && l.line === this.line && l.end === end); if (had) return had;
    const from = this.snaps[k].tick, room = end - from - (this.snaps[k + 1]?.idle ?? 0) + 8, log = { k, end, from, line: this.line, n: 0, a: new Int32Array(room), t: new Int32Array(room) };
    this.restore(s, k); s.line = this.line; s.log = log; this.play(s, end); s.log = null; log.a = log.a.slice(0, log.n); log.t = log.t.slice(0, log.n); this.logs.unshift(log); let sum = 0; this.logs = this.logs.filter((l) => (sum += l.n) < 12e6 || l === log); return log;
  }
  /** Tick of the last write to a byte (RAM offset) that happened before `tick`, or -1 when nothing wrote it since the start. */
  lastWrite(s, at, tick) {
    const b = at >> 8; for (let k = this.before(tick - 1); k >= 0; k--) {
      const next = this.snaps[k + 1]; if (next && !(next.touched[b >> 5] >>> (b & 31) & 1)) continue; const { a, t, n, from } = this.writes(s, k); let hi = n;
      if (tick - from <= (t[n - 1] ?? 0)) { let lo = 0; while (lo < hi) { const q = (lo + hi) >> 1; if (t[q] < tick - from) lo = q + 1; else hi = q; } }
      const w4 = at << 2 & ~15, hw = (at & ~1) << 2 | 1, by = at << 2; for (let q = hi - 1; q >= 0; q--) { const v = a[q]; if (v === by || v === hw || v === (w4 | 2)) return from + t[q]; }
    } return -1;
  }
  /** Forgets everything after `tick` and continues the live machine from there. */
  branch(tick) {
    const k = this.before(tick); this.restore(this.m, k); this.m.at = null; this.play(this.m, tick); this.inputs.length = this.firstInput(tick); this.snaps.length = k + 1; this.line = {};
    for (let b = 0; b < BLOCKS; b++) while (this.when[b].at(-1) > k) { this.when[b].pop(); this.what[b].pop(); }
    this.m.idle = 0;
  }
}
const words = (m) => (m.words ??= { ram: new Uint32Array(m.ram.buffer), disk: new Uint32Array(m.disk.buffer) });
function put(m, e) { if (e.sectors) for (const [n, b] of e.sectors) m.writeSector(n, b); applyInput(m, e.word); }
