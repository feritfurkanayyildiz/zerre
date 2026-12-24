// Fast model. Same behaviour as ref.js, different code: a dense switch over operations decoded once per word.
import { RAM_BASE, RAM_SIZE } from './state.js';
import { mulDiv, step } from './ref.js';

const SLOW = 1, NOP = 2, LUI = 3, AUIPC = 4, JAL = 5, JALR = 6, BEQ = 7, BNE = 8, BLT = 9, BGE = 10, BLTU = 11, BGEU = 12, LB = 13, LH = 14, LW = 15,
  LBU = 16, LHU = 17, SB = 18, SH = 19, SW = 20, ADDI = 21, SLTI = 22, SLTIU = 23, XORI = 24, ORI = 25, ANDI = 26, SLLI = 27, SRLI = 28, SRAI = 29,
  ADD = 30, SUB = 31, SLL = 32, SLT = 33, SLTU = 34, XOR = 35, SRL = 36, SRA = 37, OR = 38, AND = 39, MUL = 40, MULDIV = 41;
const BR = [BEQ, BNE, SLOW, SLOW, BLT, BGE, BLTU, BGEU], LD = [LB, LH, LW, SLOW, LBU, LHU, SLOW, SLOW], ST = [SB, SH, SW];
const RI = [ADDI, 0, SLTI, SLTIU, XORI, 0, ORI, ANDI], RR = [ADD, SLL, SLT, SLTU, XOR, SRL, OR, AND];

/** Anything unusual is SLOW and goes through the reference step. */
export function decode(w) {
  const f3 = w >>> 12 & 7, f7 = w >>> 25, rd = w >>> 7 & 31;
  switch (w & 0x7f) {
    case 0x37: return rd ? LUI : NOP;
    case 0x17: return rd ? AUIPC : NOP;
    case 0x6f: return JAL;
    case 0x67: return f3 ? SLOW : JALR;
    case 0x63: return BR[f3];
    case 0x03: return LD[f3];
    case 0x23: return ST[f3] || SLOW;
    case 0x13:
      if (f3 === 1) return f7 ? SLOW : rd ? SLLI : NOP;
      if (f3 === 5) return f7 === 0 ? (rd ? SRLI : NOP) : f7 === 0x20 ? (rd ? SRAI : NOP) : SLOW;
      return rd ? RI[f3] : NOP;
    case 0x33:
      if (f7 === 0) return rd ? RR[f3] : NOP;
      if (f7 === 0x20) return f3 === 0 ? (rd ? SUB : NOP) : f3 === 5 ? (rd ? SRA : NOP) : SLOW;
      if (f7 === 1) return rd ? (f3 === 0 ? MUL : MULDIV) : NOP;
      return SLOW;
    case 0x0f: return NOP;
    default: return SLOW;
  }
}

