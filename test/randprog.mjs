// Random machine programs that stay mostly inside a small memory window, with traps, modes and devices mixed in.
import { encR, encI, encS, encB, encU, encJ } from '../src/machine/asm.js';
import { RAM_BASE } from '../src/machine/state.js';
const CSRS = [0x300, 0x304, 0x305, 0x340, 0x341, 0x342, 0x343, 0x344, 0x3b0, 0x3b1, 0xc00, 0xc80, 0x301, 0x7c0];
export function randomWord(r, i, len) {
  const reg = () => (r.chance(0.1) ? 0 : r.range(5, 15)), k = r.int(100);
  if (k < 28) { const f3 = r.int(8); return encR((f3 === 0 || f3 === 5) && r.chance(0.5) ? 32 : 0, reg(), reg(), f3, reg(), 0x33); }
  if (k < 38) return encR(1, reg(), reg(), r.int(8), reg(), 0x33);
  if (k < 56) { const f3 = r.int(8); return f3 === 1 || f3 === 5 ? encR(f3 === 5 && r.chance(0.5) ? 32 : 0, r.int(32), reg(), f3, reg(), 0x13) : encI(r.int(4096), reg(), f3, reg(), 0x13); }
  if (k < 66) { const s = r.pick([0, 1, 2, 4, 5]), al = r.chance(0.97) ? ~((1 << (s & 3)) - 1) : ~0; return encI((r.int(1024) & al) + 1024, r.chance(0.97) ? 3 : reg(), s, reg(), 0x03); }
  if (k < 76) { const s = r.int(3), al = r.chance(0.97) ? ~((1 << s) - 1) : ~0; return encS((r.int(1024) & al) + 1024, reg(), r.chance(0.97) ? 3 : reg(), s); }
  if (k < 86) return encB(4 * r.range(1, 6), reg(), reg(), r.pick([0, 1, 4, 5, 6, 7]));
  if (k < 88) return encJ(4 * r.range(1, 5), reg());
  if (k < 91) return encU(r.u32(), reg(), r.chance(0.5) ? 0x37 : 0x17);
  if (k < 95) return encI(r.pick(CSRS), r.chance(0.5) ? 0 : reg(), r.pick([1, 2, 3, 5, 6, 7]), reg(), 0x73);
  if (k < 96) return r.pick([0x73, 0x100073, 0x30200073, 0x10500073]);
  if (k < 97) return r.u32() | 0;
  if (k < 98) return encB(-4 * r.range(1, Math.max(1, Math.min(i, 8))), reg(), reg(), 1);
  return encI(r.int(4096), reg(), 0, reg(), 0x13);
}
/** Fills memory: a trap handler that skips the failing instruction, then random code, then a jump back. */
export function setupRandom(m, r, len = 200) {
  const H = [encI(0x341, 29, 1, 30, 0x73), encI(4, 30, 0, 30, 0x13), encI(0x341, 30, 1, 0, 0x73), encI(0x340, 0, 2, 29, 0x73), 0x30200073];
  const w = m.i32; w.fill(0, 0, 4096);
  H.forEach((v, i) => { w[16 + i] = v; });
  for (let i = 0; i < len; i++) w[64 + i] = randomWord(r, i, len);
  w[64 + len] = encJ(-4 * len, 0);
  for (let i = 1024; i < 2048; i++) w[i] = r.u32();
  m.dop.fill(0, 0, 4096);
  const x = m.x; for (let i = 1; i < 32; i++) x[i] = r.chance(0.3) ? r.pick([0, 1, -1, 0x7fffffff, -0x80000000]) : r.u32();
  x[3] = RAM_BASE + 4096 - 1024 | 0; x[29] = 0;
  m.pc = RAM_BASE + 256 | 0; m.priv = 3; m.waiting = 0; m.tick = r.int(1000); m.mstatus = r.chance(0.5) ? 0x88 : 0; m.mie = r.chance(0.5) ? 0x880 : 0;
  m.mtvec = RAM_BASE + 64 | 0; m.mscratch = 0; m.mepc = RAM_BASE + 256 | 0; m.mcause = 0; m.mtval = 0; m.pmp0 = 0; m.pmp1 = r.chance(0.8) ? 2 : 1;
  m.mtimecmp = m.tick + r.int(2000); m.inq = r.chance(0.3) ? [r.u32() | 0] : []; m.fb = RAM_BASE | 0; m.diskSector = 0; m.sound.fill(0); m.out = ''; m.halted = 0;
}
const KEYS = ['pc', 'priv', 'waiting', 'tick', 'mstatus', 'mie', 'mtvec', 'mscratch', 'mepc', 'mcause', 'mtval', 'pmp0', 'pmp1', 'mtimecmp', 'halted'];
export function diffState(a, b, words = 4096) {
  for (const k of KEYS) if (a[k] !== b[k]) return `${k}: ${a[k]} / ${b[k]}`;
  for (let i = 0; i < 32; i++) if (a.x[i] !== b.x[i]) return `x${i}: ${a.x[i]} / ${b.x[i]}`;
  for (let i = 0; i < words; i++) if (a.i32[i] !== b.i32[i]) return `ram[${i * 4}]: ${a.i32[i]} / ${b.i32[i]}`;
  return '';
}
