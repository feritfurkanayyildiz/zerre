// Encoders, a small assembler for the few hand-written pieces, and a disassembler for reading machine code.
export const REG = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7',
  's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'];
const regNo = (s) => { const i = REG.indexOf(s); if (i >= 0) return i; const m = /^x(\d+)$/.exec(s); if (m && +m[1] < 32) return +m[1]; if (s === 'fp') return 8; throw new Error('register ' + s); };

export const encR = (f7, rs2, rs1, f3, rd, op) => (f7 << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | rd << 7 | op) | 0;
export const encI = (imm, rs1, f3, rd, op) => (imm << 20 | rs1 << 15 | f3 << 12 | rd << 7 | op) | 0;
export const encS = (imm, rs2, rs1, f3) => ((imm >> 5 & 127) << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | (imm & 31) << 7 | 0x23) | 0;
export const encB = (imm, rs2, rs1, f3) => ((imm >> 12 & 1) << 31 | (imm >> 5 & 63) << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | (imm >> 1 & 15) << 8 | (imm >> 11 & 1) << 7 | 0x63) | 0;
export const encU = (imm, rd, op) => ((imm & 0xfffff000) | rd << 7 | op) | 0;
export const encJ = (imm, rd) => ((imm >> 20 & 1) << 31 | (imm >> 1 & 1023) << 21 | (imm >> 11 & 1) << 20 | (imm >> 12 & 255) << 12 | rd << 7 | 0x6f) | 0;

export const R_OPS = { add: [0, 0], sub: [32, 0], sll: [0, 1], slt: [0, 2], sltu: [0, 3], xor: [0, 4], srl: [0, 5], sra: [32, 5], or: [0, 6], and: [0, 7],
  mul: [1, 0], mulh: [1, 1], mulhsu: [1, 2], mulhu: [1, 3], div: [1, 4], divu: [1, 5], rem: [1, 6], remu: [1, 7] };
export const I_OPS = { addi: 0, slti: 2, sltiu: 3, xori: 4, ori: 6, andi: 7 };
export const SH_OPS = { slli: [0, 1], srli: [0, 5], srai: [32, 5] };
export const L_OPS = { lb: 0, lh: 1, lw: 2, lbu: 4, lhu: 5 };
export const S_OPS = { sb: 0, sh: 1, sw: 2 };
export const B_OPS = { beq: 0, bne: 1, blt: 4, bge: 5, bltu: 6, bgeu: 7 };
const C_OPS = { csrrw: 1, csrrs: 2, csrrc: 3, csrrwi: 5, csrrsi: 6, csrrci: 7 };
export const CSR = { mstatus: 0x300, misa: 0x301, mie: 0x304, mtvec: 0x305, mscratch: 0x340, mepc: 0x341, mcause: 0x342, mtval: 0x343, mip: 0x344,
  pmpcfg0: 0x3a0, pmpaddr0: 0x3b0, pmpaddr1: 0x3b1, cycle: 0xc00, time: 0xc01, instret: 0xc02, cycleh: 0xc80, timeh: 0xc81, instreth: 0xc82 };
const FIXED = { ecall: 0x73, ebreak: 0x100073, mret: 0x30200073, wfi: 0x10500073, fence: 0x0ff0000f, nop: 0x13, ret: 0x8067 };
/** The two words that load any constant. */
export const splitImm = (v) => { const hi = (v + 0x800) & 0xfffff000; return [hi, v - hi | 0]; };

