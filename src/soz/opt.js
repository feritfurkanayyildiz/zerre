// Söz: improvements on the three-address code. Each pass can be switched off, so a wrong one is easy to find.
import { calc } from './types.js';
import { negate } from './ir.js';

export const PASSES = { inline: true, number: true, hoist: true, dead: true };
export function uses(i) {
  switch (i.op) {
    case 'bin': case 'chk': return i.b >= 0 ? [i.a, i.b] : [i.a];
    case 'mov': case 'load': case 'chknz': return [i.a];
    case 'store': return [i.a, i.b];
    case 'call': return i.sym ? i.args : [i.a, ...i.args];
    case 'note': return i.uses;
    case 'br': return [i.a, i.b];
    case 'ret': return i.args;
    default: return [];
  }
}
export const defs = (i) => (i.op === 'call' ? i.rets : i.d !== undefined ? [i.d] : []);
export const succs = (b) => (b.term.op === 'jmp' ? [b.term.t] : b.term.op === 'br' ? [b.term.t, b.term.f] : []);
const PURE = new Set(['const', 'mov', 'bin', 'load', 'sym', 'slot']);
const fits = (n) => n >= -2048 && n < 2048;
const OPC = { add: '+', sub: '-', mul: '*', div: '/', divu: '/', rem: '%', remu: '%', and: '&', or: '|', xor: '^', sll: '<<', srl: '>>', sra: '>>', slt: '<', sltu: '<' };
const UNS = new Set(['divu', 'remu', 'srl', 'sltu']), COMM = new Set(['add', 'mul', 'and', 'or', 'xor']);
const fold = (o, a, b) => ((o[0] === 'd' || o[0] === 'r') && b === 0 ? undefined : calc(OPC[o], a, b, { signed: !UNS.has(o) }) | 0);
const HAS_IMM = new Set(['add', 'and', 'or', 'xor', 'sll', 'srl', 'sra', 'slt', 'sltu']);

export function cleanBlocks(f) {
  const target = (b) => { let n = 0; while (b.ins.length === 0 && b.term.op === 'jmp' && b.term.t !== b && n++ < 100) b = b.term.t; return b; };
  for (const b of f.blocks) { const t = b.term; if (t.op === 'jmp') t.t = target(t.t); if (t.op === 'br') { t.t = target(t.t); t.f = target(t.f); if (t.t === t.f) b.term = { op: 'jmp', t: t.t, loc: t.loc }; } }
  const seen = new Set(), stack = [f.blocks[0]]; while (stack.length) { const b = stack.pop(); if (seen.has(b)) continue; seen.add(b); stack.push(...succs(b)); }
  f.blocks = f.blocks.filter((b) => seen.has(b));
  const preds = new Map(f.blocks.map((b) => [b, 0])); for (const b of f.blocks) for (const s of succs(b)) preds.set(s, preds.get(s) + 1);
  const gone = new Set();
  for (const b of f.blocks) if (!gone.has(b)) while (b.term.op === 'jmp' && b.term.t !== b && preds.get(b.term.t) === 1 && b.term.t !== f.blocks[0]) { const n = b.term.t; b.ins.push(...n.ins); b.term = n.term; gone.add(n); }
  f.blocks = f.blocks.filter((b) => !gone.has(b)); f.blocks.forEach((b, i) => { b.id = i; });
}
/** Live registers at block borders. */
export function liveness(f) {
  const words = (f.nv >> 5) + 1; let changed = true;
  for (const b of f.blocks) {
    b.use = new Int32Array(words); b.def = new Int32Array(words); b.in = new Int32Array(words); b.out = new Int32Array(words);
    const u = (v) => { if (v > 0 && !(b.def[v >> 5] >> (v & 31) & 1)) b.use[v >> 5] |= 1 << (v & 31); };
    for (const i of b.ins) { uses(i).forEach(u); for (const d of defs(i)) b.def[d >> 5] |= 1 << (d & 31); } uses(b.term).forEach(u);
  }
  while (changed) {
    changed = false;
    for (let k = f.blocks.length - 1; k >= 0; k--) { const b = f.blocks[k], ss = succs(b); for (let w = 0; w < words; w++) { let o = 0; for (const s of ss) o |= s.in[w]; b.out[w] = o; const n = b.use[w] | (o & ~b.def[w]); if (n !== b.in[w]) { b.in[w] = n; changed = true; } } }
  }
}
function dead(f) {
  liveness(f); let removed = false;
  for (const b of f.blocks) {
    const live = b.out.slice(), has = (v) => live[v >> 5] >> (v & 31) & 1, add = (v) => { if (v > 0) live[v >> 5] |= 1 << (v & 31); };
    uses(b.term).forEach(add); const keep = [];
    for (let k = b.ins.length - 1; k >= 0; k--) { const i = b.ins[k], ds = defs(i); if (PURE.has(i.op) && !has(i.d) || i.op === 'mov' && i.d === i.a) { removed = true; continue; } for (const d of ds) live[d >> 5] &= ~(1 << (d & 31)); uses(i).forEach(add); keep.push(i); }
    b.ins = keep.reverse();
  }
  return removed;
}
const defCounts = (f) => { const n = new Int32Array(f.nv), at = new Array(f.nv); for (const v of f.params) n[v]++; for (const b of f.blocks) for (const i of b.ins) for (const d of defs(i)) { n[d]++; at[d] = i; } return { n, at }; };

