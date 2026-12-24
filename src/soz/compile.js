// Söz: the whole way from source files to an image that can be placed at any address.
import { parse, SozError, posOf } from './parse.js';
import { check, isMem } from './types.js';
import { genFn } from './ir.js';
import { optimize, improve, cleanBlocks, PASSES } from './opt.js';
import { generate } from './codegen.js';
import { assemble, encJ, splitImm } from '../machine/asm.js';

/** Interned source places. Each is { p, fn, up }: position, function, and the call it was copied into. */
class Locs {
  constructor() { this.list = [{ p: 0, fn: '', up: 0 }]; this.map = new Map(); }
  add(p, fn, up) { const k = `${p},${fn},${up}`; let i = this.map.get(k); if (i === undefined) { i = this.list.push({ p, fn, up }) - 1; this.map.set(k, i); } return i; }
  of(p, fn) { return this.add(p, fn, 0); }
  inline(l, call) { const e = this.list[l]; return this.add(e.p, e.fn, e.up ? this.inline(e.up, call) : call); }
}
/** Loads `main` and everything it uses. read(name) returns source text or null. */
export function load(main, read) {
  const files = [], decls = [], seen = new Map();
  const go = (name, p) => {
    if (seen.has(name)) return; const src = read(name); if (src === null || src === undefined) throw new SozError(`there is no file "${name}"`, p);
    const file = files.push({ name, src }) - 1; seen.set(name, file); const ds = parse(src, file);
    for (const d of ds) if (d.k === 'use') go(d.name, d.p); for (const d of ds) if (d.k !== 'use') decls.push(d);
  };
  try { go(main, 0); } catch (e) { if (e instanceof SozError) e.text = showError(e, files); throw e; } return { files, decls };
}
export const showError = (e, files) => { const q = posOf(e.p || 0), f = files?.[q.file]; return f ? `${f.name}:${q.line}:${q.col}: ${e.message}` : e.message; };

/**
 * options: entry (assembly that ends by calling main), asm (extra assembly with functions), passes, keep (names to keep).
 * Result: { bytes, bss, pcLoc, locs, notes, files, fns, symbols, traps }.
 */
