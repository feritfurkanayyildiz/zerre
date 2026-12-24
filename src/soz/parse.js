// Söz: text -> tree. Positions are packed numbers: file * 2^24 + line * 2^8 + column.
export const posOf = (p) => ({ file: Math.floor(p / 16777216), line: (p >> 8) & 0xffff, col: p & 255 });
export class SozError extends Error {
  constructor(msg, p) { super(msg); this.p = p; }
}
const KEYWORDS = new Set(['use', 'const', 'var', 'let', 'struct', 'enum', 'fn', 'extern', 'if', 'else', 'while', 'for', 'in', 'match',
  'break', 'continue', 'return', 'true', 'false', 'null', 'as', 'sizeof']);
const PUNCT = ['<<=', '>>=', '...', '=>', '->', '..', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
  '+', '-', '*', '/', '%', '&', '|', '^', '~', '!', '<', '>', '=', '(', ')', '[', ']', '{', '}', ',', ':', ';', '.'];
// Text inside the machine is one byte per letter: ISO 8859-9, which covers Turkish.
const LATIN5 = { 'Ğ': 0xd0, 'İ': 0xdd, 'Ş': 0xde, 'ğ': 0xf0, 'ı': 0xfd, 'ş': 0xfe };
const FROM5 = Object.fromEntries(Object.entries(LATIN5).map(([c, n]) => [n, c]));
export const toByte = (ch) => { const c = ch.codePointAt(0); return LATIN5[ch] ?? (c < 256 ? c : 63); };
export const fromByte = (b) => FROM5[b] ?? String.fromCharCode(b);

export function lex(src, file) {
  const toks = []; let i = 0, line = 1, start = 0, nl = true, notes = [];
  const pos = (at) => file * 16777216 + line * 256 + Math.min(255, at - start + 1);
  const fail = (m, at = i) => { throw new SozError(m, pos(at)); };
  const push = (t, v, at) => { toks.push({ t, v, p: pos(at), nl, notes: notes.length ? notes : null }); nl = false; notes = []; };
  const esc = () => {
    const c = src[i++];
    if (c !== '\\') return toByte(c);
    const e = src[i++];
    if (e === 'x') { const h = src.slice(i, i + 2); i += 2; return parseInt(h, 16); }
    return { n: 10, t: 9, r: 13, 0: 0, '\\': 92, '"': 34, "'": 39 }[e] ?? fail(`unknown escape \\${e}`);
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { i++; line++; start = i; nl = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      let e = src.indexOf('\n', i); if (e < 0) e = src.length;
      const m = /^\/\/\?\s*(\w\w):\s*(.*?)\s*$/.exec(src.slice(i, e)); if (m) notes.push({ lang: m[1], text: m[2], p: pos(i) });
      i = e; continue;
    }
    const at = i;
    if (/[A-Za-z_]/.test(c)) {
      while (i < src.length && /\w/.test(src[i])) i++;
      const w = src.slice(at, i); push(KEYWORDS.has(w) ? w : 'id', w, at); continue;
    }
    if (/\d/.test(c)) {
      const m = /^(0x[\da-fA-F_]+|0b[01_]+|\d[\d_]*)/.exec(src.slice(i, i + 40)); i += m[0].length;
      if (/\w/.test(src[i] || '')) fail('letters inside a number');
      const v = Number(m[0].replaceAll('_', '')); if (v > 4294967295) fail('number does not fit in 32 bits', at);
      push('num', v, at); continue;
    }
    if (c === "'") { i++; const v = esc(); if (src[i++] !== "'") fail("a character ends with '", at); push('num', v, at); toks.at(-1).ch = true; continue; }
    if (c === '"') {
      i++; const b = []; while (src[i] !== '"') { if (i >= src.length || src[i] === '\n') fail('text is not closed with "', at); b.push(esc()); }
      i++; push('str', b, at); continue;
    }
    const p = PUNCT.find((q) => src.startsWith(q, i)); if (!p) fail(`unexpected character ${c}`);
    i += p.length; push(p, p, at);
  }
  nl = true; push('eof', null, i); return toks;
}

