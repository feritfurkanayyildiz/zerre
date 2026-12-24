// The board around the processor: memory and devices of a Machine, connected to the pins of the chip.
// The memory answers one cycle after it was asked. Inputs only change between two ticks.
import { RAM_BASE } from '../machine/state.js';
export class Board {
  /** sim: anything with cycle(), get(name), set(name, value), index(name), mem and files[0] (byte place of the registers). */
  constructor(sim, m) {
    this.sim = sim; this.m = m; const i = (n) => sim.index(n); this.pin = { ready: i('in ready'), rdata: i('in rdata'), irq: i('in irq'), pace: i('in pace'), valid: i('out valid'), addr: i('out addr'), wdata: i('out wdata'), wmask: i('out wmask'), retire: i('out retire') }; this.asked = false; this.cycles = 0; this.file = sim.files[0] >> 2; sim.mem[this.pin.pace] = 1;
  }
  /** Copies the state of the machine into the chip, which then stands at the start of an instruction. */
  load() {
    const { sim: s, m } = this, set = (n, v) => s.set('zerre.' + n, v); set('st', 0); set('second', 0); set('wb', 0); set('muldiv.count', 0); set('pc', m.pc); set('machine', m.priv === 3 ? 1 : 0); set('waiting', m.waiting ? 1 : 0);
    set('timer.lo', m.tick | 0); set('timer.hi', Math.floor(m.tick / 4294967296) & 0xffff); set('timer.at_lo', m.mtimecmp | 0); set('timer.at_hi', Math.floor(m.mtimecmp / 4294967296) & 0xffff);
    set('csr.mie', m.mstatus >> 3 & 1); set('csr.mpie', m.mstatus >> 7 & 1); set('csr.mpp', m.mstatus >> 11 & 1); set('csr.tie', m.mie >> 7 & 1); set('csr.eie', m.mie >> 11 & 1); set('csr.tvec', m.mtvec); set('csr.scratch', m.mscratch); set('csr.ep', m.mepc); set('csr.tv', m.mtval); set('csr.cs', (m.mcause >>> 31) << 4 | m.mcause & 15); set('csr.pmp0', m.pmp0); set('csr.pmp1', m.pmp1);
    for (let r = 0; r < 32; r++) s.mem[this.file + r] = m.x[r]; this.asked = false;
  }
  /** Copies the state of the chip (at the start of an instruction) back into the machine. */
  save() {
    const { sim: s, m } = this, get = (n) => s.get('zerre.' + n); for (let r = 1; r < 32; r++) m.x[r] = s.mem[this.file + r]; if (get('wb')) m.x[get('ir') >>> 7 & 31] = get('res'); m.pc = get('pc'); m.priv = get('machine') ? 3 : 0; m.waiting = get('waiting');
    m.tick = (get('timer.lo') >>> 0) + get('timer.hi') * 4294967296; m.mtimecmp = (get('timer.at_lo') >>> 0) + get('timer.at_hi') * 4294967296; m.mstatus = get('csr.mie') << 3 | get('csr.mpie') << 7 | (get('csr.mpp') ? 0x1800 : 0); m.mie = get('csr.tie') << 7 | get('csr.eie') << 11; m.mtvec = get('csr.tvec'); m.mscratch = get('csr.scratch'); m.mepc = get('csr.ep'); m.mtval = get('csr.tv'); const c = get('csr.cs'); m.mcause = (c >> 4 ? 0x80000000 | 0 : 0) | c & 15; m.pmp0 = get('csr.pmp0'); m.pmp1 = get('csr.pmp1');
  }
  /** One clock cycle. Returns 1 when a tick ended with it. */
  cycle() {
    const { sim, m, pin } = this, q = sim.mem; q[pin.irq] = m.inq.length ? 1 : 0; let ready = 0; if (this.asked) { ready = 1; const a = this.a; q[pin.rdata] = this.mask ? 0 : (a - RAM_BASE) >>> 0 < 0x800000 ? m.i32[(a - RAM_BASE) >>> 2] : (this.device = true, m.inq.length || a >>> 12 !== 0x10002 ? this.look(a) : 0); } q[pin.ready] = ready; sim.cycle(); this.cycles++;
    if (q[pin.valid]) { if (ready) { this.asked = false; const a = this.a >>> 0; if (this.mask) { const i = (a - RAM_BASE) >>> 0; if (i < 0x800000) { const w = this.data; for (let b = 0; b < 4; b++) if (this.mask >> b & 1) m.ram[(i & ~3) + b] = w >>> (8 * b); m.dirty[i >>> 8] = 1; m.dop[i >>> 2] = 0; } else m.devStore(a & ~3, this.data); } else if (a === 0x10002000 && m.inq.length) m.inq.shift(); } else { this.asked = true; this.a = q[pin.addr]; this.mask = q[pin.wmask]; this.data = q[pin.wdata]; } } else this.asked = false;
    const r = q[pin.retire]; if (r) m.tick++; return r;
  }
  look(a) { const m = this.m; return (a >>> 0) === 0x10002000 ? m.inq[0] ?? 0 : m.devLoad(a >>> 0); }
  /** Runs until one tick has passed; returns the cycles it took (0 when it never ends). */
  tick() { for (let k = 1; k < 64; k++) if (this.cycle()) return k; return 0; }
}
