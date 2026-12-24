// Plain simulator: walks over the circuit and computes one signal after another. Easy to believe, slow.
import { mask } from './net.js';
export class SlowSim {
  constructor(net) { this.net = net; this.v = new Float64Array(net.nodes.length); this.in = Object.fromEntries(net.inputs.map((i) => [i.name, 0])); this.out = {}; this.reg = Object.fromEntries(net.regs.map((r) => [r.name, r.init])); this.files = net.macros.map(() => new Uint32Array(32)); }
  evaluate() {
    const { net, v } = this, r = Object.fromEntries(net.regs.map((q) => [q.n, q.name]));
    for (const n of net.list) { const x = net.nodes[n], a = x.args.map((k) => v[k]), m = mask(x.w); let y = 0; switch (x.op) {
      case 'const': y = x.v; break; case 'input': y = this.in[x.name]; break; case 'reg': y = this.reg[r[n]]; break; case 'macro': { const q = net.macros[x.macro], port = x.port === 'a' ? q.ins.ra : q.ins.rb; y = this.files[x.macro][this.peek(port)]; break; }
      case 'not': y = ~a[0]; break; case 'and': y = a[0] & a[1]; break; case 'or': y = a[0] | a[1]; break; case 'xor': y = a[0] ^ a[1]; break; case 'add': y = a[0] + a[1] + a[2]; break; case 'carry': y = a[0] + a[1] + a[2] > mask(net.w(x.args[0])) ? 1 : 0; break;
      case 'mux': y = a[0] ? a[1] : a[2]; break; case 'eq': y = a[0] === a[1] ? 1 : 0; break; case 'slice': y = a[0] >>> x.lo; break; case 'cat': { let at = 0; x.args.forEach((p, i) => { y += a[i] * 2 ** at; at += net.w(p); }); break; } default: throw new Error(x.op); }
      v[n] = (y % 4294967296 & m) >>> 0; }
    for (const o of net.outputs) this.out[o.name] = v[o.n];
  }
  /** A register-file address may come later in the order than its data, so it is worked out on its own. */
  peek(n) { const x = this.net.nodes[n]; if (x.op === 'input') return this.in[x.name]; if (x.op === 'reg') return this.reg[this.net.regs.find((q) => q.n === n).name]; if (x.op === 'slice') return Math.floor(this.peek(x.args[0]) / 2 ** x.lo) % 2 ** x.w; throw new Error('register address must come from a register'); }
  cycle() { this.evaluate(); const { net, v } = this; const next = net.regs.map((r) => v[r.next]); net.regs.forEach((r, i) => { this.reg[r.name] = next[i]; }); net.macros.forEach((q, i) => { if (v[q.ins.we]) this.files[i][v[q.ins.wa]] = v[q.ins.wd]; }); }
}
