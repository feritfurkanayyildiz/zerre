// Tel: the language the processor is written in. One clock, one reset, widths must match, every wire is always driven.
import { lex, SozError } from '../soz/parse.js';
import { Net, mask } from './net.js';

const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!=', '<', '<=', '>', '>='], ['<<', '>>'], ['+', '-']]; // comparing binds tighter than combining bits
export function parseTel(src, file = 0) {
  const toks = lex(src, file); let i = 0; const cur = () => toks[i], is = (t) => toks[i].t === t, fail = (m, p = cur().p) => { throw new SozError(m, p); };
  const eat = (t) => { if (!is(t)) fail(`expected ${t}, found ${cur().v ?? cur().t}`); return toks[i++]; }, opt = (t) => is(t) && !!++i, name = () => eat('id').v;
  let noCall = false; const list = (end, item) => { const o = []; while (!is(end)) { o.push(item()); if (!opt(',')) break; } eat(end); return o; };
  const cond = () => { const s = noCall; noCall = true; const e = expr(); noCall = s; return e; };
  function primary() {
    const t = cur(), p = t.p; switch (t.t) {
      case 'num': i++; return { k: 'int', v: t.v, p }; case 'true': i++; return { k: 'int', v: 1, w: 1, p }; case 'false': i++; return { k: 'int', v: 0, w: 1, p };
      case '(': { i++; const s = noCall; noCall = false; const e = expr(); noCall = s; eat(')'); return e; }
      case '{': i++; return { k: 'cat', parts: list('}', expr), p };
      case 'if': { i++; const c = cond(); eat('{'); const a = expr(); eat('}'); eat('else'); if (is('if')) return { k: 'if', c, a, b: primary(), p }; eat('{'); const b = expr(); eat('}'); return { k: 'if', c, a, b, p }; }
      case 'match': { i++; const e = cond(); eat('{'); const arms = []; while (!opt('}')) { let keys = null; if (!opt('else')) { keys = [expr()]; while (opt(',')) keys.push(expr()); } eat('=>'); arms.push({ keys, e: expr() }); opt(','); } return { k: 'match', e, arms, p }; }
      case 'id': { i++; if (is('(')) { i++; const s = noCall; noCall = false; const named = toks[i + 1]?.t === ':'; const a = list(')', () => (named ? [name(), eat(':'), expr()] : expr())); noCall = s; return { k: 'call', f: t.v, a, named, p }; } return { k: 'id', name: t.v, p }; }
      default: fail(`expected a value, found ${t.v ?? t.t}`);
    }
  }
  function postfix() { let e = primary(); for (;;) { const p = cur().p; if (is('[') && !cur().nl) { i++; const hi = expr(), lo = opt(':') ? expr() : null; eat(']'); e = { k: 'bits', e, hi, lo, p }; } else if (is('.')) { i++; e = { k: 'field', e, name: name(), p }; } else return e; } }
  function unary() { const p = cur().p; if (is('~') || is('!')) { i++; return { k: 'not', e: unary(), p }; } return postfix(); }
  function expr(l = 0) { if (l === LEVELS.length) return unary(); let a = expr(l + 1); while (LEVELS[l].includes(cur().t) && !(cur().nl && l === 7)) { const t = toks[i++]; a = { k: 'bin', op: t.t, a, b: expr(l + 1), p: t.p }; } return a; }
  const block = () => { eat('{'); const o = []; while (!opt('}')) o.push(stmt()); return o; };
  function stmt() {
    const t = cur(), p = t.p; if (is('let')) { i++; const n = name(); eat('='); return { k: 'let', name: n, e: expr(), p }; } if (is('var')) { i++; const n = name(); eat('='); return { k: 'var', name: n, e: expr(), p }; }
    if (is('match')) { i++; const e = cond(); eat('{'); const arms = []; while (!opt('}')) { let keys = null; if (!opt('else')) { keys = [expr()]; while (opt(',')) keys.push(expr()); } eat('=>'); arms.push({ keys, body: is('{') ? block() : [stmt()] }); } return { k: 'match', e, arms, p }; }
    if (is('in')) { i++; const names = [name()]; while (opt(',')) names.push(name()); eat(':'); return { k: 'in', names, w: expr(), p }; }
    if (t.t === 'id' && (t.v === 'out' || t.v === 'wire') && toks[i + 1].t === 'id') { i++; const names = [name()]; while (opt(',')) names.push(name()); eat(':'); return { k: t.v, names, w: expr(), p }; }
    if (t.t === 'id' && t.v === 'reg' && toks[i + 1].t === 'id') { i++; const names = [name()]; while (opt(',')) names.push(name()); eat(':'); const w = expr(); return { k: 'reg', names, w, init: opt('=') ? expr() : null, p }; }
    if (t.t === 'id' && t.v === 'when') { i++; const c = cond(), a = block(); let b = []; if (opt('else')) b = cur().v === 'when' ? [stmt()] : block(); return { k: 'when', c, a, b, p }; }
    const n = name(); eat('='); return { k: 'set', name: n, e: expr(), p };
  }
  const file_ = { consts: new Map(), modules: new Map(), macros: new Map() };
  while (!is('eof')) {
    const t = cur(); if (is('const')) { i++; const n = name(); eat('='); file_.consts.set(n, { e: expr(), p: t.p }); } else if (is('enum')) { i++; const n = name(); eat('{'); const items = list('}', name); file_.consts.set(n, { items: new Map(items.map((x, k) => [x, k])), w: Math.max(1, Math.ceil(Math.log2(items.length))), p: t.p }); } else if (t.v === 'module' || t.v === 'macro') { i++; const n = name(); (t.v === 'module' ? file_.modules : file_.macros).set(n, { name: n, body: block(), p: t.p, end: toks[i - 1].p }); } else fail(`expected a module, found ${t.v ?? t.t}`);
  } return file_;
}

