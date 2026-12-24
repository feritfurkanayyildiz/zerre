// Fast simulator: turns the circuit into one WebAssembly function that computes a whole clock cycle.
import { Code, buildModule, instantiate } from '../base/wasm.js';
import { mask } from './net.js';
export class FastSim {
  /** shared: a WebAssembly.Memory to use instead of an own one. */
  constructor(net, shared = null) {
    this.net = net; const at = (this.at = new Map()); let top = 0; const place = (k) => { at.set(k, top); top += 4; }; for (const i of net.inputs) place('in ' + i.name); for (const o of net.outputs) place('out ' + o.name); for (const r of net.regs) place(r.name); const files = net.macros.map(() => { const f = top; top += 128; return f; }); this.files = files;
    const c = new Code(), local = new Map(); let nl = 0; const regAt = new Map(net.regs.map((r) => [r.n, at.get(r.name)])); const get = (n) => c.get(local.get(n));
    const emit = (n) => {
      if (local.has(n)) return; const x = net.nodes[n], w = x.w, a = x.args; const trim = () => { if (w < 32) c.const(mask(w) | 0).op('and'); };
      switch (x.op) {
        case 'const': c.const(x.v | 0); break; case 'input': c.const(0).load(at.get('in ' + x.name)); break; case 'reg': c.const(0).load(regAt.get(n)); break;
        case 'macro': { const q = net.macros[x.macro], p = x.port === 'a' ? q.ins.ra : q.ins.rb; const need = (k) => { if (!local.has(k)) { net.nodes[k].args.forEach(need); emit(k); } }; need(p); get(p); c.const(2).op('shl').load(files[x.macro]); break; }
        case 'not': get(a[0]); c.const(mask(w) | 0).op('xor'); break; case 'and': case 'or': case 'xor': get(a[0]); get(a[1]); c.op(x.op); break;
        case 'add': get(a[0]); get(a[1]); c.op('add'); get(a[2]); c.op('add'); trim(); break;
        case 'carry': { const aw = net.w(a[0]); if (aw < 32) { get(a[0]); get(a[1]); c.op('add'); get(a[2]); c.op('add').const(aw).op('shr_u'); } else { get(a[0]); get(a[1]); c.op('and'); get(a[0]); get(a[1]); c.op('or'); get(a[0]); get(a[1]); c.op('add'); get(a[2]); c.op('add').const(-1).op('xor').op('and').op('or').const(31).op('shr_u'); } break; }
        case 'mux': get(a[1]); get(a[2]); get(a[0]); c.op('select'); break; case 'eq': get(a[0]); get(a[1]); c.op('eq'); break;
        case 'slice': get(a[0]); if (x.lo) c.const(x.lo).op('shr_u'); if (x.lo + w < net.w(a[0])) trim(); break;
        case 'cat': { let s = 0; a.forEach((p, i) => { get(p); if (s) c.const(s).op('shl'); if (i) c.op('or'); s += net.w(p); }); break; } default: throw new Error(x.op);
      } local.set(n, nl); c.set(nl++);
    };
    for (const n of net.list) emit(n); for (const o of net.outputs) { c.const(0); get(o.n); c.store(at.get('out ' + o.name)); } for (const r of net.regs) { c.const(0); get(r.next); c.store(at.get(r.name)); }
    net.macros.forEach((q, i) => { get(q.ins.we); c.if(); get(q.ins.wa); c.const(2).op('shl'); get(q.ins.wd); c.store(files[i]); c.op('end'); });
    const x = instantiate(buildModule([{ name: 'cycle', params: 0, results: 0, locals: nl, code: c }], 1, !!shared), shared); this.cycle = x.cycle; this.mem = new Int32Array((shared ?? x.mem).buffer); for (const r of net.regs) this.set(r.name, r.init);
  }
  index(name) { const a = this.at.get(name); if (a === undefined) throw new Error('no signal ' + name); return a >> 2; }
  get(name) { return this.mem[this.index(name)]; }
  set(name, v) { this.mem[this.index(name)] = v; }
}
