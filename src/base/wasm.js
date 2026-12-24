// A very small WebAssembly writer: i32 only, one memory. The fast simulators generate their code with it.
const uleb = (out, n) => { n >>>= 0; do { let b = n & 127; n >>>= 7; if (n) b |= 128; out.push(b); } while (n); };
const sleb = (out, n) => {
  n |= 0;
  for (;;) {
    let b = n & 127; n >>= 7;
    if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { out.push(b); return; }
    out.push(b | 128);
  }
};
const OPS = {
  eqz: 0x45, eq: 0x46, ne: 0x47, lt_s: 0x48, lt_u: 0x49, gt_s: 0x4a, gt_u: 0x4b, le_s: 0x4c, le_u: 0x4d, ge_s: 0x4e,
  ge_u: 0x4f, add: 0x6a, sub: 0x6b, mul: 0x6c, and: 0x71, or: 0x72, xor: 0x73, shl: 0x74, shr_s: 0x75, shr_u: 0x76,
  end: 0x0b, else: 0x05, ret: 0x0f, drop: 0x1a, select: 0x1b,
};

export class Code {
  constructor() { this.b = []; }
  const(n) { this.b.push(0x41); sleb(this.b, n); return this; }
  get(i) { this.b.push(0x20); uleb(this.b, i); return this; }
  set(i) { this.b.push(0x21); uleb(this.b, i); return this; }
  tee(i) { this.b.push(0x22); uleb(this.b, i); return this; }
  load(off) { this.b.push(0x28, 2); uleb(this.b, off); return this; }
  store(off) { this.b.push(0x36, 2); uleb(this.b, off); return this; }
  op(name) { const c = OPS[name]; if (c === undefined) throw new Error('wasm op ' + name); this.b.push(c); return this; }
  block() { this.b.push(0x02, 0x40); return this; }
  loop() { this.b.push(0x03, 0x40); return this; }
  if() { this.b.push(0x04, 0x40); return this; }
  br(d) { this.b.push(0x0c); uleb(this.b, d); return this; }
  brIf(d) { this.b.push(0x0d); uleb(this.b, d); return this; }
  call(i) { this.b.push(0x10); uleb(this.b, i); return this; }
}

/** funcs: [{ name, params, results, locals, code: Code }]. Exports every named function and the memory "mem". shared: the memory comes from outside. */
export function buildModule(funcs, pages, shared = false) {
  const out = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
  const section = (id, body) => { out.push(id); uleb(out, body.length); for (const x of body) out.push(x); };
  const types = [], typeOf = funcs.map((f) => {
    const key = `${f.params},${f.results}`;
    let i = types.indexOf(key); if (i < 0) i = types.push(key) - 1; return i;
  });
  let s = []; uleb(s, types.length);
  for (const t of types) {
    const [p, r] = t.split(',').map(Number);
    s.push(0x60); uleb(s, p); for (let i = 0; i < p; i++) s.push(0x7f); uleb(s, r); for (let i = 0; i < r; i++) s.push(0x7f);
  }
  section(1, s);
  if (shared) { s = [1, 1, 101, 3, 109, 101, 109, 2, 0]; uleb(s, pages); section(2, s); } // import "e" "mem"
  s = []; uleb(s, funcs.length); typeOf.forEach((t) => uleb(s, t)); section(3, s);
  if (!shared) { s = [1, 0]; uleb(s, pages); section(5, s); }
  s = []; uleb(s, funcs.filter((f) => f.name).length + 1);
  const str = (t) => { uleb(s, t.length); for (const c of t) s.push(c.charCodeAt(0)); };
  funcs.forEach((f, i) => { if (f.name) { str(f.name); s.push(0); uleb(s, i); } });
  str('mem'); s.push(2, 0); section(7, s);
  const bodies = funcs.map((f) => {
    const head = []; if (f.locals) { head.push(1); uleb(head, f.locals); head.push(0x7f); } else head.push(0);
    const size = []; uleb(size, head.length + f.code.b.length + 1);
    return [size, head, f.code.b];
  });
  let total = 0; const count = []; uleb(count, funcs.length); total += count.length;
  for (const [a, b, c] of bodies) total += a.length + b.length + c.length + 1;
  const sec = [10]; uleb(sec, total);
  const full = new Uint8Array(out.length + sec.length + total);
  let at = 0; const put = (a) => { full.set(a, at); at += a.length; };
  put(out); put(sec); put(count);
  for (const [a, b, c] of bodies) { put(a); put(b); put(c); full[at++] = 0x0b; }
  return full;
}
export const instantiate = (bytes, mem) => new WebAssembly.Instance(new WebAssembly.Module(bytes), mem ? { e: { mem } } : {}).exports;
