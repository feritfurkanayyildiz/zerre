// Reference model: one step at a time, written to follow the RISC-V text (RV32IM, Zicsr, M and U mode).
// Slow and plain on purpose. The fast model and the processor are both compared with this one.
import { RAM_BASE } from './state.js';

const mulhu = (a, b) => Number((BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n) | 0;
const mulh = (a, b) => Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b)) >> 32n));
const mulhsu = (a, b) => Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b >>> 0)) >> 32n));
export function mulDiv(f3, a, b) {
  switch (f3) {
    case 0: return Math.imul(a, b);
    case 1: return mulh(a, b);
    case 2: return mulhsu(a, b);
    case 3: return mulhu(a, b);
    case 4: return b === 0 ? -1 : (a / b) | 0;
    case 5: return b === 0 ? -1 : ((a >>> 0) / (b >>> 0)) | 0;
    case 6: return b === 0 ? a : (a % b) | 0;
    default: return b === 0 ? a : ((a >>> 0) % (b >>> 0)) | 0;
  }
}
export function alu(f3, alt, a, b) {
  switch (f3) {
    case 0: return alt ? a - b | 0 : a + b | 0;
    case 1: return a << (b & 31);
    case 2: return a < b ? 1 : 0;
    case 3: return a >>> 0 < b >>> 0 ? 1 : 0;
    case 4: return a ^ b;
    case 5: return alt ? a >> (b & 31) : a >>> (b & 31);
    case 6: return a | b;
    default: return a & b;
  }
}
const branchTaken = (f3, a, b) => {
  switch (f3) {
    case 0: return a === b;
    case 1: return a !== b;
    case 4: return a < b;
    case 5: return a >= b;
    case 6: return a >>> 0 < b >>> 0;
    default: return a >>> 0 >= b >>> 0;
  }
};
/** What the last step did, for traces and comparisons. */
export const last = { pc: 0, word: 0, rd: 0, value: 0, addr: 0, size: 0, store: 0, trap: 0, waited: 0 };