/** Builds the flat circuit of `top`. */
export function elaborate(ast, top) {
  const net = new Net(), fail = (m, p) => { throw new SozError(m, p); }, UN = -1;
  function constant(e, env) { const v = value(e, env); if (v.int === undefined) fail('this must be a constant', e.p); return v.int; }
  /** A value is { n } (a signal) or { int } (a number that takes the width it is used with). */
  const fit = (v, w, p) => { if (v.n !== undefined) { if (net.w(v.n) !== w) fail(`${net.w(v.n)} bits do not fit ${w}`, p); return v.n; } if (v.int === undefined) fail('this is not a value', p); if (v.w && v.w !== w) fail(`${v.w} bits do not fit ${w}`, p); if (w < 32 && (v.int > mask(w) || v.int < -(2 ** (w - 1)))) fail(`${v.int} does not fit ${w} bits`, p); return net.const(v.int, w); };
  const pair = (a, b, p) => { if (a.n === undefined && b.n === undefined) { const w = a.w || b.w; if (!w) return null; return [fit(a, w, p), fit(b, w, p)]; } return a.n !== undefined ? [a.n, fit(b, net.w(a.n), p)] : [fit(a, net.w(b.n), p), b.n]; };
  const sig = (v, p) => { if (v.n !== undefined) return v.n; if (v.w) return net.const(v.int, v.w); fail('the width of this number is not known', p); }, bit = (v, p) => (v.n === undefined ? fit(v, 1, p) : net.w(v.n) === 1 ? v.n : fail('a condition must be one bit', p));
  function shift(a, s, left, p) { const w = net.w(a); if (s.n === undefined) { const k = s.int; if (k >= w) return net.const(0, w); if (!k) return a; return left ? net.cat([net.const(0, k), net.slice(a, 0, w - k)]) : net.cat([net.slice(a, k, w - k), net.const(0, k)]); } let r = a; for (let k = 0; k < net.w(s.n); k++) r = net.mux(net.slice(s.n, k, 1), shift(r, { int: 2 ** k }, left, p), r); return r; }
  function value(e, env) {
    const p = e.p; switch (e.k) {
      case 'int': return { int: e.v, w: e.w };
      case 'id': { const v = env.get(e.name) ?? env.get('=' + e.name); if (v !== undefined) { if (v.n === UN) fail(`"${e.name}" has no value yet`, p); return v; } const c = ast.consts.get(e.name); if (!c) fail(`"${e.name}" is not defined`, p); if (c.items) return { items: c }; return value(c.e, new Map()); }
      case 'field': { const o = value(e.e, env); if (o.items) { if (!o.items.items.has(e.name)) fail(`no "${e.name}" here`, p); return { int: o.items.items.get(e.name), w: o.items.w }; } const v = o.outs?.get(e.name); if (v === undefined) fail(`no output "${e.name}"`, p); return { n: v }; }
      case 'not': { const a = value(e.e, env); if (a.n === undefined) return a.w ? { int: ~a.int & mask(a.w), w: a.w } : { int: ~a.int }; return { n: net.not(a.n) }; }
      case 'cat': return { n: net.cat(e.parts.map((q) => sig(value(q, env), q.p)).reverse()) };
      case 'bits': { const a = sig(value(e.e, env), p), hi = value(e.hi, env); if (hi.n !== undefined) { const r = shift(a, hi, false, p); return { n: net.slice(r, 0, 1) }; } const lo = e.lo ? constant(e.lo, env) : hi.int; if (hi.int >= net.w(a) || lo > hi.int || lo < 0) fail(`bits ${hi.int}:${lo} are outside ${net.w(a)}`, p); return { n: net.slice(a, lo, hi.int - lo + 1) }; }
      case 'if': { const c = bit(value(e.c, env), e.c.p), a = value(e.a, env), b = value(e.b, env), q = pair(a, b, p); if (!q) fail('the width of these numbers is not known', p); net.setSource(at(p)); return { n: net.mux(c, q[0], q[1]) }; }
      case 'match': { const s = value(e.e, env), arms = e.arms.map((m) => ({ keys: m.keys, v: value(m.e, env), p: m.e.p })), w = arms.map((m) => (m.v.n !== undefined ? net.w(m.v.n) : m.v.w)).find((x) => x); if (!w) fail('the width of the results is not known', p); const last = arms.at(-1); if (last.keys) fail('the last case must be else', p); let r = fit(last.v, w, last.p); for (const m of arms.slice(0, -1).reverse()) { let c = null; for (const k of m.keys) { const q = net.eq(...pair(s, value(k, env), k.p)); c = c === null ? q : net.or(c, q); } net.setSource(at(m.p)); r = net.mux(c, fit(m.v, w, m.p), r); } return { n: r }; }
      case 'call': return call(e, env);
      case 'bin': {
        const a = value(e.a, env), b = value(e.b, env); if (e.op === '<<' || e.op === '>>') { if (a.n === undefined) return { int: e.op === '<<' ? a.int * 2 ** b.int : Math.floor(a.int / 2 ** b.int) }; net.setSource(at(p)); return { n: shift(a.n, b, e.op === '<<', p) }; }
        const q = pair(a, b, p); if (!q) { const x = a.int, y = b.int; return { int: { '+': x + y, '-': x - y, '|': x | y, '&': x & y, '^': x ^ y, '==': +(x === y), '!=': +(x !== y), '<': +(x < y), '>': +(x > y), '<=': +(x <= y), '>=': +(x >= y), '&&': x && y, '||': x || y }[e.op] }; }
        const [x, y] = q; net.setSource(at(p)); const one = net.const(1, 1), zero = net.const(0, 1), lt = (s, t) => net.not(net.carry(s, net.not(t), one)); switch (e.op) { case '+': return { n: net.sum(x, y, zero) }; case '-': return { n: net.sum(x, net.not(y), one) }; case '&': return { n: net.and(x, y) }; case '|': return { n: net.or(x, y) }; case '^': return { n: net.xor(x, y) }; case '==': return { n: net.eq(x, y) }; case '!=': return { n: net.not(net.eq(x, y)) }; case '<': return { n: lt(x, y) }; case '>': return { n: lt(y, x) }; case '<=': return { n: net.not(lt(y, x)) }; case '>=': return { n: net.not(lt(x, y)) }; case '&&': return { n: net.and(bit({ n: x }, p), bit({ n: y }, p)) }; default: return { n: net.or(bit({ n: x }, p), bit({ n: y }, p)) }; }
      }
    } fail('unknown expression ' + e.k, p);
  }
  let place = null; const at = (p) => ({ ...place, p });
  function call(e, env) {
    const p = e.p, m = ast.modules.get(e.f) || ast.macros.get(e.f); if (m) { if (!e.named) fail('module inputs need names', p); return instance(m, new Map(e.a.map(([n, , x]) => [n, value(x, env)])), p, ast.macros.has(e.f)); }
    const a = e.a.map((x) => value(x, env)), s = (k) => sig(a[k], e.a[k].p); net.setSource(at(p)); switch (e.f) {
      case 'zext': { const w = a[1].int, x = s(0); return { n: w === net.w(x) ? x : net.cat([x, net.const(0, w - net.w(x))]) }; }
      case 'sext': { const w = a[1].int, x = s(0), top = net.slice(x, net.w(x) - 1, 1); return { n: net.cat([x, ...Array(w - net.w(x)).fill(top)]) }; }
      case 'rep': return { n: net.cat(Array(a[1].int).fill(s(0))) }; case 'any': return { n: net.any(s(0)) }; case 'all': return { n: net.eq(s(0), net.const(-1, net.w(s(0)))) };
      case 'add': return { n: net.sum(...pair(a[0], a[1], p), bit(a[2], p)) }; case 'carry': return { n: net.carry(...pair(a[0], a[1], p), bit(a[2], p)) };
      case 'rev': { const x = s(0), o = []; for (let k = net.w(x) - 1; k >= 0; k--) o.push(net.slice(x, k, 1)); return { n: net.cat(o) }; }
      case 'width': return { n: fit(a[0], a[1].int, p) }; default: fail(`there is no "${e.f}"`, p);
    }
  }
  function instance(m, ins, p, isMacro) {
    const outer = place, base = nameNext ?? m.name.toLowerCase(); nameNext = null; const path = outer ? `${outer.path}.${base}` : base; place = { path, mod: m.name, name: '' }; const env = new Map(), kinds = new Map(), outs = new Map(), regs = [], wires = []; const used = new Set();
    if (isMacro) { const rec = { name: m.name, path, ins: {}, outs: {} }; net.setSource(at(p)); for (const s of m.body) for (const n of s.names) { const w = constant(s.w, env); if (s.k === 'in') { if (!ins.has(n)) fail(`input "${n}" is missing`, p); rec.ins[n] = fit(ins.get(n), w, p); } else { rec.outs[n] = net.add('macro', w, [], { unique: true, macro: net.macros.length, port: n }); outs.set(n, rec.outs[n]); } } net.macros.push(rec); place = outer; return { outs }; }
    const run = (body, env2) => {
      for (const s of body) switch (s.k) {
        case 'in': for (const n of s.names) { const w = constant(s.w, env2); used.add(n); if (!outer) { net.setSource({ ...at(s.p), name: n }); const id = net.add('input', w, [], { unique: true, name: n }); net.inputs.push({ name: n, n: id, w }); env2.set(n, { n: id }); } else { if (!ins.has(n)) fail(`input "${n}" of ${m.name} is missing`, p); env2.set(n, { n: fit(ins.get(n), w, p) }); } kinds.set(n, 'in'); } break;
        case 'out': for (const n of s.names) { kinds.set(n, 'out'); env2.set('=' + n, { n: UN, w: constant(s.w, env2) }); outs.set(n, null); } break;
        case 'wire': for (const n of s.names) { const w = constant(s.w, env2); net.setSource({ ...at(s.p), name: n }); const id = net.add('wire', w, [], { unique: true, name: n }); kinds.set(n, 'wire'); env2.set(n, { n: id }); env2.set('=' + n, { n: UN, w }); wires.push([n, id]); } break;
        case 'reg': for (const n of s.names) { const w = constant(s.w, env2); net.setSource({ ...at(s.p), name: n }); const id = net.add('reg', w, [], { unique: true, name: `${path}.${n}` }); kinds.set(n, 'reg'); env2.set(n, { n: id }); env2.set('=' + n, { n: id, w }); regs.push([n, id, s.init ? (constant(s.init, env2) & mask(w)) >>> 0 : null]); } break;
        case 'let': case 'var': { if (env2.has(s.name) && kinds.has(s.name)) fail(`"${s.name}" exists already`, s.p); nameNext = s.name; place = { path, mod: m.name, name: s.name }; const v = value(s.e, env2); nameNext = null; place = { path, mod: m.name, name: '' }; kinds.set(s.name, s.k); env2.set(s.name, v); if (v.n !== undefined && net.srcs[net.nodes[v.n].src] && !net.nodes[v.n].label) net.nodes[v.n].label = `${path}.${s.name}`; break; }
        case 'set': { const k = kinds.get(s.name); if (!k || k === 'in' || k === 'let') fail(`"${s.name}" cannot be assigned`, s.p); place = { path, mod: m.name, name: s.name }; const v = value(s.e, env2); place = { path, mod: m.name, name: '' }; if (k === 'var') { const old = env2.get(s.name); env2.set(s.name, { n: fit(v, old.n !== undefined ? net.w(old.n) : old.w ?? net.w(v.n), s.p) }); } else { const w = env2.get('=' + s.name).w; env2.set('=' + s.name, { n: fit(v, w, s.p), w }); } break; }
        case 'when': { const c = bit(value(s.c, env2), s.c.p), a = new Map(env2), b = new Map(env2); run(s.a, a); run(s.b, b); merge(env2, c, a, b, s.p); break; }
        case 'match': { const v = value(s.e, env2); const go = (k, e3) => { const m2 = s.arms[k]; if (!m2) return; if (!m2.keys) return run(m2.body, e3); let c = null; for (const q of m2.keys) { const z = net.eq(...pair(v, value(q, e3), q.p)); c = c === null ? z : net.or(c, z); } const a = new Map(e3), b = new Map(e3); run(m2.body, a); go(k + 1, b); merge(e3, c, a, b, m2.body[0]?.p ?? s.p); }; go(0, env2); break; }
      }
    };
    const merge = (into, c, a, b, p2) => { for (const [k, o] of into) { const x = a.get(k), y = b.get(k); if (x === o && y === o) continue; if (x.n === undefined || y.n === undefined) { if (x.int === undefined || y.int === undefined || x.n !== undefined || y.n !== undefined) { const w = net.w(x.n ?? y.n); into.set(k, { n: net.mux(c, fit(x, w, p2), fit(y, w, p2)) }); } continue; } if (x.n === UN || y.n === UN) { into.set(k, { n: UN, w: o.w, part: true }); continue; } net.setSource({ path, mod: m.name, name: k.replace('=', ''), p: p2 }); into.set(k, { n: net.mux(c, x.n, y.n), w: o.w }); } };
    for (const n of ins.keys()) if (!m.body.some((s) => s.k === 'in' && s.names.includes(n))) fail(`${m.name} has no input "${n}"`, p);
    run(m.body, env); for (const [n, id] of wires) { const v = env.get('=' + n).n; if (v === UN) fail(`"${n}" in ${m.name} is not always driven`, m.p); net.nodes[id].args = [v]; } for (const n of outs.keys()) { const v = env.get('=' + n).n; if (v === UN) fail(`output "${n}" of ${m.name} is not always driven`, m.p); outs.set(n, v); if (!net.nodes[v].label) net.nodes[v].label = `${path}.${n}`; }
    for (const [n, id, init] of regs) { net.src = net.nodes[id].src; const next = net.resolve(env.get('=' + n).n); net.regs.push({ name: `${path}.${n}`, n: id, next: init === null ? next : net.mux(rst, net.const(init, net.w(id)), next), init: init ?? 0, reset: init !== null, w: net.w(id) }); } place = outer; return { outs };
  }
  let nameNext = null; net.setSource({ path: '', mod: top, name: 'rst', p: 0 }); const rst = net.add('input', 1, [], { unique: true, name: 'rst' }); net.inputs.push({ name: 'rst', n: rst, w: 1 }); const m = ast.modules.get(top); if (!m) fail(`there is no module ${top}`, 0); const { outs } = instance(m, new Map(), m.p, false); for (const [n, v] of outs) net.outputs.push({ name: n, n: v, w: net.w(v) });
  // wires disappear: everyone points to what drives them
  for (const x of net.nodes) if (x.op !== 'wire') x.args = x.args.map((a) => net.resolve(a)); for (const o of net.outputs) o.n = net.resolve(o.n); for (const r of net.regs) r.next = net.resolve(r.next); for (const q of net.macros) for (const k in q.ins) q.ins[k] = net.resolve(q.ins[k]); net.list = net.order(); return net;
}