/** Runs until the tick counter reaches `until` (inputs only arrive between calls). */
export function run(m, until) {
  const { x, i32, i16, u16, i8, ram, dop, dirty, log } = m;
  while (m.tick < until && !m.halted) {
    if (m.waiting) {
      if (!(m.mie & m.mip())) {
        const t = m.mie & 0x80 && m.mtimecmp > m.tick ? Math.min(m.mtimecmp, until) : until;
        const to = Math.max(t, m.tick + 1); m.idle += to - m.tick; m.tick = to; continue;
      }
      m.waiting = 0;
    }
    if (m.pending()) { step(m); continue; }
    // No interrupt can arrive before `stop`, unless a SLOW instruction changes something; those end the inner loop.
    let stop = until;
    if (m.mie & 0x80 && (m.priv === 0 || m.mstatus & 8) && m.mtimecmp < stop) stop = m.mtimecmp;
    const lim = Math.min(stop - m.tick, 0x3fffffff), base = m.tick;
    let lo = RAM_BASE | 0, span = RAM_SIZE;
    if (m.priv === 0) {
      const end = Math.min(m.pmp1, RAM_SIZE >> 12); lo = (RAM_BASE | 0) + (m.pmp0 << 12) | 0; span = Math.max(0, end - m.pmp0) << 12;
    }
    let pc = m.pc | 0, n = 0;
    inner: while (n < lim) {
      if ((pc - lo) >>> 0 >= span) break;
      const wi = (pc & 0x7fffff) >>> 2, w = i32[wi];
      let op = dop[wi]; if (op === 0) op = dop[wi] = decode(w);
      switch (op) {
        case SLOW: break inner;
        case NOP: pc = pc + 4 | 0; break;
        case LUI: x[w >>> 7 & 31] = w & 0xfffff000; pc = pc + 4 | 0; break;
        case AUIPC: x[w >>> 7 & 31] = pc + (w & 0xfffff000); pc = pc + 4 | 0; break;
        case JAL: {
          const t = pc + ((w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe)) | 0, rd = w >>> 7 & 31;
          if (t & 3) break inner;
          if (rd) x[rd] = pc + 4; pc = t; break;
        }
        case JALR: {
          const t = x[w >>> 15 & 31] + (w >> 20) & ~1, rd = w >>> 7 & 31;
          if (t & 3) break inner;
          if (rd) x[rd] = pc + 4; pc = t; break;
        }
        case BEQ: case BNE: case BLT: case BGE: case BLTU: case BGEU: {
          const a = x[w >>> 15 & 31], b = x[w >>> 20 & 31];
          const t = op === BEQ ? a === b : op === BNE ? a !== b : op === BLT ? a < b : op === BGE ? a >= b : op === BLTU ? a >>> 0 < b >>> 0 : a >>> 0 >= b >>> 0;
          if (t) {
            const to = pc + ((w >> 31 << 12) | (w << 4 & 0x800) | (w >>> 20 & 0x7e0) | (w >>> 7 & 0x1e)) | 0;
            if (to & 3) break inner;
            pc = to;
          } else pc = pc + 4 | 0;
          break;
        }
        case LW: {
          const ad = x[w >>> 15 & 31] + (w >> 20) | 0;
          if ((ad - lo) >>> 0 >= span || ad & 3) break inner;
          const rd = w >>> 7 & 31; if (rd) x[rd] = i32[(ad & 0x7fffff) >>> 2]; pc = pc + 4 | 0; break;
        }
        case LBU: {
          const ad = x[w >>> 15 & 31] + (w >> 20) | 0;
          if ((ad - lo) >>> 0 >= span) break inner;
          const rd = w >>> 7 & 31; if (rd) x[rd] = ram[ad & 0x7fffff]; pc = pc + 4 | 0; break;
        }
        case LB: {
          const ad = x[w >>> 15 & 31] + (w >> 20) | 0;
          if ((ad - lo) >>> 0 >= span) break inner;
          const rd = w >>> 7 & 31; if (rd) x[rd] = i8[ad & 0x7fffff]; pc = pc + 4 | 0; break;
        }
        case LH: case LHU: {
          const ad = x[w >>> 15 & 31] + (w >> 20) | 0;
          if ((ad - lo) >>> 0 >= span || ad & 1) break inner;
          const rd = w >>> 7 & 31, i = (ad & 0x7fffff) >>> 1; if (rd) x[rd] = op === LH ? i16[i] : u16[i]; pc = pc + 4 | 0; break;
        }
        case SW: {
          const ad = x[w >>> 15 & 31] + (w >> 25 << 5 | w >>> 7 & 31) | 0;
          if ((ad - lo) >>> 0 >= span || ad & 3) break inner;
          const i = (ad & 0x7fffff) >>> 2; i32[i] = x[w >>> 20 & 31]; dop[i] = 0; dirty[i >>> 6] = 1;
          if (log !== null) { log.a[log.n] = i << 4 | 2; log.t[log.n++] = base + n - log.from; }
          pc = pc + 4 | 0; break;
        }
        case SB: {
          const ad = x[w >>> 15 & 31] + (w >> 25 << 5 | w >>> 7 & 31) | 0;
          if ((ad - lo) >>> 0 >= span) break inner;
          const i = ad & 0x7fffff; ram[i] = x[w >>> 20 & 31]; dop[i >>> 2] = 0; dirty[i >>> 8] = 1;
          if (log !== null) { log.a[log.n] = i << 2; log.t[log.n++] = base + n - log.from; }
          pc = pc + 4 | 0; break;
        }
        case SH: {
          const ad = x[w >>> 15 & 31] + (w >> 25 << 5 | w >>> 7 & 31) | 0;
          if ((ad - lo) >>> 0 >= span || ad & 1) break inner;
          const i = ad & 0x7fffff; i16[i >>> 1] = x[w >>> 20 & 31]; dop[i >>> 2] = 0; dirty[i >>> 8] = 1;
          if (log !== null) { log.a[log.n] = i << 2 | 1; log.t[log.n++] = base + n - log.from; }
          pc = pc + 4 | 0; break;
        }
        case ADDI: x[w >>> 7 & 31] = x[w >>> 15 & 31] + (w >> 20); pc = pc + 4 | 0; break;
        case SLTI: x[w >>> 7 & 31] = x[w >>> 15 & 31] < w >> 20 ? 1 : 0; pc = pc + 4 | 0; break;
        case SLTIU: x[w >>> 7 & 31] = x[w >>> 15 & 31] >>> 0 < w >> 20 >>> 0 ? 1 : 0; pc = pc + 4 | 0; break;
        case XORI: x[w >>> 7 & 31] = x[w >>> 15 & 31] ^ w >> 20; pc = pc + 4 | 0; break;
        case ORI: x[w >>> 7 & 31] = x[w >>> 15 & 31] | w >> 20; pc = pc + 4 | 0; break;
        case ANDI: x[w >>> 7 & 31] = x[w >>> 15 & 31] & w >> 20; pc = pc + 4 | 0; break;
        case SLLI: x[w >>> 7 & 31] = x[w >>> 15 & 31] << (w >>> 20 & 31); pc = pc + 4 | 0; break;
        case SRLI: x[w >>> 7 & 31] = x[w >>> 15 & 31] >>> (w >>> 20 & 31); pc = pc + 4 | 0; break;
        case SRAI: x[w >>> 7 & 31] = x[w >>> 15 & 31] >> (w >>> 20 & 31); pc = pc + 4 | 0; break;
        case ADD: x[w >>> 7 & 31] = x[w >>> 15 & 31] + x[w >>> 20 & 31]; pc = pc + 4 | 0; break;
        case SUB: x[w >>> 7 & 31] = x[w >>> 15 & 31] - x[w >>> 20 & 31]; pc = pc + 4 | 0; break;
        case SLL: x[w >>> 7 & 31] = x[w >>> 15 & 31] << (x[w >>> 20 & 31] & 31); pc = pc + 4 | 0; break;
        case SLT: x[w >>> 7 & 31] = x[w >>> 15 & 31] < x[w >>> 20 & 31] ? 1 : 0; pc = pc + 4 | 0; break;
        case SLTU: x[w >>> 7 & 31] = x[w >>> 15 & 31] >>> 0 < x[w >>> 20 & 31] >>> 0 ? 1 : 0; pc = pc + 4 | 0; break;
        case XOR: x[w >>> 7 & 31] = x[w >>> 15 & 31] ^ x[w >>> 20 & 31]; pc = pc + 4 | 0; break;
        case SRL: x[w >>> 7 & 31] = x[w >>> 15 & 31] >>> (x[w >>> 20 & 31] & 31); pc = pc + 4 | 0; break;
        case SRA: x[w >>> 7 & 31] = x[w >>> 15 & 31] >> (x[w >>> 20 & 31] & 31); pc = pc + 4 | 0; break;
        case OR: x[w >>> 7 & 31] = x[w >>> 15 & 31] | x[w >>> 20 & 31]; pc = pc + 4 | 0; break;
        case AND: x[w >>> 7 & 31] = x[w >>> 15 & 31] & x[w >>> 20 & 31]; pc = pc + 4 | 0; break;
        case MUL: x[w >>> 7 & 31] = Math.imul(x[w >>> 15 & 31], x[w >>> 20 & 31]); pc = pc + 4 | 0; break;
        case MULDIV: x[w >>> 7 & 31] = mulDiv(w >>> 12 & 7, x[w >>> 15 & 31], x[w >>> 20 & 31]); pc = pc + 4 | 0; break;
      }
      n++;
    }
    m.pc = pc; m.tick = base + n;
    if (n < lim) step(m);
  }
}
