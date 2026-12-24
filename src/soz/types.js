// Söz: names and types. Annotates the tree in place: e.t is the type, e.cv a compile-time number, names point to their symbol.
import { SozError } from './parse.js';

const mk = (k, x) => ({ k, ...x });
export const T = {
  i32: mk('int', { bits: 32, signed: true, size: 4, name: 'i32' }), u32: mk('int', { bits: 32, signed: false, size: 4, name: 'u32' }),
  i16: mk('int', { bits: 16, signed: true, size: 2, name: 'i16' }), u16: mk('int', { bits: 16, signed: false, size: 2, name: 'u16' }),
  i8: mk('int', { bits: 8, signed: true, size: 1, name: 'i8' }), u8: mk('int', { bits: 8, signed: false, size: 1, name: 'u8' }),
  bool: mk('bool', { size: 1, name: 'bool' }), void: mk('void', { size: 0, name: 'nothing' }), null: mk('null', { size: 4, name: 'null' }),
};
export const alignOf = (t) => (t.k === 'arr' ? alignOf(t.of) : t.k === 'struct' ? t.align : t.k === 'slice' ? 4 : t.size);
const ptrs = new Map(), slices = new Map();
export const ptrTo = (t) => { if (!ptrs.has(t)) ptrs.set(t, mk('ptr', { to: t, size: 4, get name() { return '*' + t.name; } })); return ptrs.get(t); };
export const sliceOf = (t) => { if (!slices.has(t)) slices.set(t, mk('slice', { of: t, size: 8, get name() { return '[]' + t.name; } })); return slices.get(t); };
const arrOf = (t, n) => { t.arrs ??= new Map(); if (!t.arrs.has(n)) t.arrs.set(n, mk('arr', { of: t, n, size: t.size * n, name: `[${n}]${t.name}` })); return t.arrs.get(n); };
export const isMem = (t) => t.k === 'struct' || t.k === 'arr';
export const narrow = (t, v) => {
  if (t.k === 'bool') return v ? 1 : 0;
  if (t.k !== 'int' || t.bits === 32) return v | 0;
  return t.signed ? v << 32 - t.bits >> 32 - t.bits : v & (1 << t.bits) - 1;
};
const same = (a, b) => a === b || (a.k === 'fn' && b.k === 'fn' && a.params.length === b.params.length && a.params.every((p, i) => same(p, b.params[i])) && same(a.ret, b.ret));

