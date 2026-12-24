// The flat circuit that Tel produces: signals of 1 to 32 bits, each made by one simple operation.
// Every signal remembers the module, the line and the name it came from.
export const mask = (w) => (w === 32 ? 0xffffffff : (1 << w) - 1) >>> 0;
export class Net {
  constructor() { this.nodes = []; this.keys = new Map(); this.srcs = []; this.src = 0; this.inputs = []; this.outputs = []; this.regs = []; this.macros = []; }
  setSource(s) { this.src = this.srcs.push(s) - 1; }
  add(op, w, args = [], more = null) {
    const key = more?.unique ? null : `${op},${w},${args.join()},${more?.v ?? more?.lo ?? ''}`; if (key) { const k = this.keys.get(key); if (k !== undefined) return k; }
    const id = this.nodes.push({ op, w, args, src: this.src, ...more }) - 1; if (key) this.keys.set(key, id); return id;
  }
  w(n) { return this.nodes[n].w; }
  isConst(n, v) { const x = this.nodes[n]; return x.op === 'const' && (v === undefined || x.v === v >>> 0); }
  const(v, w) { return this.add('const', w, [], { v: (v & mask(w)) >>> 0 }); }
  not(a) { const x = this.nodes[a]; return x.op === 'const' ? this.const(~x.v, x.w) : x.op === 'not' ? x.args[0] : this.add('not', x.w, [a]); }
  and(a, b) { const w = this.w(a); if (this.isConst(a)) [a, b] = [b, a]; if (this.isConst(b, 0)) return b; if (this.isConst(b, mask(w)) || a === b) return a; if (this.isConst(a)) return this.const(this.nodes[a].v & this.nodes[b].v, w); return this.add('and', w, [a, b]); }
  or(a, b) { const w = this.w(a); if (this.isConst(a)) [a, b] = [b, a]; if (this.isConst(b, 0) || a === b) return a; if (this.isConst(b, mask(w))) return b; if (this.isConst(a)) return this.const(this.nodes[a].v | this.nodes[b].v, w); return this.add('or', w, [a, b]); }
  xor(a, b) { const w = this.w(a); if (this.isConst(a)) [a, b] = [b, a]; if (this.isConst(b, 0)) return a; if (this.isConst(b, mask(w))) return this.not(a); if (a === b) return this.const(0, w); if (this.isConst(a)) return this.const(this.nodes[a].v ^ this.nodes[b].v, w); return this.add('xor', w, [a, b]); }
  sum(a, b, c) { if (this.isConst(b, 0) && this.isConst(c, 0)) return a; return this.add('add', this.w(a), [a, b, c]); }
  carry(a, b, c) { return this.add('carry', 1, [a, b, c]); }
  mux(s, a, b) { if (a === b) return a; if (this.isConst(s)) return this.nodes[s].v ? a : b; if (this.w(a) === 1) { if (this.isConst(a, 1)) return this.or(s, b); if (this.isConst(b, 0)) return this.and(s, a); if (this.isConst(a, 0)) return this.and(this.not(s), b); if (this.isConst(b, 1)) return this.or(this.not(s), a); } return this.add('mux', this.w(a), [s, a, b]); }
  eq(a, b) { if (a === b) return this.const(1, 1); if (this.isConst(a)) [a, b] = [b, a]; if (this.isConst(a)) return this.const(+(this.nodes[a].v === this.nodes[b].v), 1); if (this.w(a) === 1 && this.isConst(b)) return this.nodes[b].v ? a : this.not(a); return this.add('eq', 1, [a, b]); }
  slice(a, lo, w) {
    const x = this.nodes[a]; if (lo === 0 && w === x.w) return a; if (x.op === 'const') return this.const(x.v >>> lo, w); if (x.op === 'slice') return this.slice(x.args[0], x.lo + lo, w);
    if (x.op === 'cat') { let at = 0; for (const p of x.args) { const pw = this.w(p); if (lo >= at && lo + w <= at + pw) return this.slice(p, lo - at, w); at += pw; } } return this.add('slice', w, [a], { lo });
  }
  /** Parts from the lowest bits up. */
  cat(parts) {
    const out = []; for (const p of parts) { const l = out.at(-1); if (l !== undefined && this.isConst(l) && this.isConst(p)) { const x = this.nodes[l], y = this.nodes[p]; out[out.length - 1] = this.const(x.v | (x.w < 32 ? y.v << x.w : 0), x.w + y.w); } else out.push(p); }
    return out.length === 1 ? out[0] : this.add('cat', out.reduce((n, p) => n + this.w(p), 0), out);
  }
  any(a) { return this.w(a) === 1 ? a : this.not(this.eq(a, this.const(0, this.w(a)))); }
  /** Signals in an order in which everything is known before it is used. Fails when a signal depends on itself. */
  order() {
    const state = new Uint8Array(this.nodes.length), out = []; const roots = [...this.outputs.map((o) => o.n), ...this.regs.map((r) => r.next), ...this.macros.flatMap((m) => Object.values(m.ins))];
    for (const r of roots) { const st = [[r, 0]]; while (st.length) { const top = st.at(-1), [n, k] = top; if (k === 0) { if (state[n] === 2) { st.pop(); continue; } if (state[n] === 1) throw new Error('a signal depends on itself: ' + JSON.stringify(this.srcs[this.nodes[n].src])); state[n] = 1; } const a = this.nodes[n].args; if (k < a.length) { top[1]++; if (state[a[k]] !== 2) st.push([a[k], 0]); } else { state[n] = 2; out.push(n); st.pop(); } } }
    return out;
  }
  resolve(n) { while (this.nodes[n].op === 'wire') n = this.nodes[n].args[0]; return n; }
}