export function compile(main, read, options = {}) {
  let files = null;
  try {
    const loaded = load(main, read); files = loaded.files;
    const prog = check(loaded.decls), locs = new Locs(), strings = new Map(), refs = new Set(), notes = [];
    const ctx = { locs, refs, notes, str: (v) => { const k = v.join(); if (!strings.has(k)) strings.set(k, { name: `"${strings.size}`, v }); return strings.get(k).name; } };
    const inits = prog.globals.filter((g) => g.d.e && !staticData(g)); // the rest is ready-made data
    if (inits.length) prog.fns.push(initFn(inits, prog));
    const fns = new Map(prog.fns.map((s) => [s.name, genFn(s, ctx)]));
    for (const f of fns.values()) f.loc0 = locs.of(f.p, f.name);
    const on = { ...PASSES, ...options.passes }; if (options.passes === false) for (const f of fns.values()) cleanBlocks(f); else optimize(fns, locs, on); void improve;
    // keep only what can be reached
    const asmText = (options.entry || 'call main\nebreak') + '\n' + (options.asm || ''), wanted = [...asmText.matchAll(/\bcall\s+(\w+)|\bla\s+\w+\s*,\s*(\w+)/g)].map((m) => m[1] || m[2]).filter((n) => fns.has(n));
    if (inits.length) wanted.push('__init'); const live = new Set(), todo = [...wanted, ...(options.keep || [])];
    while (todo.length) { const n = todo.pop(); if (live.has(n) || !fns.has(n)) continue; live.add(n); for (const b of fns.get(n).blocks) for (const i of b.ins) if (i.sym) todo.push(i.sym); }
    const parts = [...live].map((n) => generate(fns.get(n)));
    // layout: assembly, functions, constant text, data, zeroed data
    const at = new Map(); let pos = 0; const probe = asmText.replace(/\bcall\s+(\w+)/g, (m, n) => (fns.has(n) ? 'jal ra, 0' : m)).replace(/\bla\s+(\w+)\s*,\s*(\w+)/g, (m, r, n) => (fns.has(n) || prog.names.get(n)?.k === 'global' ? `la ${r}, 0` : m));
    const asm = assemble(probe); for (const k in asm.labels) at.set(k, asm.labels[k]); pos = asm.words.length * 4;
    for (const g of parts) { g.at = pos; at.set(g.name, pos); pos += g.words.length * 4; } const textEnd = pos;
    for (const s of strings.values()) { at.set(s.name, pos); pos += s.v.length + 1; } pos = (pos + 7) & ~7;
    const data = prog.globals.map((g) => ({ g, bytes: g.d.e ? staticData(g) : null })); for (const d of data) if (d.bytes) { at.set(d.g.name, pos); pos = (pos + d.g.t.size + 3) & ~3; } const dataEnd = pos;
    for (const d of data) if (!d.bytes) { at.set(d.g.name, pos); pos = (pos + d.g.t.size + 3) & ~3; }
    const bytes = new Uint8Array(dataEnd), words = new Int32Array(bytes.buffer, 0, textEnd >> 2), pcLoc = new Int32Array(textEnd >> 2), traps = new Map(), noteAt = new Map();
    const pair = (w, target) => { const [hi, lo] = splitImm(target - w * 4); words[w] |= hi; words[w + 1] |= lo << 20; };
    words.set(asm.words);
    { let k = 0; for (const line of asmText.split('\n')) { void line; k++; } void k; let q = 0; const one = assembleSites(asmText, asm); for (const { w, name, la } of one) { if (la) pair(w, at.get(name)); else words[w] = encJ(at.get(name) - w * 4, 1); q++; } void q; }
    for (const g of parts) {
      const w0 = g.at >> 2; words.set(g.words, w0); pcLoc.set(g.locs, w0);
      for (const [w, name] of g.calls) { const t = at.get(name); if (t === undefined) throw new Error(`"${name}" has no body`); words[w0 + w] = encJ(t - (w0 + w) * 4, 1); }
      for (const [w, name, off] of g.syms) { const t = at.get(name); if (t === undefined) throw new Error(`no place for ${name}`); pair(w0 + w, t + off); }
      for (const [w, kind] of g.trapAt) traps.set((w0 + w) * 4, kind);
      for (const n of g.notes) { const pc = (w0 + n.at) * 4; if (!noteAt.has(pc)) noteAt.set(pc, []); noteAt.get(pc).push({ id: n.id, loc: n.loc, holes: n.holes.map((h) => (h.sym ? { ...h, sym: at.get(h.sym) } : h)) }); }
    }
    for (const s of strings.values()) bytes.set(s.v, at.get(s.name)); for (const d of data) if (d.bytes) bytes.set(d.bytes, at.get(d.g.name));
    const meta = notes.map((n) => ({ text: n.text, p: n.p, end: n.end, after: !!n.after, types: n.holes.map((h) => typeInfo(h.t, h.fmt)) }));
    return { bytes, bss: pos - dataEnd, pcLoc, locs: locs.list, notes: noteAt, noteText: meta, files, traps, symbols: at, fns: parts.map((g) => ({ name: g.name, at: g.at, end: g.at + g.words.length * 4, frame: g.frame })), hasInit: inits.length > 0, prog };
  } catch (e) { if (e instanceof SozError) e.text ??= showError(e, files); throw e; }
}
function assembleSites(text, asm) {
  // finds which word of the assembly belongs to each "call name" or "la reg, name" that points into compiled code
  const out = [], lines = text.split('\n'); let w = 0;
  for (let l of lines) {
    l = l.replace(/[#;].*$/, '').trim().replace(/^([A-Za-z_.][\w.]*:\s*)+/, ''); if (!l) continue; const n = assemble(l.replace(/\b(call|jal|j)\s+[\w, ]+$/, 'nop').replace(/\bla\s+(\w+)\s*,.*/, 'la $1, 0').replace(/^(b\w+)\s+(.*),\s*[A-Za-z_]\w*$/, '$1 $2, 0')).words.length;
    const c = /^call\s+(\w+)/.exec(l), a = /^la\s+\w+\s*,\s*(\w+)/.exec(l); if (c && !(c[1] in asm.labels)) out.push({ w, name: c[1] }); if (a && !(a[1] in asm.labels)) out.push({ w, name: a[1], la: true }); w += n;
  }
  return out;
}
const typeInfo = (t, fmt) => (t.k === 'enum' ? { k: 'enum', names: [...t.items].reduce((o, [n, v]) => { o[v] = n; return o; }, {}) } : t.k === 'slice' || t.k === 'arr' ? { k: 'text', arr: t.k === 'arr' ? t.n : 0 } : { k: fmt || t.k, size: t.size, signed: t.signed !== false && t.k === 'int' });
/** Global values that are plain numbers become bytes in the image. */
function staticData(g) {
  const out = new Uint8Array(g.t.size), dv = new DataView(out.buffer);
  const put = (at, t, e) => {
    if (e.k === 'widen') return put(at, t, e.e.cv !== undefined ? { cv: e.e.cv } : e);
    if (isMem(t)) { if (e.k === 'lit') return e.fields.every((x) => put(at + x.f.off, x.f.t, x.e)); if (e.k === 'list') return e.items.every((x, i) => put(at + i * t.of.size, t.of, x)); if (e.k === 'fill') { for (let i = 0; i < t.n; i++) if (!put(at + i * t.of.size, t.of, e.e)) return false; return true; } return false; }
    if (e.cv === undefined) return false; if (t.size === 4) dv.setInt32(at, e.cv | 0, true); else if (t.size === 2) dv.setInt16(at, e.cv, true); else if (t.size === 1) dv.setInt8(at, e.cv); else return false; return true;
  };
  return put(0, g.t, g.d.e) ? out : null;
}
function initFn(globals, prog) {
  const body = globals.map((g) => ({ k: 'assign', op: '', p: g.d.p, to: { k: 'id', name: g.name, s: g, t: g.t, p: g.d.p }, e: g.d.e }));
  const s = { k: 'fn', name: '__init', d: { body: { k: 'block', body, p: 0, end: 0 }, p: globals[0].d.p, params: [] }, t: { params: [], ret: { k: 'void', size: 0 } }, params: [], locals: [], falls: true }; prog.names.set('__init', s); return s;
}
