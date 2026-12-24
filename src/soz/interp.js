// The compiler's twin: runs the checked tree directly. Slow, short and independent of code generation.
import { calc, narrow, isMem, alignOf } from './types.js';
export class Trap extends Error { constructor(kind, p) { super(kind); this.kind = kind; this.p = p; } }
class Jump { constructor(k, v) { this.k = k; this.v = v; } }
const BREAK = new Jump('break'), CONTINUE = new Jump('continue');

export class Interp {
  constructor(prog, externs = {}, size = 1 << 20) {
    this.prog = prog; this.ext = externs; this.buf = new ArrayBuffer(size); this.dv = new DataView(this.buf); this.sp = 4096; this.fuel = Infinity;
    this.fns = [null]; this.strs = new Map(); this.at = new Map();
    for (const g of prog.globals) this.at.set(g, this.alloc(g.t.size, alignOf(g.t)));
    for (const g of prog.globals) if (g.d.e) this.put(this.at.get(g), g.t, this.ev(g.d.e, []));
  }
  alloc(size, al = 4) { this.sp = Math.ceil(this.sp / al) * al; const a = this.sp; this.sp += size; if (this.sp > this.buf.byteLength) throw new Trap('memory', 0); return a; }
  get(a, t) {
    if (isMem(t)) return a;
    if (t.k === 'slice') return { p: this.dv.getInt32(a, true), n: this.dv.getInt32(a + 4, true) };
    if (t.size === 4) return this.dv.getInt32(a, true);
    if (t.size === 2) return t.signed ? this.dv.getInt16(a, true) : this.dv.getUint16(a, true);
    return t.signed ? this.dv.getInt8(a) : this.dv.getUint8(a);
  }
  put(a, t, v) {
    if (isMem(t)) { if (typeof v === 'function') v(a); else new Uint8Array(this.buf).copyWithin(a, v, v + t.size); return; }
    if (t.k === 'slice') { this.dv.setInt32(a, v.p, true); this.dv.setInt32(a + 4, v.n, true); return; }
    if (t.size === 4) this.dv.setInt32(a, v, true); else if (t.size === 2) this.dv.setInt16(a, v, true); else this.dv.setInt8(a, v);
  }
  call(name, args = []) { const s = this.prog.names.get(name); return this.run(s, args); }
  run(s, args) {
    if (!s.d.body) { const h = this.ext[s.name]; if (!h) throw new Error('no host function ' + s.name); return h.apply(this, args) | 0; }
    const env = new Array(s.locals.length), sp = this.sp; if (sp > this.buf.byteLength - 4096) throw new Trap('stack', s.d.p);
    s.params.forEach((p, i) => this.init(p, args[i], env));
    const r = this.block(s.d.body, env); this.sp = sp; return r?.k === 'return' ? r.v : undefined;
  }
  init(s, v, env) {
    if (!s.mem) { env[s.id] = v ?? (s.t.k === 'slice' ? { p: 0, n: 0 } : 0); return; }
    const a = this.alloc(s.t.size, alignOf(s.t)); env[s.id] = a;
    if (v === undefined) new Uint8Array(this.buf, a, s.t.size).fill(0); else this.put(a, s.t, v);
  }
  block(b, env) { for (const s of b.body) { const r = this.stmt(s, env); if (r) return r; } return null; }
  stmt(s, env) {
    if (--this.fuel < 0) throw new Trap('fuel', s.p);
    switch (s.k) {
      case 'var': this.init(s.s, s.e ? this.ev(s.e, env) : undefined, env); return null;
      case 'assign': {
        const t = s.to.t;
        if (s.op) {
          const lv = this.lv(s.to, env), old = lv.reg ? env[lv.id] : this.get(lv.a, t), b = this.ev(s.bin.b, env); let v;
          if (s.bin.ptr) v = calc(s.op, old, Math.imul(b, t.to.size), { signed: true });
          else { if ((s.op === '/' || s.op === '%') && b === 0) throw new Trap('div', s.p); v = narrow(t, calc(s.op, old, b, s.bin.ct)); }
          if (lv.reg) env[lv.id] = v; else this.put(lv.a, t, v); return null;
        }
        const lv = this.lv(s.to, env), v = this.ev(s.e, env); if (lv.reg) env[lv.id] = v; else this.put(lv.a, t, v); return null;
      }
      case 'expr': this.ev(s.e, env); return null;
      case 'if': return this.ev(s.c, env) ? this.block(s.a, env) : s.b ? this.block(s.b, env) : null;
      case 'while': while (this.ev(s.c, env)) { if (--this.fuel < 0) throw new Trap('fuel', s.p); const r = this.block(s.body, env); if (r === BREAK) break; if (r && r !== CONTINUE) return r; } return null;
      case 'for': {
        const a = this.ev(s.a, env), b = this.ev(s.b, env);
        for (let i = a; i < b; i++) { if (--this.fuel < 0) throw new Trap('fuel', s.p); this.init(s.s, i, env); const r = this.block(s.body, env); if (r === BREAK) break; if (r && r !== CONTINUE) return r; } return null;
      }
      case 'match': { const v = this.ev(s.e, env); const arm = s.arms.find((x) => x.other || x.vals.some((e) => (e.cv | 0) === v)); return arm ? this.block(arm.body, env) : null; }
      case 'break': return BREAK;
      case 'continue': return CONTINUE;
      case 'return': return new Jump('return', s.e ? this.ev(s.e, env) : undefined);
      default: return this.block(s, env);
    }
  }
  lv(e, env) {
    switch (e.k) {
      case 'id': return e.s.k === 'global' ? { a: this.at.get(e.s) } : e.s.mem ? { a: env[e.s.id] } : { reg: true, id: e.s.id };
      case 'un': return { a: this.ev(e.e, env) };
      case 'field': return { a: (e.e.t.k === 'ptr' ? this.ev(e.e, env) : this.lv(e.e, env).a) + e.f.off };
      default: {
        const t = e.e.t;
        if (t.k === 'arr') { const base = isMem(t) && !this.isLv(e.e) ? this.ev(e.e, env) : this.lv(e.e, env).a, i = this.ev(e.i, env); if (i >>> 0 >= t.n) throw new Trap('index', e.p); return { a: base + i * e.t.size }; }
        const b = this.ev(e.e, env), i = this.ev(e.i, env);
        if (t.k === 'ptr') return { a: b + Math.imul(i, e.t.size) };
        if (i >>> 0 >= b.n >>> 0) throw new Trap('index', e.p); return { a: b.p + i * e.t.size };
      }
    }
  }
  isLv(e) { return e.k === 'id' || e.k === 'field' || e.k === 'index' || (e.k === 'un' && e.op === '*'); }
  str(e) {
    const key = e.v.join(); let a = this.strs.get(key);
    if (a === undefined) { a = this.buf.byteLength - 1 - (this.strTop = (this.strTop || 0) + e.v.length + 1); new Uint8Array(this.buf, a).set(e.v); this.strs.set(key, a); } return { p: a, n: e.v.length };
  }
  ev(e, env) {
    if (e.cv !== undefined) return e.cv | 0;
    switch (e.k) {
      case 'str': return this.str(e);
      case 'null': return 0;
      case 'id': {
        if (e.s.k === 'fn') { let i = this.fns.indexOf(e.s); if (i < 0) i = this.fns.push(e.s) - 1; return i; }
        const l = this.lv(e, env); return l.reg ? env[l.id] : this.get(l.a, e.t);
      }
      case 'widen': return this.ev(e.e, env);
      case 'toslice': { const l = this.isLv(e.e) ? this.lv(e.e, env).a : this.temp(e.e, env); return { p: l, n: e.e.t.n }; }
      case 'un': {
        if (e.op === '&') return this.lv(e.e, env).a;
        if (e.op === '*') return this.get(this.ev(e.e, env), e.t);
        const v = this.ev(e.e, env); return e.op === '!' ? v ^ 1 : e.op === '-' ? -v | 0 : ~v;
      }
      case 'bin': {
        const a = this.ev(e.a, env);
        if (e.op === '&&') return a ? this.ev(e.b, env) : 0;
        if (e.op === '||') return a ? 1 : this.ev(e.b, env);
        const b = this.ev(e.b, env);
        if (e.ptr) return calc(e.op, a, Math.imul(b, e.t.to.size), { signed: true });
        if ((e.op === '/' || e.op === '%') && b === 0) throw new Trap('div', e.p);
        return calc(e.op, a, b, e.ct);
      }
      case 'cast': return narrow(e.t, this.ev(e.e, env));
      case 'field': {
        if (e.isLen) { const s = e.e.t.k === 'ptr' ? this.get(this.ev(e.e, env), e.e.t.to) : this.ev(e.e, env); return e.isPtr ? s.p : s.n; }
        if (e.e.t.k !== 'ptr' && !this.isLv(e.e)) return this.get(this.ev(e.e, env) + e.f.off, e.t);
        return this.get(this.lv(e, env).a, e.t);
      }
      case 'index': return this.get(this.lv(e, env).a, e.t);
      case 'range': {
        const t = e.e.t; let p, n;
        if (t.k === 'arr') { p = this.lv(e.e, env).a; n = t.n; } else if (t.k === 'ptr') { p = this.ev(e.e, env); n = -1; } else ({ p, n } = this.ev(e.e, env));
        const a = e.a ? this.ev(e.a, env) : 0, b = e.b ? this.ev(e.b, env) : n;
        if (n >= 0 && b >>> 0 > n) throw new Trap('range', e.p); if (a >>> 0 > b >>> 0) throw new Trap('range', e.p);
        return { p: p + a * e.t.of.size, n: b - a };
      }
      case 'lit': return this.fresh(e, (a) => { for (const f of e.fields) this.put(a + f.f.off, f.f.t, this.ev(f.e, env)); });
      case 'list': return this.fresh(e, (a) => e.items.forEach((x, i) => this.put(a + i * e.t.of.size, e.t.of, this.ev(x, env))));
      case 'fill': { const v = this.ev(e.e, env); return this.fresh(e, (a) => { for (let i = 0; i < e.t.n; i++) this.put(a + i * e.t.of.size, e.t.of, v); }); }
      case 'call': {
        const args = e.args.map((x) => x), s = e.f.k === 'id' && e.f.s.k === 'fn' ? e.f.s : null, f = s || this.fns[this.ev(e.f, env)];
        if (!f) throw new Trap('null', e.p); return this.run(f, args.map((x) => this.ev(x, env)));
      }
      default: throw new Error('interp ' + e.k);
    }
  }
  fresh(e, fill) { const a = this.alloc(e.t.size, alignOf(e.t)); new Uint8Array(this.buf, a, e.t.size).fill(0); fill(a); return a; }
  temp(e, env) { return this.ev(e, env); }
}
