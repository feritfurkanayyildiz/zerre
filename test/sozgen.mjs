// Random Söz programs: well typed, always ending, printing a running checksum.
export function randomProgram(r) {
  const out = [], fns = [], globals = []; let depth = 0, nameNo = 0;
  const name = (p) => p + nameNo++;
  const INT = ['i32', 'i32', 'i32', 'u32', 'u8', 'i16', 'i8', 'u16'];
  out.push('extern fn say(v: i32)', 'enum Kind { red, green = 5, blue }', 'struct Pair { a: i32, b: u8, c: [3]i16, k: Kind }', 'struct Box { p: Pair, n: u32, s: []i32, up: *Pair }');
  for (let i = 0; i < 3; i++) { const t = r.pick(INT), n = name('g'); globals.push({ n, t, mut: true }); out.push(`var ${n}: ${t}${r.chance(0.5) ? ` = ${lit(t)}` : ''}`); }
  const arrs = [['ga', 'i32', 8], ['gb', 'u8', 16], ['gh', 'i16', 5]]; for (const [n, t, k] of arrs) out.push(`var ${n}: [${k}]${t}${r.chance(0.5) ? ` = [${Array.from({ length: k }, () => lit(t)).join(', ')}]` : ''}`);
  out.push('var gp: Pair', 'var gx: Box');
  function lit(t) { const v = { i32: () => r.pick([0, 1, 2, 7, 100, 4095, 4096, 65535, 2147483647, r.int(1e6)]), u32: () => r.pick([0, 1, 3, 255, 4294967295, 2147483648, r.u32()]), u8: () => r.int(256), u16: () => r.int(65536), i16: () => r.int(32768), i8: () => r.int(128) }[t](); return String(v); }
  class Ctx { constructor() { this.v = [...globals]; this.d = 0; } }
  const ints = (c, t) => c.v.filter((x) => x.t === t);
  function int(c, t, d = 0) { // an expression of exactly type t (i32 or u32), or something that widens to i32
    const k = r.int(d > 3 ? 4 : 16);
    if (k < 2) return t === 'i32' && r.chance(0.3) ? `(-${lit(t)})` : lit(t) + (d === 0 && t === 'u32' ? ' as u32' : '');
    if (k < 4) { const v = ints(c, t); if (v.length) return r.pick(v).n; const w = r.pick(c.v.filter((x) => x.t)); return w ? `(${w.n} as ${t})` : `(${lit('u8')} as ${t})`; }
    if (k < 9) return `(${typed(c, t, d + 1)} ${r.pick(['+', '-', '*', '&', '|', '^', '+', '-'])} ${int(c, t, d + 1)})`;
    if (k < 10) return `(${typed(c, t, d + 1)} ${r.pick(['<<', '>>'])} (${int(c, 'i32', d + 1)} & 31))`;
    if (k < 11) return `(${typed(c, t, d + 1)} ${r.pick(['/', '%'])} ${r.chance(0.85) ? `(${typed(c, t, d + 1)} | 1)` : int(c, t, d + 1)})`;
    if (k < 12) return `(${bool(c, d + 1)} as ${t})`;
    if (k < 13) { const [n, , len] = r.pick(arrs); return `(${n}[${r.chance(0.9) ? `${int(c, 'i32', d + 1)} & ${len > 7 ? len - 1 : 3}` : int(c, 'i32', d + 1)}] as ${t})`; }
    if (k < 14) return `(${r.pick(['gp.a', 'gp.b', 'gp.c[1]', 'gx.p.a', 'gx.n', 'gx.p.k', 'gx.s.len', 'gp.c.len', 'ga.len', 'gx.up.a', 'gx.up.b'])} as ${t})`;
    if (k < 15 && fns.length) { const f = r.pick(fns); return `(${call(c, f, d + 1)} as ${t})`; }
    return r.chance(0.5) ? `(-${typed(c, t, d + 1)})` : `(~${typed(c, t, d + 1)})`;
  }
  const typed = (c, t, d) => `(${int(c, t, d)} as ${t})`;
  const slice = (c) => { const [n, , len] = arrs[0], s = c.v.filter((x) => x.s); return s.length && r.chance(0.5) ? r.pick(s).n : r.chance(0.3) ? n : `${n}[${r.int(4)}..${4 + r.int(len - 3)}]`; };
  const call = (c, f, d) => `${f.n}(${f.p.map((t) => (t === '[]i32' ? slice(c) : t === '*Pair' ? r.pick(['&gp', '&gx.p', 'gx.up']) : typed(c, t, d))).join(', ')})`;
  function bool(c, d = 0) { const k = r.int(d > 3 ? 3 : 6), t = r.pick(['i32', 'u32']); if (k < 3) return `(${typed(c, t, d + 1)} ${r.pick(['==', '!=', '<', '<=', '>', '>='])} ${typed(c, t, d + 1)})`; if (k < 5) return `(${bool(c, d + 1)} ${r.pick(['&&', '||'])} ${bool(c, d + 1)})`; return `(!${bool(c, d + 1)})`; }
  function stmts(c, n, pad, inLoop) { const save = c.v.length; let s = ''; for (let i = 0; i < n; i++) { const [text, stop] = stmt(c, pad, inLoop); s += text; if (stop) break; } c.v.length = save; return s; }
  function stmt(c, pad, inLoop) {
    const k = r.int(depth > 3 ? 9 : 20), line = (x) => [`${pad}${x}\n`, false], sub = (n, l) => { depth++; const x = stmts(c, n, pad + '  ', l); depth--; return x; };
    if (k < 3) { const t = r.pick(INT), n = name('v'), mut = r.chance(0.7), e = t === 'i32' || t === 'u32' ? typed(c, t, 1) : `(${int(c, 'i32', 1)} as ${t})`; const x = line(`${mut ? 'var' : 'let'} ${n}: ${t} = ${e}`); c.v.push({ n, t, mut }); return x; }
    if (k < 6) { const v = c.v.filter((x) => x.mut); const x = r.pick(v), w = x.t === 'i32' || x.t === 'u32'; if (r.chance(0.5)) return line(`${x.n} = ${w ? typed(c, x.t, 1) : `(${int(c, 'i32', 1)} as ${x.t})`}`); const op = r.pick(['+', '-', '*', '^', '|', '&', '<<', '>>']); return line(`${x.n} ${op}= ${op.length > 1 ? `(${int(c, 'i32', 2)} & 31)` : typed(c, x.t === 'u32' ? 'u32' : 'i32', 1)}`); }
    if (k < 7) { const [n, t, len] = r.pick(arrs); return line(`${n}[${r.chance(0.93) ? `${int(c, 'i32', 2)} & ${len > 7 ? len - 1 : 3}` : int(c, 'i32', 2)}] ${t === 'i32' ? '' : ''}= (${int(c, 'i32', 1)} as ${t})`); }
    if (k < 8) return line(`say(${typed(c, 'i32', 1)})`);
    if (k < 9) return line(r.pick([`gp.a = ${typed(c, 'i32', 1)}`, `gp.b += ${typed(c, 'i32', 2)}`, `gx.p = gp`, `gp = Pair{ a: ${int(c, 'i32', 2)}, b: ${lit('u8')}, c: [${lit('i8')}, ${lit('i16')}, 3], k: Kind.${r.pick(['red', 'green', 'blue'])} }`, `gx.s = ${slice(c)}`, `gx.up = ${r.pick(['&gp', '&gx.p'])}`, `gx.up.c[(${int(c, 'i32', 2)} & 1)] = 77`, `gx.n = ${typed(c, 'u32', 2)}`]));
    if (k < 12) return [`${pad}if ${bool(c, 1)} {\n${sub(r.range(1, 3), inLoop)}${pad}}${r.chance(0.5) ? ` else {\n${sub(r.range(1, 3), inLoop)}${pad}}` : ''}\n`, false];
    if (k < 14) { const n = name('i'), len = r.range(1, 6); c.v.push({ n, t: 'i32' }); const b = sub(r.range(1, 3), true); c.v.pop(); return [`${pad}for ${n} in ${r.pick(['0', '1', '(-2)'])}..${len} {\n${b}${pad}}\n`, false]; }
    if (k < 15) { const n = name('w'); c.v.push({ n, t: 'i32' }); const b = sub(r.range(1, 3), true); c.v.pop(); return [`${pad}var ${n}: i32 = ${r.range(1, 6)}\n${pad}while ${n} > 0 {\n${pad}  ${n} -= 1\n${b}${pad}}\n`, false]; }
    if (k < 16 && inLoop) return [`${pad}if ${bool(c, 2)} { ${r.pick(['break', 'continue'])} }\n`, false];
    if (k < 17) return [`${pad}match (${int(c, 'i32', 2)} & 3) {\n${pad}  0, 1 => {\n${sub(1, inLoop)}${pad}  }\n${pad}  2 => { say(2) }\n${pad}  else => {\n${sub(1, inLoop)}${pad}  }\n${pad}}\n`, false];
    if (k < 18) { const s = c.v.filter((x) => x.s), n = name('i'); if (!s.length) return line('say(gx.s.len)'); const x = r.pick(s); return line(`for ${n} in 0..${x.n}.len { say(${x.n}[${n}]) }`); }
    if (k < 19) { const n = name('q'); return [`${pad}var ${n}: [4]i32 = [${int(c, 'i32', 3)}; 4]\n${pad}${n}[${int(c, 'i32', 3)} & 3] = 5\n${pad}say(${n}[0] + ${n}[3])\n`, false]; }
    if (fns.length) return line(`say(${call(c, r.pick(fns), 2)} as i32)`);
    return line('say(1)');
  }
  const nf = r.range(1, 4);
  for (let i = 0; i < nf; i++) {
    const p = Array.from({ length: r.int(4) }, () => r.pick(['i32', 'u32', '[]i32', '*Pair'])), ret = r.pick(['i32', 'u32']), c = new Ctx(), n = name('f');
    const ps = p.map((t) => { const q = name('p'); c.v.push(t === '[]i32' ? { n: q, s: true } : t === '*Pair' ? { n: `${q}.a`, t: 'i32', mut: true } : { n: q, t }); return `${q}: ${t}`; });
    out.push(`fn ${n}(${ps.join(', ')}) -> ${ret} {\n${stmts(c, r.range(1, 5), '  ', false)}  return ${typed(c, ret, 1)}\n}`); fns.push({ n, p, ret });
  }
  out.push(`fn main() -> i32 {\n  gx.up = &gp\n  gx.s = ga\n${stmts(new Ctx(), r.range(4, 9), '  ', false)}  for i in 0..8 { say(ga[i]) }\n  for i in 0..16 { say(gb[i] as i32) }\n  say(gp.a) say(gp.b as i32)\n  return 0\n}`.replace('say(gp.a) say', 'say(gp.a)\n  say'));
  return out.join('\n') + '\n';
}
