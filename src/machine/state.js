// The complete state of the computer: everything that has to be saved to come back to a moment.
// Time is counted in ticks. One step (an instruction or a trap entry) is one tick; waiting also counts ticks.
export const RAM_BASE = 0x80000000, RAM_SIZE = 8 << 20, RAM_PAGES = RAM_SIZE >> 12;
export const DISK_SIZE = 4 << 20, DISK_PAGES = DISK_SIZE >> 12;
/** Changes are tracked in blocks of 256 bytes: first all of RAM, then the whole disk. */
export const BLOCK = 256, RAM_BLOCKS = RAM_SIZE >> 8, DISK_BLOCKS = DISK_SIZE >> 8, BLOCKS = RAM_BLOCKS + DISK_BLOCKS;
export const FRAME_TICKS = 250000, SECOND_TICKS = 15000000;
export const SCREEN_W = 480, SCREEN_H = 270;
export const DEV = { console: 0x10000000, timer: 0x10001000, input: 0x10002000, screen: 0x10003000, disk: 0x10004000, sound: 0x10005000 };
export const IRQ_TIMER = 0x80, IRQ_INPUT = 0x800;
const NEVER = 2 ** 48 - 1;

export class Machine {
  constructor() {
    this.x = new Int32Array(32);
    this.pc = RAM_BASE | 0; this.priv = 3; this.waiting = 0; this.tick = 0;
    this.mstatus = 0; this.mie = 0; this.mtvec = 0; this.mscratch = 0; this.mepc = 0; this.mcause = 0; this.mtval = 0;
    this.pmp0 = 0; this.pmp1 = 0;           // page numbers inside the RAM window (12 bits each)
    this.mtimecmp = NEVER;
    this.fb = RAM_BASE | 0; this.bootTime = 0;
    this.sound = new Int32Array(16);
    this.inq = []; this.diskSector = 0; this.diskWin = new Uint8Array(512);
    this.setRam(new ArrayBuffer(RAM_SIZE)); this.disk = new Uint8Array(DISK_SIZE);
    this.dirty = new Uint8Array(BLOCKS);
    this.dop = new Uint8Array(RAM_SIZE >> 2); // decoded operation per word, 0 = not decoded yet (cache, not state)
    this.idle = 0;                             // ticks spent waiting (a measurement, not state)
    this.log = null;                           // while set, the fast model writes down every store here
    this.asked = 0; this.out = ''; this.halted = 0;
  }
  setRam(buf) {
    this.ram = new Uint8Array(buf); this.i8 = new Int8Array(buf); this.i16 = new Int16Array(buf);
    this.u16 = new Uint16Array(buf); this.i32 = new Int32Array(buf);
  }
  mip() { return (this.tick >= this.mtimecmp ? IRQ_TIMER : 0) | (this.inq.length ? IRQ_INPUT : 0); }
  /** Cause of the interrupt to take now, or 0. */
  pending() {
    const p = this.mie & this.mip();
    if (!p || !(this.priv === 0 || this.mstatus & 8)) return 0;
    return p & IRQ_INPUT ? 0x8000000b | 0 : 0x80000007 | 0;
  }
  trap(cause, tval) {
    this.mepc = this.pc; this.mcause = cause; this.mtval = tval;
    this.mstatus = (this.priv === 3 ? 0x1800 : 0) | (this.mstatus & 8 ? 0x80 : 0);
    this.priv = 3; this.pc = this.mtvec;
  }
  mret() {
    this.priv = this.mstatus & 0x1800 ? 3 : 0;
    this.mstatus = (this.mstatus & 0x80 ? 8 : 0) | 0x80;
    this.pc = this.mepc;
  }
  /** Reads a control register; undefined when it does not exist or is not allowed. */
  csrRead(n) {
    if (this.priv !== 3 && (n & 0x300) !== 0) return undefined;
    switch (n) {
      case 0x300: return this.mstatus;
      case 0x301: return 0x40101100;
      case 0x304: return this.mie;
      case 0x305: return this.mtvec;
      case 0x340: return this.mscratch;
      case 0x341: return this.mepc;
      case 0x342: return this.mcause;
      case 0x343: return this.mtval;
      case 0x344: return this.mip();
      case 0x3a0: return 0x0f00;
      case 0x3b0: return this.pmp0 << 10 | 0x20000000;
      case 0x3b1: return this.pmp1 << 10 | 0x20000000;
      case 0xc00: case 0xc01: case 0xc02: return this.tick | 0;
      case 0xc80: case 0xc81: case 0xc82: return Math.floor(this.tick / 4294967296) & 0xffff;
      default: return undefined;
    }
  }
  csrWrite(n, v) {
    switch (n) {
      case 0x300: this.mstatus = (v & 0x88) | ((v & 0x1800) === 0x1800 ? 0x1800 : 0); break;
      case 0x304: this.mie = v & 0x880; break;
      case 0x305: this.mtvec = v & ~3; break;
      case 0x340: this.mscratch = v | 0; break;
      case 0x341: this.mepc = v & ~3; break;
      case 0x342: this.mcause = v & 0x8000000f; break;
      case 0x343: this.mtval = v | 0; break;
      case 0x3b0: this.pmp0 = v >>> 10 & 0xfff; break;
      case 0x3b1: this.pmp1 = v >>> 10 & 0xfff; break;
    }
  }
  /** Is this byte address allowed for the current mode? Returns 1 for RAM, 2 for a device, 0 for a fault. */
  region(a) {
    a >>>= 0;
    if (a - RAM_BASE >= 0 && a - RAM_BASE < RAM_SIZE) {
      if (this.priv === 3) return 1;
      const page = (a - RAM_BASE) >>> 12;
      return page >= this.pmp0 && page < this.pmp1 ? 1 : 0;
    }
    return this.priv === 3 && a >= 0x10000000 && a < 0x10008000 ? 2 : 0;
  }
  /** The outside hands a disk sector in (between two instructions). */
  writeSector(n, bytes) { this.disk.set(bytes, n << 9); this.dirty.fill(1, RAM_BLOCKS + n * 2, RAM_BLOCKS + n * 2 + 2); }
  devLoad(a) {
    const off = a & 0xfff;
    switch (a & 0xfffff000) {
      case DEV.timer:
        if (off === 0) return this.tick | 0;
        if (off === 4) return Math.floor(this.tick / 4294967296) & 0xffff;
        if (off === 8) return this.mtimecmp | 0;
        if (off === 12) return Math.floor(this.mtimecmp / 4294967296) & 0xffff;
        return 0;
      case DEV.input:
        if (off === 0) return this.inq.length ? this.inq.shift() : 0;
        return off === 4 ? this.inq.length : 0;
      case DEV.screen: return off === 0 ? this.fb : off === 4 ? this.bootTime : 0;
      case DEV.disk:
        if (off === 0) return this.diskSector;
        if (off === 8) return DISK_SIZE >> 9;
        if (off >= 512 && off < 1024) { const w = this.diskWin, i = off - 512; return w[i] | w[i + 1] << 8 | w[i + 2] << 16 | w[i + 3] << 24; }
        return 0;
      case DEV.sound: return off < 64 ? this.sound[off >> 2] : 0;
      default: return 0;
    }
  }
  devStore(a, v) {
    const off = a & 0xfff;
    switch (a & 0xfffff000) {
      case DEV.console: if (off === 0) this.out += String.fromCharCode(v & 255); else if (off === 4) this.halted = v | 1; else if (off === 8) this.asked = v; break;
      case DEV.timer: {
        const lo = this.mtimecmp % 4294967296, hi = Math.floor(this.mtimecmp / 4294967296);
        if (off === 8) this.mtimecmp = hi * 4294967296 + (v >>> 0);
        if (off === 12) this.mtimecmp = (v & 0xffff) * 4294967296 + lo;
        break;
      }
      case DEV.screen: if (off === 0) this.fb = v & ~3; break;
      case DEV.disk:
        if (off === 0) this.diskSector = (v >>> 0) % (DISK_SIZE >> 9);
        else if (off === 4) {
          const at = this.diskSector << 9;
          if (v === 1) this.diskWin.set(this.disk.subarray(at, at + 512));
          if (v === 2) { this.disk.set(this.diskWin, at); this.dirty.fill(1, RAM_BLOCKS + (at >> 8), RAM_BLOCKS + (at >> 8) + 2); }
        } else if (off >= 512 && off < 1024) {
          const w = this.diskWin, i = off - 512; w[i] = v; w[i + 1] = v >> 8; w[i + 2] = v >> 16; w[i + 3] = v >> 24;
        }
        break;
      case DEV.sound: if (off < 64) this.sound[off >> 2] = v; break;
    }
  }
  /** Small part of the state as plain data (registers and devices, without RAM and disk). */
  saveRegs() {
    const { x, pc, priv, waiting, tick, mstatus, mie, mtvec, mscratch, mepc, mcause, mtval, pmp0, pmp1, mtimecmp, fb, bootTime, diskSector, halted } = this;
    return { x: x.slice(), pc, priv, waiting, tick, mstatus, mie, mtvec, mscratch, mepc, mcause, mtval, pmp0, pmp1, mtimecmp, fb, bootTime,
      diskSector, halted, sound: this.sound.slice(), inq: this.inq.slice(), diskWin: this.diskWin.slice() };
  }
  loadRegs(s) {
    for (const k in s) {
      if (k === 'x' || k === 'sound' || k === 'diskWin') this[k].set(s[k]); else if (k === 'inq') this.inq = s.inq.slice(); else this[k] = s[k];
    }
  }
  loadImage(bytes, at = 0) { this.ram.set(bytes, at); this.dop.fill(0); this.dirty.fill(1); }
}
/** Input events as the machine sees them: kind in the top byte, payload below. */
export const EV = { keyDown: 1, keyUp: 2, move: 3, down: 4, up: 5, wheel: 6 };
export const event = (kind, payload) => (kind << 24 | (payload & 0xffffff)) | 0;
export const applyInput = (m, word) => { if (m.inq.length < 64) m.inq.push(word); };