/** Runs one step. `units`, if given, replaces arithmetic (used for broken chips). */
export function step(m, units) {
  last.trap = 0; last.size = 0; last.store = 0; last.rd = 0; last.waited = 0; last.pc = m.pc; last.word = 0; last.value = 0;
  if (m.waiting) {
    if (!(m.mie & m.mip())) { m.tick++; last.waited = 1; return; }
    m.waiting = 0;
  }
  const irq = m.pending();
  if (irq) { last.trap = irq; m.trap(irq, 0); m.tick++; return; }
  const fault = (cause, tval) => { last.trap = cause === 0 ? 16 : cause; last.rd = 0; last.size = 0; last.store = 0; m.trap(cause, tval | 0); m.tick++; };
  const pc = m.pc, x = m.x;
  if (m.region(pc) !== 1) return fault(1, pc);
  const w = m.i32[(pc - RAM_BASE) >>> 2]; last.word = w;
  const op = w & 0x7f, rd = w >>> 7 & 31, f3 = w >>> 12 & 7, f7 = w >>> 25, a = x[w >>> 15 & 31], b = x[w >>> 20 & 31], immI = w >> 20;
  let next = pc + 4 | 0, value = 0, write = rd !== 0;
  const add = units ? units.add : (p, q) => p + q | 0;
  if (units) next = units.next(pc);
  switch (op) {
    case 0x37: value = w & 0xfffff000; break;                                   // lui
    case 0x17: value = add(pc, w & 0xfffff000); break;                           // auipc
    case 0x6f: {                                                                // jal
      const off = (w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe);
      const t = add(pc, off); if (t & 3) return fault(0, t);
      value = next; next = t; break;
    }
    case 0x67: {                                                                // jalr
      if (f3) return fault(2, 0);
      const t = add(a, immI) & ~1; if (t & 3) return fault(0, t);
      value = next; next = t; break;
    }
    case 0x63: {                                                                // branches
      if (f3 === 2 || f3 === 3) return fault(2, 0);
      write = false;
      if (units ? units.branch(f3, a, b) : branchTaken(f3, a, b)) {
        const off = (w >> 31 << 12) | (w << 4 & 0x800) | (w >>> 20 & 0x7e0) | (w >>> 7 & 0x1e);
        const t = add(pc, off); if (t & 3) return fault(0, t);
        next = t;
      }
      break;
    }
    case 0x03: {                                                                // loads
      if (f3 === 3 || f3 > 5) return fault(2, 0);
      const ad = add(a, immI), size = 1 << (f3 & 3);
      if (ad & (size - 1)) return fault(4, ad);
      const r = m.region(ad);
      if (!r || (r === 2 && size !== 4)) return fault(5, ad);
      if (r === 2) value = m.devLoad(ad >>> 0);
      else {
        const i = (ad - RAM_BASE) >>> 0;
        value = f3 === 0 ? m.i8[i] : f3 === 1 ? m.i16[i >> 1] : f3 === 2 ? m.i32[i >> 2] : f3 === 4 ? m.ram[i] : m.u16[i >> 1];
      }
      last.addr = ad; last.size = size; break;
    }
    case 0x23: {                                                                // stores
      if (f3 > 2) return fault(2, 0);
      const ad = add(a, (f7 << 5 | rd) << 20 >> 20), size = 1 << f3;
      if (ad & (size - 1)) return fault(6, ad);
      const r = m.region(ad);
      if (!r || (r === 2 && size !== 4)) return fault(7, ad);
      if (r === 2) m.devStore(ad >>> 0, b);
      else {
        const i = (ad - RAM_BASE) >>> 0;
        if (size === 1) m.ram[i] = b; else if (size === 2) m.i16[i >> 1] = b; else m.i32[i >> 2] = b;
        m.dirty[i >>> 8] = 1; m.dop[i >>> 2] = 0;
      }
      last.addr = ad; last.size = size; last.store = 1; value = b; write = false; break;
    }
    case 0x13: {                                                                // register with constant
      const shift = f3 === 1 || f3 === 5;
      if ((f3 === 1 && f7) || (f3 === 5 && f7 & ~0x20)) return fault(2, 0);
      const alt = f3 === 5 && f7 === 0x20;
      value = (units ? units.alu : alu)(f3, alt, a, shift ? w >>> 20 & 31 : immI); break;
    }
    case 0x33:                                                                  // register with register
      if (f7 === 1) value = (units ? units.mulDiv : mulDiv)(f3, a, b);
      else if (f7 === 0 || (f7 === 0x20 && (f3 === 0 || f3 === 5))) value = (units ? units.alu : alu)(f3, f7 === 0x20, a, b);
      else return fault(2, 0);
      break;
    case 0x0f: write = false; break;                                            // fence: memory is already in order
    case 0x73: {
      if (f3 === 0) {
        if (w === 0x00000073) return fault(m.priv === 3 ? 11 : 8, 0);
        if (w === 0x00100073) return fault(3, pc);
        if (w === 0x30200073 && m.priv === 3) { m.mret(); m.tick++; return; }
        if (w === 0x10500073 && m.priv === 3) { m.waiting = 1; write = false; break; }
        return fault(2, 0);
      }
      if (f3 === 4) return fault(2, 0);
      const n = w >>> 20, old = m.csrRead(n), src = f3 & 4 ? w >>> 15 & 31 : a, wr = (f3 & 3) === 1 || (w >>> 15 & 31) !== 0;
      if (old === undefined || (wr && n >>> 10 === 3)) return fault(2, 0);
      if (wr) m.csrWrite(n, (f3 & 3) === 1 ? src : (f3 & 3) === 2 ? old | src : old & ~src);
      value = old; break;
    }
    default: return fault(2, 0);
  }
  if (write) { x[rd] = value; last.rd = rd; }
  last.value = value; m.pc = next; m.tick++;
}
export function runRef(m, until) { while (m.tick < until && !m.halted) step(m); }