/** Two-pass assembler. Returns { words, labels }; labels are byte offsets from the start. */
export function assemble(text, org = 0) {
  const items = [], labels = {};
  let at = 0;
  for (let line of text.split('\n')) {
    line = line.replace(/[#;].*$/, '').trim();
    for (let m; (m = /^([A-Za-z_.][\w.]*):\s*/.exec(line));) { labels[m[1]] = at; line = line.slice(m[0].length); }
    if (!line) continue;
    const [, op, rest] = /^(\S+)\s*(.*)$/.exec(line), args = rest ? rest.split(',').map((s) => s.trim()) : [];
    let size = 4;
    if (op === '.space') size = Number(args[0]);
    else if (op === '.word') size = 4 * args.length;
    else if (op === 'la') size = 8;
    else if (op === 'li') { const v = Number(args[1]) | 0; size = v >= -2048 && v < 2048 || !(v & 0xfff) ? 4 : 8; }
    items.push({ op, args, at }); at += size;
  }
  const words = new Int32Array(at >> 2);
  const value = (s) => (s in labels ? labels[s] + org : Number(s));
  const rel = (s, pc) => (s in labels ? labels[s] - pc : Number(s));
  for (const { op, args: q, at: pc } of items) {
    const put = (w, i = 0) => { words[(pc >> 2) + i] = w; }, r = (i) => regNo(q[i]);
    const mem = (s) => { const m = /^(.*)\((\w+)\)$/.exec(s); return [Number(m[1] || 0), regNo(m[2])]; };
    if (op in FIXED) put(FIXED[op]);
    else if (op in R_OPS) put(encR(R_OPS[op][0], r(2), r(1), R_OPS[op][1], r(0), 0x33));
    else if (op in I_OPS) put(encI(Number(q[2]), r(1), I_OPS[op], r(0), 0x13));
    else if (op in SH_OPS) put(encR(SH_OPS[op][0], Number(q[2]), r(1), SH_OPS[op][1], r(0), 0x13));
    else if (op in L_OPS) { const [o, b] = mem(q[1]); put(encI(o, b, L_OPS[op], r(0), 0x03)); }
    else if (op in S_OPS) { const [o, b] = mem(q[1]); put(encS(o, r(0), b, S_OPS[op])); }
    else if (op in B_OPS) put(encB(rel(q[2], pc), r(1), r(0), B_OPS[op]));
    else if (op === 'beqz') put(encB(rel(q[1], pc), 0, r(0), 0));
    else if (op === 'bnez') put(encB(rel(q[1], pc), 0, r(0), 1));
    else if (op === 'bltz') put(encB(rel(q[1], pc), 0, r(0), 4));
    else if (op === 'lui' || op === 'auipc') put(encU(Number(q[1]) << 12, r(0), op === 'lui' ? 0x37 : 0x17));
    else if (op === 'jal') put(q.length > 1 ? encJ(rel(q[1], pc), r(0)) : encJ(rel(q[0], pc), 1));
    else if (op === 'jalr') { const [o, b] = mem(q[1]); put(encI(o, b, 0, r(0), 0x67)); }
    else if (op === 'j') put(encJ(rel(q[0], pc), 0));
    else if (op === 'jr') put(encI(0, r(0), 0, 0, 0x67));
    else if (op === 'call') put(encJ(rel(q[0], pc), 1));
    else if (op === 'mv') put(encI(0, r(1), 0, r(0), 0x13));
    else if (op === 'li') {
      const v = Number(q[1]) | 0, [hi, lo] = splitImm(v);
      if (v >= -2048 && v < 2048) put(encI(v, 0, 0, r(0), 0x13)); else { put(encU(hi, r(0), 0x37)); if (v & 0xfff) put(encI(lo, r(0), 0, r(0), 0x13), 1); }
    } else if (op === 'la') { const [hi, lo] = splitImm(rel(q[1], pc)); put(encU(hi, r(0), 0x17)); put(encI(lo, r(0), 0, r(0), 0x13), 1); }
    else if (op in C_OPS) put(encI(CSR[q[1]] ?? Number(q[1]), C_OPS[op] > 4 ? Number(q[2]) : r(2), C_OPS[op], r(0), 0x73));
    else if (op === 'csrr') put(encI(CSR[q[1]] ?? Number(q[1]), 0, 2, r(0), 0x73));
    else if (op === 'csrw') put(encI(CSR[q[0]] ?? Number(q[0]), r(1), 1, 0, 0x73));
    else if (op === '.word') q.forEach((s, i) => put(value(s) | 0, i));
    else if (op !== '.space') throw new Error('unknown instruction ' + op);
  }
  return { words, labels };
}

const find = (table, f) => Object.keys(table).find((k) => f(table[k]));
/** Readable form of one instruction. */
export function disasm(w, pc = 0, name = (a) => '0x' + (a >>> 0).toString(16)) {
  const rd = REG[w >>> 7 & 31], a = REG[w >>> 15 & 31], b = REG[w >>> 20 & 31], f3 = w >>> 12 & 7, f7 = w >>> 25, imm = w >> 20;
  const fixed = find(FIXED, (v) => (v | 0) === w); if (fixed) return fixed;
  switch (w & 0x7f) {
    case 0x37: return `lui ${rd}, 0x${(w >>> 12).toString(16)}`;
    case 0x17: return `auipc ${rd}, 0x${(w >>> 12).toString(16)}`;
    case 0x6f: { const t = name(pc + ((w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe))); return rd === 'zero' ? `j ${t}` : rd === 'ra' ? `call ${t}` : `jal ${rd}, ${t}`; }
    case 0x67: return rd === 'zero' && !imm ? `jr ${a}` : `jalr ${rd}, ${imm}(${a})`;
    case 0x63: return `${find(B_OPS, (v) => v === f3) || '?'} ${a}, ${b}, ${name(pc + ((w >> 31 << 12) | (w << 4 & 0x800) | (w >>> 20 & 0x7e0) | (w >>> 7 & 0x1e)))}`;
    case 0x03: return `${find(L_OPS, (v) => v === f3) || '?'} ${rd}, ${imm}(${a})`;
    case 0x23: return `${find(S_OPS, (v) => v === f3) || '?'} ${b}, ${w >> 25 << 5 | w >>> 7 & 31}(${a})`;
    case 0x13:
      if (f3 === 1 || f3 === 5) return `${find(SH_OPS, (v) => v[0] === f7 && v[1] === f3) || '?'} ${rd}, ${a}, ${w >>> 20 & 31}`;
      if (f3 === 0 && a === 'zero') return `li ${rd}, ${imm}`;
      if (f3 === 0 && imm === 0) return `mv ${rd}, ${a}`;
      return `${find(I_OPS, (v) => v === f3)} ${rd}, ${a}, ${imm}`;
    case 0x33: return `${find(R_OPS, (v) => v[0] === f7 && v[1] === f3) || '?'} ${rd}, ${a}, ${b}`;
    case 0x73: return `${find(C_OPS, (v) => v === f3) || 'system'} ${rd}, ${find(CSR, (v) => v === w >>> 20) || '0x' + (w >>> 20).toString(16)}, ${f3 & 4 ? w >>> 15 & 31 : a}`;
    default: return `.word 0x${(w >>> 0).toString(16)}`;
  }
}
