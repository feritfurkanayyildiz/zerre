// Söz: checked tree -> three-address code over virtual registers. Register 0 is always zero.
import { isMem, alignOf } from './types.js';

export class Fn {
  constructor(name) { this.name = name; this.params = []; this.nv = 1; this.blocks = []; this.slots = []; this.p = 0; }
  v() { return this.nv++; }
}
const LOADS = (t) => (t.size === 4 ? 'w' : t.size === 2 ? (t.signed ? 'h' : 'hu') : t.signed ? 'b' : 'bu');
const STORES = (t) => (t.size === 4 ? 'w' : t.size === 2 ? 'h' : 'b');
const CC = { '==': 'eq', '!=': 'ne', '<': 'lt', '>=': 'ge', '>': 'gt', '<=': 'le' };
const NEG = { eq: 'ne', ne: 'eq', lt: 'ge', ge: 'lt', ltu: 'geu', geu: 'ltu' };
export const negate = (cc) => NEG[cc];

/** ctx: { locs: LocTable, strings: Map, notes } shared by the whole program. */
export function genFn(sym, ctx) {
  const f = new Fn(sym.name), regs = new Map(), guards = new Map(); f.p = sym.d.p; f.ret = sym.t.ret;
  let cur, loop = null, p = sym.d.p;
  const loc = () => ctx.locs.of(p, f.name);
  const block = () => { const b = { id: f.blocks.length, ins: [], term: null }; f.blocks.push(b); return b; };
  const use = (b) => { cur = b; };
  const emit = (op, x) => { const i = { op, loc: loc(), ...x }; if (cur.term) return i; cur.ins.push(i); return i; };
  const end = (t) => { if (!cur.term) cur.term = { loc: loc(), ...t }; };
  const jump = (b) => end({ op: 'jmp', t: b });
  const con = (n) => { if ((n | 0) === 0) return 0; const d = f.v(); emit('const', { d, imm: n | 0 }); return d; };
  const bin = (op, a, b) => { const d = f.v(); emit('bin', { o: op, d, a, b, imm: 0 }); return d; };
  const bini = (op, a, imm) => { const d = f.v(); emit('bin', { o: op, d, a, b: -1, imm: imm | 0 }); return d; };
  const slot = (t) => { f.slots.push({ size: Math.max(4, t.size), align: Math.max(4, alignOf(t)) }); return f.slots.length - 1; };
  const slotAddr = (s, off = 0) => ({ slot: s, off });
  /** An address is { v, off } (register + constant), { slot, off } or { sym, off }. */
  const toReg = (a) => { if (a.v !== undefined) return a.off ? bini('add', a.v, a.off) : a.v; const d = f.v(); emit(a.sym ? 'sym' : 'slot', { d, sym: a.sym, slot: a.slot, imm: a.off }); return d; };
  const base = (a) => (a.v !== undefined ? a : { v: toReg({ ...a, off: 0 }), off: a.off });
  const plus = (a, n) => ({ ...a, off: a.off + n });
  const load = (a, t) => {
    if (isMem(t)) return a;
    const b = base(a);
    if (t.k === 'slice') { const d = f.v(), n = f.v(); emit('load', { d, a: b.v, imm: b.off, size: 'w' }); emit('load', { d: n, a: b.v, imm: b.off + 4, size: 'w' }); return [d, n]; }
    const d = f.v(); emit('load', { d, a: b.v, imm: b.off, size: LOADS(t) }); return d;
  };
  const store = (a, t, v) => {
    const b = base(a);
    if (isMem(t)) { copy(b, base(v), t.size, alignOf(t)); return; }
    if (t.k === 'slice') { emit('store', { a: b.v, b: v[0], imm: b.off, size: 'w' }); emit('store', { a: b.v, b: v[1], imm: b.off + 4, size: 'w' }); return; }
    emit('store', { a: b.v, b: v, imm: b.off, size: STORES(t) });
  };
  const copy = (to, from, n, al) => {
    const step = al >= 4 ? 4 : al, s = step === 4 ? 'w' : step === 2 ? 'h' : 'b';
    if (n / step <= 12) { for (let i = 0; i < n; i += step) { const d = f.v(); emit('load', { d, a: from.v, imm: from.off + i, size: s }); emit('store', { a: to.v, b: d, imm: to.off + i, size: s }); } return; }
    counted(n / step, (i) => { const k = step === 1 ? i : bini('sll', i, step === 4 ? 2 : 1), d = f.v(); emit('load', { d, a: bin('add', from.v, k), imm: from.off, size: s }); emit('store', { a: bin('add', to.v, k), b: d, imm: to.off, size: s }); });
  };
  const zero = (to, n) => {
    const w = n + 3 >> 2;
    if (w <= 12) { for (let i = 0; i < w; i++) emit('store', { a: to.v, b: 0, imm: to.off + 4 * i, size: 'w' }); return; }
    counted(w, (i) => emit('store', { a: bin('add', to.v, bini('sll', i, 2)), b: 0, imm: to.off, size: 'w' }));
  };
  const counted = (n, body) => {
    const i = f.v(); emit('mov', { d: i, a: 0 }); const b = block(), out = block(); jump(b); use(b); body(i);
    emit('bin', { o: 'add', d: i, a: i, b: -1, imm: 1 }); end({ op: 'br', cc: 'lt', a: i, b: con(n), t: b, f: out }); use(out);
  };
  const mov = (d, a) => emit('mov', { d, a });

  function lv(e) {
    switch (e.k) {
      case 'id': return e.s.k === 'global' ? { sym: e.s.name, off: 0 } : slotAddr(regs.get(e.s).slot);
      case 'un': return { v: ev(e.e), off: 0 };
      case 'field': return plus(e.e.t.k === 'ptr' ? { v: ev(e.e), off: 0 } : isLv(e.e) ? lv(e.e) : ev(e.e), e.f.off);
      default: {
        const t = e.e.t, size = e.t.size; let b, n = null;
        if (t.k === 'arr') { b = isLv(e.e) ? lv(e.e) : ev(e.e); if (e.i.cv !== undefined) return plus(b, e.i.cv * size); b = { v: toReg(b), off: 0 }; }
        else if (t.k === 'ptr') b = { v: ev(e.e), off: 0 }; else { const s = ev(e.e); b = { v: s[0], off: 0 }; n = s[1]; }
        if (t.k === 'ptr' && e.i.cv !== undefined) return plus(b, e.i.cv * size);
        const i = ev(e.i); p = e.p;
        if (inside(e)) return { v: bin('add', b.v, scale(i, size)), off: 0 };
        if (t.k === 'arr') emit('chk', { a: i, b: -1, imm: t.n, kind: 'index' }); else if (n !== null) emit('chk', { a: i, b: n, imm: 0, kind: 'index' });
        return { v: bin('add', b.v, scale(i, size)), off: 0 };
      }
    }
  }
  /** A "for i in 0..s.len" variable cannot leave s; neither changes during the loop. */
  const inside = (e) => {
    const g = e.i.k === 'id' ? guards.get(e.i.s) : null, t = e.e.t; if (!g) return false;
    if (t.k === 'arr') return g.cv !== undefined && g.cv <= t.n;
    return t.k === 'slice' && e.e.k === 'id' && g.of === e.e.s;
  };
  const scale = (i, size) => (size === 1 ? i : (size & size - 1) === 0 ? bini('sll', i, Math.log2(size)) : bin('mul', i, con(size)));
  const isLv = (e) => e.k === 'id' || e.k === 'field' || e.k === 'index' || (e.k === 'un' && e.op === '*');
  const inReg = (e) => e.k === 'id' && e.s.k === 'local' && !e.s.mem;

  function ev(e) {
    if (e.cv !== undefined) return con(e.cv);
    p = e.p;
    switch (e.k) {
      case 'str': { const d = f.v(); emit('sym', { d, sym: ctx.str(e.v), imm: 0 }); return [d, con(e.v.length)]; }
      case 'null': return 0;
      case 'id':
        if (e.s.k === 'fn') { const d = f.v(); emit('sym', { d, sym: e.s.name, imm: 0 }); ctx.refs.add(e.s.name); return d; }
        if (inReg(e)) { const r = regs.get(e.s); return r.n === undefined ? r.v : [r.v, r.n]; }
        return load(lv(e), e.t);
      case 'widen': return ev(e.e);
      case 'toslice': return [toReg(isLv(e.e) ? lv(e.e) : ev(e.e)), con(e.e.t.n)];
      case 'un': {
        if (e.op === '&') return toReg(lv(e.e));
        if (e.op === '*') return load({ v: ev(e.e), off: 0 }, e.t);
        const v = ev(e.e); return e.op === '!' ? bini('xor', v, 1) : e.op === '-' ? bin('sub', 0, v) : bini('xor', v, -1);
      }
      case 'bin': return binary(e);
      case 'cast': return cast(ev(e.e), e.e.t, e.t);
      case 'field': {
        if (e.isLen) { if (e.e.t.k === 'ptr' || isLv(e.e) && !inReg(e.e)) { const a = e.e.t.k === 'ptr' ? { v: ev(e.e), off: 0 } : lv(e.e), b = base(a), d = f.v(); emit('load', { d, a: b.v, imm: b.off + (e.isPtr ? 0 : 4), size: 'w' }); return d; } return ev(e.e)[e.isPtr ? 0 : 1]; }
        return load(lv(e), e.t);
      }
      case 'index': return load(lv(e), e.t);
      case 'range': {
        const t = e.e.t; let b, n = -1;
        if (t.k === 'arr') { b = toReg(lv(e.e)); n = con(t.n); } else if (t.k === 'ptr') b = ev(e.e); else [b, n] = ev(e.e);
        const lo = e.a ? ev(e.a) : 0, hi = e.b ? ev(e.b) : n; p = e.p;
        if (e.b && n !== -1) emit('chk', { a: hi, b: n, imm: 0, kind: 'range' });
        if (e.a) emit('chk', { a: lo, b: hi, imm: 0, kind: 'range' });
        return e.a ? [bin('add', b, scale(lo, e.t.of.size)), bin('sub', hi, lo)] : [b, hi];
      }
      case 'lit': case 'list': case 'fill': { const a = slotAddr(slot(e.t)); build(a, e); return a; }
      case 'call': return call(e);
      default: throw new Error('ir ' + e.k);
    }
  }
  /** Writes a struct or array value straight into its place. */
  function build(a, e) {
    if (e.k === 'lit') for (const x of e.fields) put(plus(a, x.f.off), x.f.t, x.e);
    else if (e.k === 'list') e.items.forEach((x, i) => put(plus(a, i * e.t.of.size), e.t.of, x));
    else if (e.k === 'fill') {
      const b = { v: toReg(a), off: 0 };
      if (e.e.cv === 0 && alignOf(e.t) * e.t.n >= 4 && e.t.size % 4 === 0) { zero(b, e.t.size); return; }
      const v = isMem(e.e.t) ? { v: toReg(ev(e.e)), off: 0 } : ev(e.e);
      if (!e.t.n) return;
      counted(e.t.n, (i) => store({ v: bin('add', b.v, scale(i, e.t.of.size)), off: 0 }, e.t.of, v));
    } else store(a, e.t, ev(e));
  }
  const literal = (e) => e.k === 'lit' || e.k === 'list' || e.k === 'fill';
  const put = (a, t, e) => (literal(e) ? build(a, e) : store(a, t, ev(e)));
  function cast(v, from, to) {
    if (to.k === 'bool' && from.k !== 'bool') return bin('sltu', 0, v);
    if (to.k === 'int' && to.bits < 32 && !(from.size < to.size && !from.signed || from === to)) {
      if (!to.signed && to.bits === 8) return bini('and', v, 255);
      const n = 32 - to.bits; return bini(to.signed ? 'sra' : 'srl', bini('sll', v, n), n);
    }
    return v;
  }
  function arith(op, a, b, t) {
    const s = t.signed !== false;
    switch (op) {
      case '+': return bin('add', a, b); case '-': return bin('sub', a, b); case '*': return bin('mul', a, b);
      case '/': emit('chknz', { a: b, kind: 'div' }); return bin(s ? 'div' : 'divu', a, b);
      case '%': emit('chknz', { a: b, kind: 'div' }); return bin(s ? 'rem' : 'remu', a, b);
      case '&': return bin('and', a, b); case '|': return bin('or', a, b); case '^': return bin('xor', a, b);
      case '<<': return bin('sll', a, b); default: return bin(s ? 'sra' : 'srl', a, b);
    }
  }
  function binary(e) {
    const { op } = e;
    if (op === '&&' || op === '||') {
      const d = f.v(), t = block(), n = block(), out = block(); branch(e, t, n);
      use(t); emit('const', { d, imm: 1 }); jump(out); use(n); emit('const', { d, imm: 0 }); jump(out); use(out); return d;
    }
    const a = ev(e.a), b = ev(e.b); p = e.p;
    if (e.ptr) return bin(op === '+' ? 'add' : 'sub', a, scale(b, e.t.to.size));
    if (e.t.k === 'bool' && CC[op]) {
      const u = e.ct.signed === false ? 'sltu' : 'slt';
      switch (op) {
        case '==': return bini('sltu', bin('xor', a, b), 1); case '!=': return bin('sltu', 0, bin('xor', a, b));
        case '<': return bin(u, a, b); case '>': return bin(u, b, a); case '>=': return bini('xor', bin(u, a, b), 1); default: return bini('xor', bin(u, b, a), 1);
      }
    }
    return arith(op, a, b, e.ct);
  }
  function branch(e, t, n) {
    if (e.cv !== undefined) { jump(e.cv ? t : n); return; }
    if (e.k === 'un' && e.op === '!') { branch(e.e, n, t); return; }
    if (e.k === 'bin' && e.op === '&&') { const m = block(); branch(e.a, m, n); use(m); branch(e.b, t, n); return; }
    if (e.k === 'bin' && e.op === '||') { const m = block(); branch(e.a, t, m); use(m); branch(e.b, t, n); return; }
    if (e.k === 'bin' && CC[e.op]) {
      const a = ev(e.a), b = ev(e.b), u = e.ct.signed === false ? 'u' : ''; let cc = CC[e.op]; p = e.p;
      if (cc === 'gt') end({ op: 'br', cc: 'lt' + u, a: b, b: a, t, f: n }); else if (cc === 'le') end({ op: 'br', cc: 'ge' + u, a: b, b: a, t, f: n });
      else end({ op: 'br', cc: cc === 'eq' || cc === 'ne' ? cc : cc + u, a, b, t, f: n }); return;
    }
    const v = ev(e); end({ op: 'br', cc: 'ne', a: v, b: 0, t, f: n });
  }
  function call(e) {
    const s = e.f.k === 'id' && e.f.s.k === 'fn' ? e.f.s : null, fp = s ? 0 : ev(e.f), args = [];
    for (const a of e.args) { const v = ev(a); if (Array.isArray(v)) args.push(...v); else args.push(v); }
    p = e.p; if (args.length > 8) throw new Error(`too many arguments in a call from ${f.name}`);
    const t = e.t, rets = t.k === 'void' ? [] : t.k === 'slice' ? [f.v(), f.v()] : [f.v()];
    if (s) ctx.refs.add(s.name);
    emit('call', { sym: s?.name, a: fp, args, rets }); return t.k === 'void' ? undefined : t.k === 'slice' ? rets : rets[0];
  }
  const note = (n) => {
    if (!n) return; let i = ctx.notes.indexOf(n); if (i < 0) i = ctx.notes.push(n) - 1;
    const uses = [], holes = n.holes.map((h) => {
      const path = []; let x = h.e;
      while (x.k === 'field') { path.unshift({ off: x.f?.off ?? 0, deref: x.e.t.k === 'ptr', len: x.isLen && !x.isPtr }); x = x.e; }
      const s = x.s;
      if (s.k === 'global') return { sym: s.name, path }; if (s.k === 'const') return { value: s.v };
      const r = regs.get(s); if (r.slot !== undefined) return { slot: r.slot, path };
      uses.push(r.v); const at = uses.length - 1; if (s.t.k === 'slice') { uses.push(r.n); return { use: at, use2: at + 1, path }; } return { use: at, path };
    });
    emit('note', { id: i, uses, holes });
  };
  const bindReg = (s) => { const r = s.mem ? { slot: slot(s.t) } : s.t.k === 'slice' ? { v: f.v(), n: f.v() } : { v: f.v() }; regs.set(s, r); return r; };
  const setReg = (r, v) => { if (Array.isArray(v)) { if (v[1] === r.v) { const t = f.v(); mov(t, v[1]); v = [v[0], t]; } mov(r.v, v[0]); mov(r.n, v[1]); } else mov(r.v, v); };

  function stmts(b) { for (const s of b.body) stmt(s); }
  function stmt(s) {
    p = s.p; if (s.note && s.k !== 'var' && s.k !== 'assign' && s.k !== 'expr') note(s.note);
    switch (s.k) {
      case 'var': {
        if (s.s.mem) {
          const r = bindReg(s.s), a = slotAddr(r.slot);
          if (s.e) put(a, s.s.t, s.e); else zero(base(a), s.s.t.size);
        } else { const v = s.e ? ev(s.e) : s.s.t.k === 'slice' ? [0, 0] : 0; const r = bindReg(s.s); setReg(r, v); }
        note(s.note); break;
      }
      case 'assign': {
        const t = s.to.t, reg = inReg(s.to) ? regs.get(s.to.s) : null;
        if (s.op) {
          const a = reg ? null : lv(s.to), b0 = a && base(a), old = reg ? reg.v : load(b0, t), b = ev(s.bin.b); p = s.p;
          const v = s.bin.ptr ? bin(s.op === '+' ? 'add' : 'sub', old, scale(b, t.to.size)) : cast(arith(s.op, old, b, s.bin.ct), s.bin.ct, t.k === 'bool' ? s.bin.ct : t);
          if (reg) mov(reg.v, v); else store(b0, t, v);
        } else if (reg) setReg(reg, ev(s.e)); else {
          const a = lv(s.to);
          if (literal(s.e)) { const tmp = slotAddr(slot(t)); build(tmp, s.e); p = s.p; store(a, t, tmp); } else { const v = ev(s.e); p = s.p; store(a, t, v); }
        }
        note(s.note); break;
      }
      case 'expr': ev(s.e); note(s.note); break;
      case 'if': { const a = block(), out = block(), b = s.b ? block() : out; branch(s.c, a, b); use(a); stmts(s.a); jump(out); if (s.b) { use(b); stmts(s.b); jump(out); } use(out); break; }
      case 'while': {
        // test at the bottom: one branch per round
        const body = block(), test = block(), out = block(), up = loop; loop = { out, next: test };
        branch(s.c, body, out); use(body); stmts(s.body); jump(test); use(test); p = s.p; branch(s.c, body, out); use(out); loop = up; break;
      }
      case 'for': {
        const a = ev(s.a), limit = s.b.cv !== undefined ? con(s.b.cv) : (() => { const t = f.v(), v = ev(s.b); mov(t, v); return t; })();
        const i = f.v(); mov(i, a); const body = block(), next = block(), out = block(), up = loop; loop = { out, next };
        end({ op: 'br', cc: 'lt', a: i, b: limit, t: body, f: out }); use(body);
        const r = bindReg(s.s); if (r.slot !== undefined) store(slotAddr(r.slot), s.s.t, i); else mov(r.v, i);
        const of = s.b.isLen && s.b.e.k === 'id' && s.b.e.s.k === 'local' && !s.b.e.s.mut && !s.b.e.s.mem ? s.b.e.s : null;
        if (s.a.cv >= 0 && (of || s.b.cv !== undefined)) guards.set(s.s, { of, cv: s.b.cv });
        stmts(s.body); jump(next); use(next); p = s.p; emit('bin', { o: 'add', d: i, a: i, b: -1, imm: 1 });
        end({ op: 'br', cc: 'lt', a: i, b: limit, t: body, f: out }); use(out); loop = up; break;
      }
      case 'match': {
        const v = ev(s.e), out = block(), bodies = s.arms.map(() => block()); let other = out;
        s.arms.forEach((a, k) => { if (a.other) other = bodies[k]; for (const x of a.vals) { const n = block(); p = a.p; end({ op: 'br', cc: 'eq', a: v, b: con(x.cv), t: bodies[k], f: n }); use(n); } });
        jump(other); s.arms.forEach((a, k) => { use(bodies[k]); stmts(a.body); jump(out); }); use(out); break;
      }
      case 'break': jump(loop.out); use(block()); break;
      case 'continue': jump(loop.next); use(block()); break;
      case 'return': { const v = s.e ? ev(s.e) : []; p = s.p; end({ op: 'ret', args: Array.isArray(v) ? v : [v] }); use(block()); break; }
      case 'block': stmts(s); break;
    }
  }
  use(block());
  for (const q of sym.params) {
    const n = q.t.k === 'slice' ? [f.v(), f.v()] : [f.v()]; f.params.push(...n);
    const r = bindReg(q); if (r.slot !== undefined) store(slotAddr(r.slot), q.t, n.length > 1 ? n : n[0]); else setReg(r, n.length > 1 ? n : n[0]);
  }
  if (f.params.length > 8) throw new Error(`${f.name} has too many parameters`);
  note(sym.note); stmts(sym.d.body); p = sym.d.body.end; if (sym.falls) end({ op: 'ret', args: [] }); else end({ op: 'trap' });
  for (const b of f.blocks) if (!b.term) b.term = { op: 'trap', loc: loc() };
  return f;
}
