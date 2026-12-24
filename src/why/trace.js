// Everything the processor did in a short stretch of time, one row per instruction.
import { RAM_BASE } from '../machine/state.js';
import { step, last } from '../machine/ref.js';
import { applyInput } from '../machine/state.js';
export const ROWS = 420000;
const HAS_RD = new Set([0x37, 0x17, 0x6f, 0x67, 0x03, 0x13, 0x33, 0x73]);

export class Trace {
  /** Traces from tick a up to (not including) tick b. If there are too many rows only the last ones stay. */
  constructor(rec, s, a, b) {
    rec.goTo(s, a); s.line = null; const cap = Math.min(ROWS, b - a); this.cap = cap; this.rec = rec;
    const T = (this.t = new Float64Array(cap)), P = (this.pcs = new Int32Array(cap)), W = (this.words = new Int32Array(cap)), V = (this.vals = new Int32Array(cap)), A = (this.addrs = new Int32Array(cap)), R = (this.rds = new Uint8Array(cap)), K = (this.kinds = new Uint8Array(cap));
    let n = 0, i = rec.firstInput(a); const ins = rec.inputs; let nextIn = i < ins.length ? ins[i].tick : Infinity; this.regs0 = s.x.slice();
    while (s.tick < b && !s.halted) {
      while (s.tick >= nextIn) { const e = ins[i++]; if (e.sectors) for (const [q, d] of e.sectors) s.writeSector(q, d); applyInput(s, e.word); nextIn = i < ins.length ? ins[i].tick : Infinity; }
      if (s.waiting && !(s.mie & s.mip())) { s.tick = Math.max(s.tick + 1, Math.min(s.mie & 0x80 && s.mtimecmp > s.tick ? s.mtimecmp : b, b, nextIn)); continue; }
      const k = n++ % cap; T[k] = s.tick; step(s); P[k] = last.pc; W[k] = last.word; V[k] = last.value; A[k] = last.addr; R[k] = last.rd;
      K[k] = last.trap ? 16 : last.size ? last.size | (last.store ? 8 : 0) : 0; // 16 = the row entered the kernel, 8 = store, low bits = size
    }
    this.n = n; this.first = Math.max(0, n - cap); this.from = this.first ? T[this.first % cap] : a; this.to = b;
  }
  tick(r) { return this.t[r % this.cap]; } pc(r) { return this.pcs[r % this.cap]; } word(r) { return this.words[r % this.cap]; } val(r) { return this.vals[r % this.cap]; } addr(r) { return this.addrs[r % this.cap]; } rd(r) { return this.rds[r % this.cap]; } kind(r) { return this.kinds[r % this.cap]; }
  row(tick) { let lo = this.first, hi = this.n - 1; while (lo < hi) { const q = (lo + hi + 1) >> 1; if (this.tick(q) <= tick) lo = q; else hi = q - 1; } return lo; }
  /** Last row before r that wrote register x, or -1. */
  regBefore(x, r) { const { rds, cap, first } = this; for (let q = r - 1; q >= first; q--) if (rds[q % cap] === x) return q; return -1; }
  /** Last row before r that stored to the byte at address a, or -1. */
  memBefore(a, r) { const { kinds, addrs, cap, first } = this; for (let q = r - 1; q >= first; q--) { const k = kinds[q % cap]; if (k & 8) { const d = a - addrs[q % cap] | 0; if (d >= 0 && d < (k & 7)) return q; } } return -1; }
}
void RAM_BASE; void HAS_RD;