const LEVELS = [['||'], ['&&'], ['==', '!=', '<', '<=', '>', '>='], ['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

export function parse(src, file = 0) {
  const toks = lex(src, file); let i = 0, noStruct = false;
  const cur = () => toks[i], is = (t) => toks[i].t === t, fail = (m, p = cur().p) => { throw new SozError(m, p); };
  const show = (t) => (t.t === 'eof' ? 'the end of the file' : `"${t.v}"`);
  const eat = (t, why) => { if (!is(t)) fail(`expected ${t === 'id' ? 'a name' : `"${t}"`}${why ? ' ' + why : ''}, found ${show(cur())}`); return toks[i++]; };
  const opt = (t) => (is(t) ? toks[i++] : null);
  const list = (end, one) => { const r = []; while (!is(end)) { r.push(one()); if (!opt(',')) break; } eat(end); return r; };

  function type() {
    const p = cur().p;
    if (opt('*')) return { k: 'ptr', to: type(), p };
    if (opt('[')) {
      if (opt(']')) return { k: 'slice', of: type(), p };
      const n = expr(); eat(']'); return { k: 'arr', n, of: type(), p };
    }
    if (opt('fn')) { eat('('); const params = list(')', type); return { k: 'fn', params, ret: opt('->') ? type() : null, p }; }
    return { k: 'name', name: eat('id', 'of a type').v, p };
  }
  function primary() {
    const t = cur(), p = t.p;
    switch (t.t) {
      case 'num': i++; return { k: 'num', v: t.v, ch: t.ch, p };
      case 'str': { i++; let v = t.v; while (is('str')) v = v.concat(toks[i++].v); return { k: 'str', v, p }; } // neighbours join
      case 'true': case 'false': i++; return { k: 'bool', v: t.t === 'true' ? 1 : 0, p };
      case 'null': i++; return { k: 'null', p };
      case 'sizeof': { i++; eat('('); const ty = type(); eat(')'); return { k: 'sizeof', ty, p }; }
      case '(': { i++; const s = noStruct; noStruct = false; const e = expr(); noStruct = s; eat(')'); return e; }
      case '[': {
        i++; if (opt(']')) return { k: 'list', items: [], p };
        const s = noStruct; noStruct = false; const first = expr();
        if (opt(';')) { const n = expr(); eat(']'); noStruct = s; return { k: 'fill', e: first, n, p }; }
        const items = [first]; while (opt(',') && !is(']')) items.push(expr()); eat(']'); noStruct = s; return { k: 'list', items, p };
      }
      case 'id': {
        i++;
        if (is('{') && !noStruct && /^[A-Z]/.test(t.v) && (toks[i + 1].t === '}' || (toks[i + 1].t === 'id' && (toks[i + 2].t === ':' || toks[i + 2].t === ',' || toks[i + 2].t === '}')))) {
          i++; const fields = list('}', () => { const n = eat('id', 'of a field'); return { name: n.v, p: n.p, e: opt(':') ? expr() : { k: 'id', name: n.v, p: n.p } }; });
          return { k: 'lit', name: t.v, fields, p };
        }
        return { k: 'id', name: t.v, p };
      }
      default: return fail(`expected a value, found ${show(t)}`);
    }
  }
  function postfix() {
    let e = primary();
    for (;;) {
      const t = cur(); if (t.nl && t.t !== '.') return e;
      if (opt('(')) { const s = noStruct; noStruct = false; const args = list(')', expr); noStruct = s; e = { k: 'call', f: e, args, p: e.p }; }
      else if (opt('[')) {
        const s = noStruct; noStruct = false;
        let a = null, b = null, range = false;
        if (!is('..')) a = expr();
        if (opt('..')) { range = true; if (!is(']')) b = expr(); }
        eat(']'); noStruct = s; e = range ? { k: 'range', e, a, b, p: t.p } : { k: 'index', e, i: a, p: t.p };
      } else if (opt('.')) e = { k: 'field', e, name: eat('id', 'of a field').v, p: t.p };
      else return e;
    }
  }
  function unary() {
    const t = cur();
    if (['-', '!', '~', '*', '&'].includes(t.t)) { i++; return { k: 'un', op: t.t, e: unary(), p: t.p }; }
    return postfix();
  }
  /** "as" binds looser than the signs in front of a value: &x as *u8 converts the address. */
  function cast() { let e = unary(); while (is('as') && !cur().nl) { const p = toks[i++].p; e = { k: 'cast', e, ty: type(), p }; } return e; }
  function binary(l) {
    if (l === LEVELS.length) return cast();
    let e = binary(l + 1);
    while (LEVELS[l].includes(cur().t) && (!cur().nl || cur().t === '&&' || cur().t === '||')) {
      const t = toks[i++]; e = { k: 'bin', op: t.t, a: e, b: binary(l + 1), p: t.p };
      if (l === 2 && LEVELS[2].includes(cur().t)) fail('comparisons cannot be chained; use &&');
    }
    return e;
  }
  const expr = () => binary(0);
  const cond = () => { const s = noStruct; noStruct = true; const e = expr(); noStruct = s; return e; };
  function block() { const p = eat('{').p, body = []; while (!is('}')) { if (is('eof')) fail('a "{" is not closed', p); body.push(stmt()); } const end = toks[i++].p; return { k: 'block', body, p, end }; }
  function stmt() {
    const notes = cur().notes, s = stmt0(); s.end = toks[i - 1].p; if (notes) s.notes = notes;
    opt(';'); if (!cur().nl && !is('}') && !is('eof') && toks[i - 1].t !== ';') fail(`expected a new line, found ${show(cur())}`);
    return s;
  }
  function stmt0() {
    const t = cur(), p = t.p;
    switch (t.t) {
      case 'let': case 'var': {
        i++; const name = eat('id').v, ty = opt(':') ? type() : null;
        const e = opt('=') ? expr() : null; if (!e && (t.t === 'let' || !ty)) fail(`"${name}" needs a first value`, p);
        return { k: 'var', mut: t.t === 'var', name, ty, e, p };
      }
      case 'if': {
        i++; const c = cond(), a = block(); let b = null;
        if (opt('else')) b = is('if') ? { k: 'block', body: [stmt0()], p: cur().p } : block();
        return { k: 'if', c, a, b, p };
      }
      case 'while': { i++; const c = cond(); return { k: 'while', c, body: block(), p }; }
      case 'for': { i++; const name = eat('id').v; eat('in'); const s = noStruct; noStruct = true; const a = expr(); eat('..'); const b = expr(); noStruct = s; return { k: 'for', name, a, b, body: block(), p }; }
      case 'match': {
        i++; const e = cond(); eat('{'); const arms = [];
        while (!opt('}')) {
          const ap = cur().p, vals = []; let other = false;
          if (opt('else')) other = true; else do { vals.push(expr()); } while (opt(',') && !is('=>'));
          eat('=>'); const body = is('{') ? block() : { k: 'block', body: [stmt0()], p: cur().p }; opt(','); arms.push({ vals, other, body, p: ap });
        }
        return { k: 'match', e, arms, p };
      }
      case 'break': case 'continue': i++; return { k: t.t, p };
      case 'return': i++; return { k: 'return', e: cur().nl || is('}') || is(';') ? null : expr(), p };
      case '{': return block();
      default: {
        const e = expr(), o = cur();
        if (ASSIGN.has(o.t) && !o.nl) { i++; return { k: 'assign', op: o.t.slice(0, -1), to: e, e: expr(), p }; }
        if (e.k !== 'call') fail('this line computes a value and drops it', p);
        return { k: 'expr', e, p };
      }
    }
  }
  const decls = [];
  while (!is('eof')) {
    const t = cur(), p = t.p, notes = t.notes;
    if (opt('use')) { decls.push({ k: 'use', name: eat('id').v, p }); continue; }
    if (opt('const')) { const name = eat('id').v, ty = opt(':') ? type() : null; eat('='); decls.push({ k: 'const', name, ty, e: expr(), p }); continue; }
    if (opt('var')) { const name = eat('id').v, ty = opt(':') ? type() : null, e = opt('=') ? expr() : null; if (!ty && !e) fail(`"${name}" needs a type or a value`, p); decls.push({ k: 'global', name, ty, e, p }); continue; }
    if (opt('struct')) { const name = eat('id').v; eat('{'); decls.push({ k: 'struct', name, fields: list('}', () => { const n = eat('id'); eat(':'); return { name: n.v, ty: type(), p: n.p }; }), p }); continue; }
    if (opt('enum')) { const name = eat('id').v; eat('{'); decls.push({ k: 'enum', name, items: list('}', () => { const n = eat('id'); return { name: n.v, e: opt('=') ? expr() : null, p: n.p }; }), p }); continue; }
    const ext = !!opt('extern');
    if (opt('fn')) {
      const name = eat('id').v; eat('('); const params = list(')', () => { const n = eat('id'); eat(':'); return { name: n.v, ty: type(), p: n.p }; });
      const ret = opt('->') ? type() : null; decls.push({ k: 'fn', name, params, ret, body: ext ? null : block(), notes, p }); continue;
    }
    fail(`expected a declaration, found ${show(t)}`);
  }
  return decls;
}