/** files: Map name -> declarations, already in load order. Returns the program with resolved symbols. */
export function check(decls) {
  const names = new Map(), fail = (m, p) => { throw new SozError(m, p); };
  const define = (name, s, p) => { if (names.has(name) || T[name]) fail(`"${name}" is already defined`, p); names.set(name, s); return s; };
  const prog = { fns: [], globals: [], notes: [], structs: [] };
  for (const d of decls) {
    if (d.k === 'const') define(d.name, { k: 'const', d }, d.p);
    if (d.k === 'struct') { const t = mk('struct', { name: d.name, d, size: -1 }); prog.structs.push(t); define(d.name, { k: 'type', t }, d.p); }
    if (d.k === 'enum') define(d.name, { k: 'type', t: mk('enum', { name: d.name, d, size: 4, items: new Map() }) }, d.p);
    if (d.k === 'global') define(d.name, { k: 'global', name: d.name, d, t: null }, d.p);
    if (d.k === 'fn') define(d.name, { k: 'fn', name: d.name, d, t: null }, d.p);
  }
  const constOf = (s, p) => {
    if (s.busy) fail('this constant depends on itself', p);
    if (s.t === undefined) { s.busy = true; const e = s.d.e, want = s.d.ty ? type(s.d.ty) : null; expr(e, null, want); if (want) coerce(s.d, 'e', want); if (s.d.e.cv === undefined) fail(`"${s.d.name}" is not known at compile time`, s.d.p); s.t = s.d.e.t; s.v = s.d.e.cv; s.lit = !want && e.lit; s.busy = false; }
    return s;
  };
  function layout(t, p) {
    if (t.k === 'arr') return layout(t.of, p);
    if (t.k !== 'struct' || t.size >= 0) return;
    if (t.busy) fail(`struct ${t.name} contains itself`, p);
    t.busy = true; t.fields = new Map(); let at = 0, al = 1;
    for (const f of t.d.fields) {
      const ft = type(f.ty); layout(ft, f.p); const a = alignOf(ft); at = Math.ceil(at / a) * a;
      if (t.fields.has(f.name)) fail(`field "${f.name}" appears twice`, f.p);
      t.fields.set(f.name, { t: ft, off: at, name: f.name }); at += ft.size; al = Math.max(al, a);
    }
    t.align = al; t.size = Math.ceil(at / al) * al; t.busy = false;
  }
  function type(n) {
    switch (n.k) {
      case 'ptr': return ptrTo(type(n.to));
      case 'slice': { const t = type(n.of); layout(t, n.p); return sliceOf(t); }
      case 'arr': { const t = type(n.of); layout(t, n.p); expr(n.n, null, T.i32); if (n.n.cv === undefined || n.n.cv < 0) fail('array length must be a known number', n.p); return arrOf(t, n.n.cv); }
      case 'fn': return mk('fn', { params: n.params.map(type), ret: n.ret ? type(n.ret) : T.void, size: 4, name: 'fn' });
      default: {
        if (T[n.name] && n.name !== 'null' && n.name !== 'void') return T[n.name];
        const s = names.get(n.name); if (s?.k !== 'type') fail(`"${n.name}" is not a type`, n.p); return s.t;
      }
    }
  }
  for (const s of names.values()) if (s.k === 'type' && s.t.k === 'enum') { let v = 0; for (const it of s.t.d.items) { if (it.e) { expr(it.e, null, T.i32); if (it.e.cv === undefined) fail('must be a known number', it.p); v = it.e.cv; } s.t.items.set(it.name, v++); } }
  for (const t of prog.structs) layout(t, t.d.p);
  for (const s of names.values()) if (s.k === 'fn') {
    const params = s.d.params.map((p) => { const t = type(p.ty); if (isMem(t)) fail('structs and arrays are passed by pointer or slice', p.p); return t; });
    const ret = s.d.ret ? type(s.d.ret) : T.void; if (isMem(ret)) fail('structs and arrays cannot be returned; pass a pointer to fill', s.d.p);
    s.t = mk('fn', { params, ret, size: 4, name: 'fn' }); if (s.d.body) prog.fns.push(s);
  }
  for (const s of names.values()) if (s.k === 'global') {
    const ty = s.d.ty ? type(s.d.ty) : null;
    if (s.d.e) { expr(s.d.e, null, ty); if (ty) coerce(s.d, 'e', ty); }
    s.t = ty || s.d.e.t; layout(s.t, s.d.p); prog.globals.push(s);
  }

  /** Makes holder[key] fit type `to`, or reports why not. */
  function coerce(h, key, to) {
    const e = h[key], t = e.t;
    if (same(t, to)) return;
    if (e.lit && to.k === 'int') { if (to.bits === 32 ? e.cv >= -2147483648 && e.cv <= 4294967295 : narrow(to, e.cv) === e.cv) { e.t = to; e.cv |= 0; e.lit = false; return; } fail(`${e.cv} does not fit in ${to.name}`, e.p); }
    if (t.k === 'int' && to.k === 'int' && t.bits < to.bits && (to.signed || !t.signed)) { h[key] = { k: 'widen', e, t: to, p: e.p, cv: e.cv }; return; }
    if (t.k === 'null' && (to.k === 'ptr' || to.k === 'fn')) { e.t = to; return; }
    if (t.k === 'arr' && to.k === 'slice' && same(t.of, to.of)) { needAddr(e); h[key] = { k: 'toslice', e, t: to, p: e.p }; return; }
    fail(`expected ${to.name}, found ${t.name}`, e.p);
  }
  function needAddr(e) { let r = e; while (r.k === 'field' && r.e.t.k !== 'ptr' || r.k === 'index' && r.e.t.k === 'arr') r = r.e; if (r.k === 'id' && r.s.k === 'local') r.s.mem = true; }
  function isLv(e) { return e.k === 'id' ? e.s.k === 'local' || e.s.k === 'global' : e.k === 'un' ? e.op === '*' : e.k === 'field' ? !e.isLen && (e.e.t.k === 'ptr' || isLv(e.e)) : e.k === 'index'; }
  function canSet(e) { let r = e; while (r.k === 'field' && r.e.t.k !== 'ptr' || r.k === 'index' && r.e.t.k === 'arr') r = r.e; return !(r.k === 'id' && r.s.k === 'local' && !r.s.mut); }
  function num(e, v, t, lit) { e.cv = v; e.t = t; e.lit = lit; }
  function rvalue(h, key, sc, want) { expr(h[key], sc, want); const t = h[key].t; if (t.k === 'void') fail('this gives no value', h[key].p); return t; }

  function arith(e, sc, want) {
    const { op } = e, cmp = ['==', '!=', '<', '<=', '>', '>='].includes(op), logic = op === '&&' || op === '||', shift = op === '<<' || op === '>>';
    if (logic) { for (const k of ['a', 'b']) { if (rvalue(e, k, sc, T.bool).k !== 'bool') fail(`"${op}" needs true/false values`, e[k].p); } e.t = T.bool; if (e.a.cv !== undefined && e.b.cv !== undefined) e.cv = op === '&&' ? e.a.cv & e.b.cv : e.a.cv | e.b.cv; return; }
    rvalue(e, 'a', sc, cmp ? null : want); rvalue(e, 'b', sc, cmp ? e.a.t : want);
    const A = e.a.t, B = e.b.t;
    if (!shift && e.a.lit && !e.b.lit && B.k === 'enum') fail('compare an enum with one of its names', e.p);
    if ((A.k === 'ptr' || A.k === 'null') && (B.k === 'ptr' || B.k === 'null') && (op === '==' || op === '!=')) { if (A.k === 'null') coerce(e, 'a', B); else coerce(e, 'b', A); e.ct = T.u32; e.t = T.bool; return; }
    if (A.k === 'ptr' && (op === '+' || op === '-') && B.k === 'int') { if (B.bits < 32) coerce(e, 'b', T.i32); e.b.lit = false; e.t = A; e.ptr = true; return; }
    if (cmp && (A.k === 'enum' || A.k === 'bool') && same(A, B)) { e.ct = T.i32; e.t = T.bool; if (e.a.cv !== undefined && e.b.cv !== undefined) e.cv = calc(op, e.a.cv, e.b.cv, T.i32); return; }
    if (A.k !== 'int' || B.k !== 'int') fail(`"${op}" does not work on ${A.name} and ${B.name}`, e.p);
    let t;
    if (shift) { t = A.bits < 32 && !e.a.lit ? T.i32 : e.a.lit && want?.k === 'int' && want.bits === 32 ? want : A.bits < 32 ? T.i32 : A; if (!e.b.lit && B.bits < 32) coerce(e, 'b', T.i32); }
    else if (e.a.lit && e.b.lit) t = T.i32;
    else if (e.a.lit) t = B.bits < 32 ? T.i32 : B; else if (e.b.lit) t = A.bits < 32 ? T.i32 : A;
    else if (A.bits < 32 && B.bits < 32) t = T.i32; else if (A.bits < 32) t = B; else if (B.bits < 32) t = A;
    else { t = A; if (A !== B) fail(`${A.name} and ${B.name} do not mix; convert one with "as"`, e.p); }
    const lit = e.a.lit && (e.b.lit || shift), cv = e.a.cv !== undefined && e.b.cv !== undefined;
    if (!lit) { coerce(e, 'a', t); if (!shift) coerce(e, 'b', t); }
    e.ct = t; e.t = cmp ? T.bool : t;
    if (cv) { if ((op === '/' || op === '%') && !e.b.cv) fail('division by zero', e.p); e.cv = lit && !cmp ? calcLit(op, e.a.cv, e.b.cv) : calc(op, e.a.cv, e.b.cv, t); e.lit = lit && !cmp; }
  }
  function calcLit(op, a, b) { const v = { '+': a + b, '-': a - b, '*': a * b, '/': Math.trunc(a / b), '%': a % b, '&': a & b, '|': a | b, '^': a ^ b, '<<': a * 2 ** b, '>>': Math.floor(a / 2 ** b) }[op]; return v; }

  function expr(e, sc, want = null) {
    switch (e.k) {
      case 'num': num(e, e.v, want?.k === 'int' && narrowFits(want, e.v) ? want : T.i32, true); return;
      case 'bool': num(e, e.v, T.bool, false); return;
      case 'null': e.t = want?.k === 'ptr' || want?.k === 'fn' ? want : T.null; e.cv = 0; return;
      case 'str': e.t = sliceOf(T.u8); return;
      case 'sizeof': { const t = type(e.ty); layout(t, e.p); num(e, t.size, T.i32, true); return; }
      case 'id': {
        const s = sc?.get(e.name) || names.get(e.name); if (!s || s.k === 'type') fail(`"${e.name}" is not defined`, e.p);
        e.s = s;
        if (s.k === 'const') { constOf(s, e.p); num(e, s.v, s.t, s.lit); return; }
        if (s.k === 'global' && !s.t) fail('globals cannot depend on later globals', e.p);
        if (s.k === 'fn') s.taken = true;
        e.t = s.t; return;
      }
      case 'un': {
        if (e.op === '&') { expr(e.e, sc); if (!isLv(e.e)) fail('this has no address', e.p); needAddr(e.e); e.t = ptrTo(e.e.t); return; }
        if (e.op === '*') { expr(e.e, sc); if (e.e.t.k !== 'ptr') fail(`"*" needs a pointer, found ${e.e.t.name}`, e.p); e.t = e.e.t.to; return; }
        rvalue(e, 'e', sc, want); const t = e.e.t;
        if (e.op === '!') { if (t.k !== 'bool') fail('"!" needs a true/false value', e.p); e.t = t; if (e.e.cv !== undefined) e.cv = e.e.cv ^ 1; return; }
        if (t.k !== 'int') fail(`"${e.op}" needs a number`, e.p);
        if (!e.e.lit && t.bits < 32) coerce(e, 'e', T.i32);
        e.t = e.e.t; if (e.e.cv !== undefined) { e.lit = e.e.lit; e.cv = e.op === '-' ? -e.e.cv : ~e.e.cv; if (!e.lit) e.cv |= 0; else if (e.op === '-') e.t = T.i32; } return;
      }
      case 'bin': arith(e, sc, want); return;
      case 'cast': {
        const t = type(e.ty); expr(e.e, sc, t); const f = e.e.t;
        const scalar = (x) => ['int', 'bool', 'ptr', 'enum', 'null', 'fn'].includes(x.k); if (!scalar(f) || !scalar(t)) fail(`${f.name} cannot become ${t.name}`, e.p);
        e.t = t; if (e.e.cv !== undefined && t.k !== 'ptr') e.cv = narrow(t, e.e.cv); return;
      }
      case 'field': {
        if (e.e.k === 'id' && !sc?.get(e.e.name)) { const s = names.get(e.e.name); if (s?.k === 'type' && s.t.k === 'enum') { if (!s.t.items.has(e.name)) fail(`${s.t.name} has no "${e.name}"`, e.p); num(e, s.t.items.get(e.name), s.t, false); return; } }
        expr(e.e, sc); let t = e.e.t; if (t.k === 'ptr') t = t.to;
        if (e.name === 'len' && (t.k === 'slice' || t.k === 'arr')) { e.isLen = true; e.t = T.i32; if (t.k === 'arr') num(e, t.n, T.i32, false); return; }
        if (e.name === 'ptr' && t.k === 'slice') { e.isPtr = e.isLen = true; e.t = ptrTo(t.of); return; }
        if (t.k !== 'struct') fail(`${t.name} has no fields`, e.p);
        const f = t.fields.get(e.name); if (!f) fail(`${t.name} has no field "${e.name}"`, e.p);
        e.f = f; e.t = f.t; return;
      }
      case 'index': {
        expr(e.e, sc); rvalue(e, 'i', sc, T.i32); let t = e.e.t; if (e.i.t.k !== 'int') fail('an index is a number', e.i.p); if (e.i.t.bits < 32) coerce(e, 'i', T.i32); e.i.lit = false; if (e.i.cv !== undefined) e.i.cv |= 0;
        if (t.k === 'ptr' && t.to.k === 'arr') { e.e = { k: 'un', op: '*', e: e.e, t: t.to, p: e.p }; t = t.to; }
        if (t.k !== 'arr' && t.k !== 'slice' && t.k !== 'ptr') fail(`${t.name} cannot be indexed`, e.p);
        if (t.k === 'arr' && e.i.cv !== undefined && e.i.cv >>> 0 >= t.n) fail(`index ${e.i.cv} is outside ${t.name}`, e.p);
        if (t.k === 'arr' && e.e.k === 'id' && e.e.s.k === 'local') e.e.s.mem = true;
        e.t = t.k === 'ptr' ? t.to : t.of; return;
      }
      case 'range': {
        expr(e.e, sc); let t = e.e.t; if (t.k === 'ptr' && t.to.k === 'arr') { e.e = { k: 'un', op: '*', e: e.e, t: t.to, p: e.p }; t = t.to; }
        for (const k of ['a', 'b']) if (e[k]) { rvalue(e, k, sc, T.i32); coerce(e, k, T.i32); }
        if (t.k === 'ptr') { if (!e.b) fail('a slice of a pointer needs an end', e.p); e.t = sliceOf(t.to); return; }
        if (t.k === 'arr') { needAddr(e.e); e.t = sliceOf(t.of); return; }
        if (t.k !== 'slice') fail(`${t.name} cannot be sliced`, e.p); e.t = t; return;
      }
      case 'lit': {
        const s = names.get(e.name); if (s?.k !== 'type' || s.t.k !== 'struct') fail(`"${e.name}" is not a struct`, e.p);
        const seen = new Set(); for (const f of e.fields) { const d = s.t.fields.get(f.name); if (!d) fail(`${e.name} has no field "${f.name}"`, f.p); if (seen.has(f.name)) fail(`field "${f.name}" is given twice`, f.p); seen.add(f.name); f.f = d; expr(f.e, sc, d.t); coerce(f, 'e', d.t); }
        for (const n of s.t.fields.keys()) if (!seen.has(n)) fail(`field "${n}" is missing`, e.p);
        e.t = s.t; return;
      }
      case 'list': {
        const of = want?.k === 'arr' || want?.k === 'slice' ? want.of : null; let t = of;
        for (let j = 0; j < e.items.length; j++) { expr(e.items[j], sc, t); t ??= e.items[j].t; coerce(e.items, j, t); }
        if (!t) fail('an empty list needs a type', e.p); e.t = arrOf(t, e.items.length); return;
      }
      case 'fill': { const of = want?.k === 'arr' ? want.of : null; expr(e.e, sc, of); const t = of || e.e.t; coerce(e, 'e', t); expr(e.n, sc, T.i32); if (e.n.cv === undefined) fail('the count must be a known number', e.p); e.t = arrOf(t, e.n.cv); return; }
      case 'call': {
        if (e.f.k === 'id' && !sc?.get(e.f.name)) { const s = names.get(e.f.name); if (s?.k === 'fn') { e.f.s = s; e.f.t = s.t; s.used = true; } else expr(e.f, sc); } else expr(e.f, sc);
        const t = e.f.t; if (t.k !== 'fn') fail('this is not a function', e.p);
        if (t.params.length !== e.args.length) fail(`expected ${t.params.length} arguments, found ${e.args.length}`, e.p);
        t.params.forEach((pt, j) => { rvalue(e.args, j, sc, pt); coerce(e.args, j, pt); }); e.t = t.ret; return;
      }
      default: fail('unexpected ' + e.k, e.p);
    }
  }
  function narrowFits(t, v) { return (t.bits === 32 ? (t.signed ? v <= 2147483647 : true) : narrow(t, v) === v); }

  /** Notes: //? tr: text with {name.field}. Each hole becomes a symbol plus a path of offsets. */
  function note(list, sc, p, end) {
    const n = { text: {}, holes: [], p, end };
    for (const l of list) {
      n.text[l.lang] = l.text.replace(/\{([\w.]+)(?::(\w+))?\}/g, (_, path, fmt) => {
        const parts = path.split('.'), s = sc.get(parts[0]) || names.get(parts[0]); if (!s) fail(`"${parts[0]}" in the note is not defined`, l.p);
        const root = { k: 'id', name: parts[0], p: l.p }; let e = root; for (const f of parts.slice(1)) e = { k: 'field', e, name: f, p: l.p };
        expr(e, sc); const key = path + ':' + (fmt || ''); let i = n.holes.findIndex((h) => h.key === key); if (i < 0) i = n.holes.push({ key, e, t: e.t, fmt }) - 1; return `{${i}}`;
      });
    }
    prog.notes.push(n); return n;
  }
  class Scope { constructor(up) { this.up = up; this.m = new Map(); } get(n) { return this.m.get(n) || this.up?.get(n); } }
  for (const f of prog.fns) {
    const top = new Scope(null); f.locals = []; let loops = 0;
    const local = (sc, name, t, mut, p) => { if (sc.m.has(name)) fail(`"${name}" is already defined here`, p); const s = { k: 'local', name, t, mut, mem: isMem(t), id: f.locals.length }; f.locals.push(s); sc.m.set(name, s); return s; };
    f.params = f.d.params.map((p, j) => local(top, p.name, f.t.params[j], false, p.p));
    if (f.d.notes) f.note = note(f.d.notes, top, f.d.p, f.d.body.end);
    const block = (b, up) => { const sc = new Scope(up); let done = false; for (const s of b.body) { if (done) fail('this line is never reached', s.p); done = stmt(s, sc); } return done; };
    /** Returns true when control never continues after the statement. */
    const stmt = (s, sc) => {
      const before = s.notes && s.k !== 'var' ? note(s.notes, sc, s.p, s.end) : null; let done = false; if (before) before.after = s.k === 'assign' || s.k === 'expr';
      switch (s.k) {
        case 'var': {
          const ty = s.ty ? type(s.ty) : null; if (ty) layout(ty, s.p);
          if (s.e) { expr(s.e, sc, ty); if (s.e.t.k === 'void' || s.e.t.k === 'null' && !ty) fail('this gives no value', s.e.p); if (ty) coerce(s, 'e', ty); else if (s.e.lit) coerce(s, 'e', T.i32); }
          let t = ty || s.e.t; if (!ty && t.k === 'int' && t.bits < 32 && s.mut) { t = T.i32; coerce(s, 'e', t); }
          s.s = local(sc, s.name, t, s.mut, s.p); if (s.notes) (s.note = note(s.notes, sc, s.p, s.end)).after = true; return false;
        }
        case 'assign': {
          expr(s.to, sc); if (!isLv(s.to)) fail('this cannot be assigned to', s.p); if (!canSet(s.to)) fail('"let" values do not change; use "var"', s.p);
          const t = s.to.t;
          if (s.op) { const b = { k: 'bin', op: s.op, a: { k: 'old', t, p: s.p }, b: s.e, p: s.p }; s.bin = b; checkOp(b, sc, t); } else { rvalue(s, 'e', sc, t); coerce(s, 'e', t); }
          break;
        }
        case 'expr': expr(s.e, sc); break;
        case 'if': { condition(s, sc); const a = block(s.a, sc), b = s.b ? block(s.b, sc) : false; done = a && b; break; }
        case 'while': condition(s, sc); loops++; block(s.body, sc); loops--; done = s.c.cv === 1 && !hasBreak(s.body); break;
        case 'for': {
          rvalue(s, 'a', sc, T.i32); rvalue(s, 'b', sc, T.i32); coerce(s, 'a', T.i32); coerce(s, 'b', T.i32);
          const in2 = new Scope(sc); s.s = local(in2, s.name, T.i32, false, s.p); loops++; block(s.body, in2); loops--; break;
        }
        case 'match': {
          const t = rvalue(s, 'e', sc); if (t.k === 'int' && t.bits < 32) coerce(s, 'e', T.i32); else if (t.k !== 'int' && t.k !== 'enum') fail('match works on numbers and enums', s.p);
          const seen = new Set(); let other = false; done = true;
          for (const a of s.arms) {
            if (other) fail('nothing can follow "else"', a.p); other = a.other;
            for (let j = 0; j < a.vals.length; j++) { expr(a.vals[j], sc, s.e.t); coerce(a.vals, j, s.e.t); const v = a.vals[j].cv; if (v === undefined) fail('must be a known value', a.p); if (seen.has(v)) fail('this value already has a branch', a.p); seen.add(v); }
            if (!block(a.body, sc)) done = false;
          }
          if (!other) { if (s.e.t.k !== 'enum' || seen.size < s.e.t.items.size) { if (s.e.t.k === 'enum') fail(`match does not cover ${[...s.e.t.items].filter(([, v]) => !seen.has(v)).map(([n]) => n).join(', ')}`, s.p); done = false; } }
          break;
        }
        case 'break': case 'continue': if (!loops) fail(`"${s.k}" outside a loop`, s.p); done = true; break;
        case 'return':
          if (s.e) { if (f.t.ret.k === 'void') fail('this function returns nothing', s.p); rvalue(s, 'e', sc, f.t.ret); coerce(s, 'e', f.t.ret); } else if (f.t.ret.k !== 'void') fail(`expected a ${f.t.ret.name} to return`, s.p);
          done = true; break;
        case 'block': done = block(s, sc); break;
      }
      if (before) s.note = before; return done;
    };
    const checkOp = (b, sc, t) => {
      // the target acts as the left side; small targets wrap
      const holder = { ...b, a: { k: 'id', name: '', p: b.p } }; const real = expr;
      if (t.k !== 'int' && t.k !== 'ptr' && t.k !== 'bool') fail(`"${b.op}=" does not work on ${t.name}`, b.p);
      real(b.b, sc, t.k === 'ptr' ? T.i32 : t); if (b.b.t.k === 'void') fail('this gives no value', b.b.p);
      void holder;
      if (t.k === 'ptr') { if (b.op !== '+' && b.op !== '-') fail('pointers only move with + and -', b.p); coerce(b, 'b', T.i32); b.ptr = true; b.t = t; return; }
      if (t.k === 'bool') { if (!['&', '|', '^'].includes(b.op)) fail(`"${b.op}=" does not work on bool`, b.p); coerce(b, 'b', T.bool); b.ct = T.i32; b.t = T.bool; return; }
      b.ct = t.bits < 32 ? T.i32 : t; const shift = b.op === '<<' || b.op === '>>';
      if (b.b.lit) coerce(b, 'b', shift ? T.i32 : b.ct); else if (b.b.t.k !== 'int') fail('expected a number', b.b.p); else if (b.b.t.bits < 32) coerce(b, 'b', shift ? T.i32 : b.ct); else if (!shift && b.b.t !== b.ct) fail(`${b.ct.name} and ${b.b.t.name} do not mix; convert one with "as"`, b.p);
      b.t = t;
    };
    const condition = (s, sc) => { expr(s.c, sc, T.bool); if (s.c.t.k !== 'bool') fail(`a condition is true or false, found ${s.c.t.name}`, s.c.p); };
    const hasBreak = (n) => n.body.some((s) => s.k === 'break' || (s.k === 'if' && (hasBreak(s.a) || (s.b && hasBreak(s.b)))) || (s.k === 'block' && hasBreak(s)) || (s.k === 'match' && s.arms.some((a) => hasBreak(a.body))));
    const done = block(f.d.body, top); f.falls = !done;
    if (!done && f.t.ret.k !== 'void') fail(`"${f.name}" can end without returning a value`, f.d.p);
  }
  prog.names = names; return prog;
}

/** Arithmetic with machine semantics on normalised 32-bit values. */
export function calc(op, a, b, t) {
  const s = t.signed !== false;
  switch (op) {
    case '+': return a + b | 0;
    case '-': return a - b | 0;
    case '*': return Math.imul(a, b);
    case '/': return s ? a / b | 0 : (a >>> 0) / (b >>> 0) | 0;
    case '%': return s ? a % b | 0 : (a >>> 0) % (b >>> 0) | 0;
    case '&': return a & b;
    case '|': return a | b;
    case '^': return a ^ b;
    case '<<': return a << (b & 31);
    case '>>': return s ? a >> (b & 31) : a >>> (b & 31) | 0;
    case '==': return a === b ? 1 : 0;
    case '!=': return a !== b ? 1 : 0;
    case '<': return (s ? a < b : a >>> 0 < b >>> 0) ? 1 : 0;
    case '<=': return (s ? a <= b : a >>> 0 <= b >>> 0) ? 1 : 0;
    case '>': return (s ? a > b : a >>> 0 > b >>> 0) ? 1 : 0;
    default: return (s ? a >= b : a >>> 0 >= b >>> 0) ? 1 : 0;
  }
}