/** Value numbering over chains of blocks with a single predecessor: folding, copies, repeated work, addresses. */
function number(f) {
  const { n: nd, at } = defCounts(f), preds = new Map(f.blocks.map((b) => [b, []])); for (const b of f.blocks) for (const s of succs(b)) preds.get(s).push(b);
  let next = 1; const consts = new Map(), cst = new Map(), sums = new Map(), cmps = new Map();
  const cvn = (c) => { let n = consts.get(c); if (n === undefined) { n = next++; consts.set(c, n); cst.set(n, c); } return n; };
  const done = new Map(), order = [], seen = new Set();
  const visit = (b) => { if (seen.has(b)) return; seen.add(b); order.push(b); for (const s of succs(b)) if (preds.get(s).length === 1) visit(s); };
  for (const b of f.blocks) if (preds.get(b).length !== 1 || b === f.blocks[0]) visit(b); for (const b of f.blocks) visit(b);
  for (const b of order) {
    const pr = preds.get(b), from = pr.length === 1 && b !== f.blocks[0] ? done.get(pr[0]) : null;
    const st = from ? { vn: new Map(from.vn), ex: new Map(from.ex), hold: new Map(from.hold), mem: from.mem } : { vn: new Map(), ex: new Map(), hold: new Map(), mem: next++ };
    done.set(b, st);
    const { vn, ex, hold } = st;
    const vnOf = (v) => {
      if (v === 0) return cvn(0); let n = vn.get(v); if (n !== undefined) return n;
      if (nd[v] === 1 && at[v]) { const i = at[v]; if (i.op === 'const') n = cvn(i.imm); else if (i.op === 'mov' && (i.a === 0 || (nd[i.a] === 1))) n = vnOf(i.a); }
      if (n === undefined) { n = next++; hold.set(n, v); } vn.set(v, n); return n;
    };
    const set = (d, n) => { vn.set(d, n); const h = hold.get(n); if (h === undefined || vn.get(h) !== n) hold.set(n, d); };
    const rep = (v) => { const n = vnOf(v); if (cst.get(n) === 0) return 0; const h = hold.get(n); if (h !== undefined && vn.get(h) === n) return h; hold.set(n, v); return v; };
    const c = (v) => cst.get(vnOf(v)), fresh = (d) => { const n = next++; vn.set(d, n); hold.set(n, d); return n; };
    const out = []; let i;
    const known = (key, make) => { const n = ex.get(key); if (n !== undefined) { const h = hold.get(n); if (h !== undefined && vn.get(h) === n) { out.push({ op: 'mov', d: i.d, a: h, loc: i.loc }); vn.set(i.d, n); return true; } } const m = make(); ex.set(key, m); return false; };
    for (i of b.ins) {
      switch (i.op) {
        case 'const': set(i.d, cvn(i.imm)); out.push(i); break;
        case 'mov': { i.a = rep(i.a); const n = vnOf(i.a); out.push(cst.has(n) && i.a !== 0 ? { op: 'const', d: i.d, imm: cst.get(n), loc: i.loc } : i); set(i.d, n); if (nd[i.d] > 1) hold.set(n, i.d); break; }
        case 'sym': case 'slot': if (!known(`${i.op},${i.sym ?? i.slot},${i.imm}`, () => fresh(i.d))) out.push(i); break;
        case 'bin': {
          let { o } = i, a = rep(i.a), b2 = i.b >= 0 ? rep(i.b) : -1, ca = c(a), cb = b2 >= 0 ? c(b2) : i.imm;
          if (ca !== undefined && cb === undefined && COMM.has(o)) { [a, b2] = [b2, a]; [ca, cb] = [cb, ca]; }
          const asConst = (k) => { out.push({ op: 'const', d: i.d, imm: k, loc: i.loc }); set(i.d, cvn(k)); }, asCopy = (v) => { out.push({ op: 'mov', d: i.d, a: v, loc: i.loc }); set(i.d, vnOf(v)); };
          if (ca !== undefined && cb !== undefined) { const k = fold(o, ca, cb); if (k !== undefined) { asConst(k); break; } }
          if (cb !== undefined) {
            if (o === 'sub') { o = 'add'; cb = -cb | 0; }
            if (cb === 0 && ['add', 'or', 'xor', 'sll', 'srl', 'sra'].includes(o)) { asCopy(a); break; }
            if (cb === 0 && (o === 'mul' || o === 'and')) { asConst(0); break; }
            if (cb === 1 && (o === 'mul' || o === 'div' || o === 'divu')) { asCopy(a); break; }
            if (cb === -1 && o === 'and') { asCopy(a); break; }
            const pw = cb > 0 && (cb & cb - 1) === 0 ? Math.log2(cb) : cb === -2147483648 ? 31 : -1;
            if (pw >= 0) { if (o === 'mul') { o = 'sll'; cb = pw; } else if (o === 'divu') { o = 'srl'; cb = pw; } else if (o === 'remu') { o = 'and'; cb = cb - 1 | 0; } }
            if (o === 'add') { const s = sums.get(vnOf(a)); if (s) { const h = hold.get(s[0]), k = s[1] + cb | 0; if (h !== undefined && vn.get(h) === s[0] && fits(k)) { a = h; cb = k; if (!cb) { asCopy(a); break; } } } }
          } else if (a === b2 && (o === 'xor' || o === 'sub')) { asConst(0); break; } else if (a === b2 && (o === 'and' || o === 'or')) { asCopy(a); break; }
          const imm = cb !== undefined && HAS_IMM.has(o) && fits(cb); if (o !== i.o && !imm && cb !== undefined && b2 < 0) { b2 = f.nv++; out.push({ op: 'const', d: b2, imm: cb, loc: i.loc }); set(b2, cvn(cb)); }
          if (!imm && cb !== undefined && c(b2) !== cb) { b2 = f.nv++; out.push({ op: 'const', d: b2, imm: cb, loc: i.loc }); set(b2, cvn(cb)); }
          i.o = o; i.a = a; i.b = imm ? -1 : b2; i.imm = imm ? cb : 0;
          const na = vnOf(a), nb = imm ? 'i' + cb : vnOf(b2);
          if (!known(`${o},${COMM.has(o) && !imm && nb < na ? `${nb},${na}` : `${na},${nb}`}`, () => { const n = fresh(i.d); if (o === 'add' && imm) sums.set(n, [na, cb]); if ((o === 'slt' || o === 'sltu') && !imm) cmps.set(n, { o, a: na, b: nb }); if (o === 'xor' && cb === 1 && cmps.has(na)) cmps.set(n, { ...cmps.get(na), neg: !cmps.get(na).neg }); return n; })) out.push(i);
          break;
        }
        case 'load': case 'store': {
          i.a = rep(i.a); if (i.op === 'store') i.b = rep(i.b);
          const s = sums.get(vnOf(i.a)); if (s) { const h = hold.get(s[0]); if (h !== undefined && vn.get(h) === s[0] && fits(i.imm + s[1])) { i.a = h; i.imm += s[1]; } }
          const key = (z) => `load,${vnOf(i.a)},${i.imm},${z},${st.mem}`;
          if (i.op === 'load') { if (!known(key(i.size), () => fresh(i.d))) out.push(i); } else { st.mem = next++; if (i.size === 'w') ex.set(key('w'), vnOf(i.b)); out.push(i); }
          break;
        }
        case 'call': i.args = i.args.map(rep); if (!i.sym) i.a = rep(i.a); st.mem = next++; for (const r of i.rets) fresh(r); out.push(i); break;
        case 'chk': {
          i.a = rep(i.a); if (i.b >= 0) i.b = rep(i.b); const ca = c(i.a), cb = i.b >= 0 ? c(i.b) : i.imm; if (cb !== undefined) { i.b = -1; i.imm = cb; }
          const ok = (x, y) => (i.kind === 'range' ? x >>> 0 <= y >>> 0 : x >>> 0 < y >>> 0);
          if (ca !== undefined && cb !== undefined && ok(ca, cb)) break; if (i.kind === 'range' && (ca === 0 || vnOf(i.a) === (i.b >= 0 ? vnOf(i.b) : -1))) break;
          const key = `chk,${i.kind},${vnOf(i.a)},${i.b >= 0 ? vnOf(i.b) : 'i' + cb}`; if (ex.has(key)) break; ex.set(key, 1); out.push(i); break;
        }
        case 'chknz': { i.a = rep(i.a); const k = c(i.a); if (k !== undefined && k !== 0) break; const key = `nz,${vnOf(i.a)}`; if (ex.has(key)) break; ex.set(key, 1); out.push(i); break; }
        case 'note': i.vals ??= []; i.uses = i.uses.map((v, k) => { const n = c(v); if (n !== undefined) { i.vals[k] = n; return 0; } return rep(v); }); out.push(i); break;
        default: out.push(i);
      }
    }
    b.ins = out; const t = b.term;
    if (t.op === 'ret') t.args = t.args.map(rep);
    if (t.op === 'br') {
      t.a = rep(t.a); t.b = rep(t.b);
      const q = cmps.get(vnOf(t.a)); if (q && t.b === 0 && (t.cc === 'ne' || t.cc === 'eq')) { const ha = hold.get(q.a), hb = hold.get(q.b); const ok = (h, n) => h !== undefined && vn.get(h) === n || cst.get(n) === 0; if (ok(ha, q.a) && ok(hb, q.b)) { t.a = cst.get(q.a) === 0 ? 0 : ha; t.b = cst.get(q.b) === 0 ? 0 : hb; let cc = q.o === 'slt' ? 'lt' : 'ltu'; if ((t.cc === 'eq') !== !!q.neg) cc = negate(cc); t.cc = cc; } }
      const ca = c(t.a), cb = c(t.b); if (ca !== undefined && cb !== undefined) { const u = t.cc.endsWith('u'), o = { eq: '==', ne: '!=', lt: '<', ge: '>=' }[t.cc.slice(0, 2)]; b.term = { op: 'jmp', t: calc(o, ca, cb, { signed: !u }) ? t.t : t.f, loc: t.loc }; }
    }
  }
}
/** Loops of the block graph: [{ head, body:Set }], and the depth of every block in b.depth. */
export function loops(f) {
  const n = f.blocks.length, preds = f.blocks.map(() => []); f.blocks.forEach((b, i) => { b.id = i; b.depth = 0; }); for (const b of f.blocks) for (const s of succs(b)) preds[s.id].push(b.id);
  const order = [], seen = new Uint8Array(n), walk = [[0, 0]]; seen[0] = 1;
  while (walk.length) { const top = walk.at(-1), ss = succs(f.blocks[top[0]]); if (top[1] < ss.length) { const s = ss[top[1]++].id; if (!seen[s]) { seen[s] = 1; walk.push([s, 0]); } } else { order.push(top[0]); walk.pop(); } }
  order.reverse(); const rank = new Int32Array(n).fill(-1); order.forEach((b, i) => { rank[b] = i; }); const idom = new Int32Array(n).fill(-1); idom[0] = 0;
  for (let ch = true; ch;) { ch = false; for (const b of order) { if (b === 0) continue; let d = -1; for (const q of preds[b]) if (idom[q] >= 0) { if (d < 0) d = q; else { let x = q; while (x !== d) { while (rank[x] > rank[d]) x = idom[x]; while (rank[d] > rank[x]) d = idom[d]; } } } if (d !== idom[b]) { idom[b] = d; ch = true; } } }
  const dom = (a, b) => { while (rank[b] > rank[a]) b = idom[b]; return a === b; }, found = new Map();
  for (const b of f.blocks) for (const s of succs(b)) if (dom(s.id, b.id)) { const set = found.get(s.id) || new Set([s.id]), st = [b.id]; found.set(s.id, set); while (st.length) { const x = st.pop(); if (set.has(x)) continue; set.add(x); st.push(...preds[x]); } }
  const list = [...found].map(([head, body]) => ({ head, body })); for (const l of list) for (const x of l.body) f.blocks[x].depth++;
  return { list, preds };
}
/** Moves work that never changes out of loops, inner loops first. */
function hoist(f) {
  const { list, preds } = loops(f), { n: nd } = defCounts(f), remat = constantsOnlyPassed(f); list.sort((a, b) => a.body.size - b.body.size); let any = false;
  for (const l of list) {
    const inLoop = new Set(); for (const x of l.body) for (const i of f.blocks[x].ins) for (const d of defs(i)) inLoop.add(d);
    const moved = []; for (let ch = true; ch && moved.length < 10;) { ch = false; for (const x of l.body) { const b = f.blocks[x]; b.ins = b.ins.filter((i) => {
      if (moved.length >= 10 || !['bin', 'sym', 'slot', 'const'].includes(i.op) || nd[i.d] !== 1 || remat.has(i.d)) return true;
      if (uses(i).some((v) => inLoop.has(v))) return true;
      moved.push(i); inLoop.delete(i.d); ch = true; return false; }); } }
    if (!moved.length) continue; any = true;
    const head = f.blocks[l.head], pre = { id: f.blocks.length, ins: moved, term: { op: 'jmp', t: head, loc: head.term.loc } };
    if (l.head === 0) { f.blocks[0] = pre; f.blocks.push(head); return true; }
    for (const q of preds[l.head]) if (!l.body.has(q)) { const t = f.blocks[q].term; if (t.t === head) t.t = pre; if (t.f === head) t.f = pre; }
    f.blocks.push(pre); return true; // block numbers changed: start again
  }
  return any;
}
const size = (f) => f.blocks.reduce((n, b) => n + b.ins.filter((i) => i.op !== 'note').length + 1, 0);
function inline(f, fns, calls, locs) {
  for (let k = 0; k < f.blocks.length; k++) {
    const b = f.blocks[k], at = b.ins.findIndex((i) => i.op === 'call' && i.sym && !i.keep && fns.get(i.sym)?.done && fns.get(i.sym) !== f && (size(fns.get(i.sym)) <= 24 || (calls.get(i.sym) === 1 && size(fns.get(i.sym)) <= 400)));
    if (at < 0 || size(f) > 3000) continue;
    const i = b.ins[at], g = fns.get(i.sym), v0 = f.nv, s0 = f.slots.length; f.nv += g.nv; f.slots.push(...g.slots);
    const v = (x) => (x <= 0 ? x : x + v0), L = (l) => locs.inline(l, i.loc), rest = { id: 0, ins: b.ins.slice(at + 1), term: b.term }, map = new Map(g.blocks.map((x) => [x, { id: 0, ins: [], term: null }]));
    for (const [x, y] of map) {
      y.ins = x.ins.map((j) => { const c = { ...j, loc: L(j.loc) }; if (c.d !== undefined) c.d = v(c.d); if (c.a !== undefined) c.a = v(c.a); if (c.b !== undefined) c.b = v(c.b); if (c.slot !== undefined) c.slot += s0; if (c.args) c.args = c.args.map(v); if (c.rets) { c.rets = c.rets.map(v); c.keep = true; } if (c.uses) { c.uses = c.uses.map(v); c.vals = c.vals?.slice(); c.holes = c.holes.map((h) => (h.slot !== undefined ? { ...h, slot: h.slot + s0 } : h)); } return c; });
      const t = x.term, l = L(t.loc);
      if (t.op === 'ret') { i.rets.forEach((r, q) => y.ins.push({ op: 'mov', d: r, a: v(t.args[q]), loc: l })); y.term = { op: 'jmp', t: rest, loc: l }; } else if (t.op === 'jmp') y.term = { op: 'jmp', t: map.get(t.t), loc: l }; else if (t.op === 'br') y.term = { ...t, a: v(t.a), b: v(t.b), t: map.get(t.t), f: map.get(t.f), loc: l }; else y.term = { ...t, loc: l };
    }
    b.ins = b.ins.slice(0, at); g.params.forEach((q, j) => b.ins.push({ op: 'mov', d: v(q), a: i.args[j], loc: i.loc })); b.term = { op: 'jmp', t: map.get(g.blocks[0]), loc: i.loc };
    f.blocks.push(...map.values(), rest); k--;
  }
}
export function improve(f, on = PASSES) {
  cleanBlocks(f);
  for (let r = 0; r < 3; r++) {
    if (on.number) { number(f); cleanBlocks(f); }
    if (on.dead) while (dead(f)); 
    if (on.hoist && r < 2) { let n = 0; while (n++ < 40 && hoist(f)) cleanHead(f); }
    cleanBlocks(f);
  }
}
const cleanHead = (f) => f.blocks.forEach((b, i) => { b.id = i; });
/** Whole program: callees first, so small functions are already small when they are copied into their callers. */
export function optimize(fns, locs, on = PASSES) {
  const calls = new Map(); for (const f of fns.values()) for (const b of f.blocks) for (const i of b.ins) if (i.sym && (i.op === 'call' || i.op === 'sym')) calls.set(i.sym, (calls.get(i.sym) || 0) + (i.op === 'sym' ? 2 : 1));
  const state = new Map();
  const go = (f) => {
    state.set(f, 1); const callees = new Set(); for (const b of f.blocks) for (const i of b.ins) if (i.op === 'call' && i.sym && fns.has(i.sym)) callees.add(fns.get(i.sym));
    for (const g of callees) if (!state.has(g)) go(g);
    if (on.inline) inline(f, fns, calls, locs); improve(f, on); f.done = true;
  };
  for (const f of fns.values()) if (!state.has(f)) go(f);
}
/** Constants that are only handed to calls or returned: they never need a register of their own. */
export function constantsOnlyPassed(f) {
  const { n, at } = defCounts(f), set = new Map();
  for (let v = 1; v < f.nv; v++) if (n[v] === 1 && at[v]?.op === 'const') set.set(v, at[v].imm);
  for (const b of f.blocks) { for (const i of b.ins) if (i.op !== 'call' && i.op !== 'note') uses(i).forEach((v) => set.delete(v)); else if (i.op === 'call' && !i.sym) set.delete(i.a); if (b.term.op === 'br') { set.delete(b.term.a); set.delete(b.term.b); } }
  return set;
}
