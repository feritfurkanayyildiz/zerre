// Takes the word-level circuit apart into single bits.
// The state is cut open: every flip-flop is an input here (its present value) and an output (its next value).
// The register file is cut open too: its two read words are inputs; its 32 read, read and write lines and its data are outputs.
/** adder: 'chain' adds like on paper, bit by bit; 'tree' works out the carries in five layers. */
export function toBits(net, g, adder) {
  const bits = new Map(), sums = new Map(), regName = new Map(net.regs.map((r) => [r.n, r.name])), get = (n) => bits.get(n) ?? make(n);
  const add = (a, b, c) => { // returns the sum bits and the last carry
    const key = [a, b, c].join(), old = sums.get(key); if (old) return old; const x = get(a), y = get(b), w = x.length, p = x.map((l, i) => g.xor(l, y[i])), q = x.map((l, i) => g.and(l, y[i])), cin = get(c)[0], sum = []; let last;
    if (adder === 'chain') { let k = cin; for (let i = 0; i < w; i++) { sum.push(g.xor(p[i], k)); k = g.or(q[i], g.and(p[i], k)); } last = k; }
    else { // carries: G[i] says "a carry leaves bit i", worked out for 1, 2, 4, 8, 16 bits together
      const G = q.slice(), P = p.slice(); G[0] = g.or(q[0], g.and(p[0], cin)); for (let d = 1; d < w; d *= 2) for (let i = w - 1; i >= 0; i--) if (i & d) { const j = (i | (d - 1)) - d; if (j < 0) continue; G[i] = g.or(G[i], g.and(P[i], G[j])); P[i] = j < d ? 0 : g.and(P[i], P[j]); } for (let i = 0; i < w; i++) sum.push(g.xor(p[i], i ? G[i - 1] : cin)); last = G[w - 1]; }
    const r = { sum, last }; sums.set(key, r); return r;
  };
  const make = (n) => {
    const x = net.nodes[n], w = x.w, a = x.args; for (const k of a) get(k); if (x.op === 'macro') get(x.port === 'a' ? net.macros[x.macro].ins.ra : net.macros[x.macro].ins.rb); g.s = x.src; let r; const A = () => get(a[0]), B = () => get(a[1]);
    switch (x.op) {
      case 'const': r = Array.from({ length: w }, (_, i) => x.v >>> i & 1); break; case 'input': r = Array.from({ length: w }, (_, i) => g.input(`in ${x.name}[${i}]`)); break; case 'reg': r = Array.from({ length: w }, (_, i) => g.input(`${regName.get(n)}[${i}]`)); break;
      case 'macro': r = Array.from({ length: w }, (_, i) => g.input(`file${x.macro}.${x.port}[${i}]`)); break;
      case 'not': r = A().map((l) => l ^ 1); break; case 'and': r = A().map((l, i) => g.and(l, B()[i])); break; case 'or': r = A().map((l, i) => g.or(l, B()[i])); break; case 'xor': r = A().map((l, i) => g.xor(l, B()[i])); break;
      case 'add': r = add(...a).sum; break; case 'carry': r = [add(...a).last]; break; case 'mux': r = get(a[1]).map((l, i) => g.mux(A()[0], l, get(a[2])[i])); break; case 'eq': r = [g.all(A().map((l, i) => g.xor(l, B()[i]) ^ 1))]; break;
      case 'slice': r = A().slice(x.lo, x.lo + w); break; case 'cat': r = a.flatMap((p) => get(p)); break; default: throw new Error(x.op);
    } bits.set(n, r); return r;
  };
  for (const n of net.list) if (!bits.has(n)) make(n); const outs = []; const push = (name, list, n) => list.forEach((lit, i) => outs.push({ name: `${name}[${i}]`, lit, src: net.nodes[n].src }));
  for (const o of net.outputs) push('out ' + o.name, get(o.n), o.n); for (const r of net.regs) push('next ' + r.name, get(r.next), r.n);
  net.macros.forEach((m, k) => { const line = (n, i) => g.all(get(n).map((l, b) => l ^ (i >> b & 1 ^ 1))); const rows = (n, f = (l) => l) => { g.s = net.nodes[n].src; return Array.from({ length: 32 }, (_, i) => f(line(n, i))); }; push(`file${k}.E`, rows(m.ins.ra), m.ins.ra); push(`file${k}.F`, rows(m.ins.rb), m.ins.rb); push(`file${k}.W`, rows(m.ins.wa, (l) => g.and(l, get(m.ins.we)[0])), m.ins.wa); push(`file${k}.D`, get(m.ins.wd), m.ins.wd); });
  return outs;
}
