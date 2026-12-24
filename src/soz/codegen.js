// Söz: three-address code -> RISC-V. Linear scan register allocation, then encoding with late branch sizing.
import { encR, encI, encS, encB, encU, encJ, splitImm, R_OPS, I_OPS, SH_OPS } from '../machine/asm.js';
import { uses, defs, succs, liveness, loops, constantsOnlyPassed } from './opt.js';
import { negate } from './ir.js';

const CALLER = [10, 11, 12, 13, 14, 15, 16, 17, 5, 6, 7, 28, 29], CALLEE = [8, 9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
const T5 = 30, T6 = 31, SP = 2, RA = 1;
const LOAD = { b: 0, h: 1, w: 2, bu: 4, hu: 5 }, STORE = { b: 0, h: 1, w: 2 }, CCF = { eq: 0, ne: 1, lt: 4, ge: 5, ltu: 6, geu: 7 };
const fits = (n) => n >= -2048 && n < 2048;

/** Block order: keep loops together and let the likely path fall through. */
function arrange(f) {
  loops(f); const left = new Set(f.blocks), out = []; let b = f.blocks[0];
  while (left.size) {
    if (!b || !left.has(b)) { b = out.length ? [...left].reduce((x, y) => (y.depth > x.depth ? y : x)) : f.blocks[0]; }
    left.delete(b); out.push(b); const ss = succs(b).filter((s) => left.has(s)); b = ss.length > 1 ? (ss[0].depth >= ss[1].depth ? ss[0] : ss[1]) : ss[0];
  }
  f.blocks = out; out.forEach((x, i) => { x.id = i; });
}
function allocate(f) {
  const start = new Int32Array(f.nv).fill(-1), end = new Int32Array(f.nv).fill(-1), weight = new Float64Array(f.nv), remat = constantsOnlyPassed(f), hint = new Int32Array(f.nv).fill(-1), calls = [];
  liveness(f); let pos = 1;
  const touch = (v, p) => { if (v <= 0) return; if (start[v] < 0 || p < start[v]) start[v] = p; if (p > end[v]) end[v] = p; };
  f.params.forEach((v, i) => { touch(v, 0); hint[v] = 10 + i; });
  for (const b of f.blocks) {
    const w = 10 ** Math.min(b.depth, 6), from = pos; for (let v = 1; v < f.nv; v++) if (b.in[v >> 5] >> (v & 31) & 1) touch(v, from);
    for (const i of [...b.ins, b.term]) {
      for (const v of uses(i)) { touch(v, pos); if (v > 0 && i.op !== 'note') weight[v] += w; }
      if (i.op === 'call') { calls.push(pos); i.args.forEach((v, k) => { if (v > 0 && hint[v] < 0) hint[v] = 10 + k; }); i.rets.forEach((v, k) => { if (hint[v] < 0) hint[v] = 10 + k; }); }
      if (i.op === 'ret') i.args.forEach((v, k) => { if (v > 0 && hint[v] < 0) hint[v] = 10 + k; });
      for (const v of defs(i)) { touch(v, pos + 1); weight[v] += w; }
      pos += 2;
    }
    for (let v = 1; v < f.nv; v++) if (b.out[v >> 5] >> (v & 31) & 1) touch(v, pos);
  }
  const moves = new Map(); for (const b of f.blocks) for (const i of b.ins) if (i.op === 'mov' && i.a > 0) { moves.set(i.d, i.a); if (!moves.has(i.a)) moves.set(i.a, i.d); }
  const list = []; for (let v = 1; v < f.nv; v++) if (start[v] >= 0 && !remat.has(v)) list.push(v); list.sort((a, b) => start[a] - start[b]);
  const reg = new Int32Array(f.nv).fill(-1), spill = new Map(), active = [], freeAt = new Int32Array(32).fill(-1); let ci = 0;
  const crosses = (v) => { while (ci < calls.length && calls[ci] < start[v]) ci++; return ci < calls.length && calls[ci] < end[v] && !(calls[ci] === end[v]); };
  for (const v of list) {
    for (let k = active.length - 1; k >= 0; k--) if (end[active[k]] <= start[v]) { freeAt[reg[active[k]]] = -1; active.splice(k, 1); }
    // a use at the call itself is fine in a temporary; living past it is not
    const over = crosses(v), pool = over ? CALLEE : [...CALLER, ...CALLEE], mv = moves.get(v), want = [hint[v], mv ? reg[mv] : -1].find((r) => r > 0 && pool.includes(r) && freeAt[r] < 0);
    let r = want ?? pool.find((x) => freeAt[x] < 0);
    if (r === undefined) {
      const cost = (x) => weight[x] / (end[x] - start[x] + 1); let worst = v; for (const a of active) if (pool.includes(reg[a]) && cost(a) < cost(worst)) worst = a;
      if (worst !== v) { r = reg[worst]; reg[worst] = -1; spill.set(worst, 0); active.splice(active.indexOf(worst), 1); } else { spill.set(v, 0); continue; }
    }
    reg[v] = r; freeAt[r] = v; active.push(v);
  }
  return { reg, spill, remat, hasCalls: calls.length > 0 };
}

export function generate(f) {
  arrange(f); const { reg, spill, remat, hasCalls } = allocate(f);
  let frame = 0; const slotAt = f.slots.map((s) => { frame = Math.ceil(frame / s.align) * s.align; const a = frame; frame += s.size; return a; }); frame = (frame + 3) & ~3;
  for (const v of spill.keys()) { spill.set(v, frame); frame += 4; }
  const saved = [...new Set(reg)].filter((r) => CALLEE.includes(r)); if (hasCalls) saved.push(RA);
  const saveAt = frame; frame = (frame + saved.length * 4 + 15) & ~15;
  const code = [], labels = new Map(), notes = [], traps = new Map(); let loc = 0;
  const put = (w, x) => code.push({ w, loc, ...x });
  const li = (r, n) => { if (fits(n)) { put(encI(n, 0, 0, r, 0x13)); return; } const [hi, lo] = splitImm(n); put(encU(hi, r, 0x37)); if (lo) put(encI(lo, r, 0, r, 0x13)); };
  const mem = (op, r, b, off, tmp) => { if (!fits(off)) { const [hi, lo] = splitImm(off); put(encU(hi, tmp, 0x37)); put(encR(0, b, tmp, 0, tmp, 0x33)); b = tmp; off = lo; } if (op[0] === 'l') put(encI(off, b, LOAD[op.slice(1)], r, 0x03)); else put(encS(off, r, b, STORE[op.slice(1)])); };
  const src = (v, tmp) => { if (v <= 0) return 0; if (reg[v] >= 0) return reg[v]; if (remat.has(v)) { li(tmp, remat.get(v)); return tmp; } if (!spill.has(v)) throw new Error(`${f.name}: register v${v} has no place`); mem('lw', tmp, SP, spill.get(v), tmp); return tmp; };
  const dst = (v) => (reg[v] >= 0 ? reg[v] : T5), done = (v) => { if (reg[v] < 0 && spill.has(v)) mem('sw', T5, SP, spill.get(v), T6); };
  const addi = (d, a, n, tmp) => { if (fits(n)) { if (d !== a || n) put(encI(n, a, 0, d, 0x13)); } else { li(tmp, n); put(encR(0, tmp, a, 0, d, 0x33)); } };
  /** Moves several values at once; cycles go through a spare register. */
  const shuffle = (pairs) => {
    let regs = pairs.filter(([d, v]) => v > 0 && reg[v] >= 0 && reg[v] !== d).map(([d, v]) => [d, reg[v]]);
    while (regs.length) {
      const k = regs.findIndex(([d]) => !regs.some(([, s]) => s === d));
      if (k >= 0) { const [[d, s]] = regs.splice(k, 1); put(encI(0, s, 0, d, 0x13)); } else { const [d, s] = regs[0]; put(encI(0, s, 0, T6, 0x13)); regs = regs.map(([x, y]) => (y === s ? [x, T6] : [x, y])); void d; }
    }
    for (const [d, v] of pairs) if (v <= 0) li(d, 0); else if (reg[v] < 0) { if (remat.has(v)) li(d, remat.get(v)); else mem('lw', d, SP, spill.get(v), d); }
  };
  const trapFor = (kind) => { const key = `${kind},${loc}`; if (!traps.has(key)) traps.set(key, { kind, loc, id: `T${traps.size}` }); return traps.get(key).id; };
  const branch = (cc, a, b, to) => put(0, { br: CCF[cc], a, b, to });
  const own = f.loc0; loc = own;
  if (frame) addi(SP, SP, -frame, T6); saved.forEach((r, i) => mem('sw', r, SP, saveAt + i * 4, T6));
  { // parameters arrive in a0..a7
    const inReg = [], inStack = []; f.params.forEach((v, i) => { if (reg[v] >= 0) inReg.push([reg[v], 10 + i]); else if (spill.has(v)) inStack.push([v, 10 + i]); });
    for (const [v, r] of inStack) mem('sw', r, SP, spill.get(v), T6);
    let left = inReg.filter(([d, s]) => d !== s); while (left.length) { const k = left.findIndex(([d]) => !left.some(([, s]) => s === d)); if (k >= 0) { const [[d, s]] = left.splice(k, 1); put(encI(0, s, 0, d, 0x13)); } else { const s = left[0][1]; put(encI(0, s, 0, T6, 0x13)); left = left.map(([x, y]) => (y === s ? [x, T6] : [x, y])); } }
  }
  const epilogue = () => { saved.forEach((r, i) => mem('lw', r, SP, saveAt + i * 4, r)); if (frame) addi(SP, SP, frame, T6); put(0x8067); };
  f.blocks.forEach((b, bi) => {
    labels.set(b, code.length);
    for (const i of b.ins) {
      loc = i.loc;
      switch (i.op) {
        case 'const': if (remat.has(i.d)) break; li(dst(i.d), i.imm); done(i.d); break;
        case 'mov': { if (reg[i.d] >= 0) { if (i.a <= 0) li(reg[i.d], 0); else { const s = src(i.a, reg[i.d]); if (s !== reg[i.d]) put(encI(0, s, 0, reg[i.d], 0x13)); } } else { const s = src(i.a, T5); mem('sw', s, SP, spill.get(i.d), T6); } break; }
        case 'bin': {
          const a = src(i.a, T5), d = dst(i.d);
          if (i.b >= 0) { const b2 = src(i.b, T6), [f7, f3] = R_OPS[i.o]; put(encR(f7, b2, a, f3, d, 0x33)); } else if (SH_OPS[i.o + 'i']) { const [f7, f3] = SH_OPS[i.o + 'i']; put(encR(f7, i.imm, a, f3, d, 0x13)); } else put(encI(i.imm, a, I_OPS[i.o === 'sltu' ? 'sltiu' : i.o + 'i'], d, 0x13));
          done(i.d); break;
        }
        case 'load': { const a = src(i.a, T5); mem('l' + i.size, dst(i.d), a, i.imm, T6); done(i.d); break; }
        case 'store': { const a = src(i.a, T5); if (fits(i.imm)) mem('s' + i.size, src(i.b, T6), a, i.imm, T6); else { addi(T5, a, i.imm, T6); mem('s' + i.size, src(i.b, T6), T5, 0, T6); } break; }
        case 'sym': { const d = dst(i.d); put(encU(0, d, 0x17), { hi: i.sym, off: i.imm }); put(encI(0, d, 0, d, 0x13), { lo: 1 }); done(i.d); break; }
        case 'slot': addi(dst(i.d), SP, slotAt[i.slot] + i.imm, T6); done(i.d); break;
        case 'call': {
          let fp = 0; if (!i.sym) { fp = src(i.a, T5); if (fp !== T5) put(encI(0, fp, 0, T5, 0x13)); }
          shuffle(i.args.map((v, k) => [10 + k, v])); if (i.sym) put(0, { call: i.sym }); else put(encI(0, T5, 0, RA, 0x67));
          const back = i.rets.map((v, k) => [v, 10 + k]).filter(([v]) => reg[v] >= 0 || spill.has(v)); for (const [v, r] of back) if (reg[v] < 0) mem('sw', r, SP, spill.get(v), T6);
          const rr = back.filter(([v]) => reg[v] >= 0).map(([v, r]) => [reg[v], r]).filter(([d, s]) => d !== s);
          if (rr.length === 2 && rr[0][0] === rr[1][1]) { if (rr[1][0] === rr[0][1]) { put(encI(0, rr[0][1], 0, T6, 0x13)); put(encI(0, rr[1][1], 0, rr[1][0], 0x13)); put(encI(0, T6, 0, rr[0][0], 0x13)); } else for (const [d, s] of [rr[1], rr[0]]) put(encI(0, s, 0, d, 0x13)); } else for (const [d, s] of rr) put(encI(0, s, 0, d, 0x13));
          break;
        }
        case 'chk': {
          const a = src(i.a, T5); let b2; if (i.b >= 0) b2 = src(i.b, T6); else if (i.imm === 0) b2 = 0; else { li(T6, i.imm); b2 = T6; }
          if (i.kind === 'range') branch('ltu', b2, a, trapFor(i.kind)); else branch('geu', a, b2, trapFor(i.kind)); break;
        }
        case 'chknz': branch('eq', src(i.a, T5), 0, trapFor(i.kind)); break;
        case 'note': notes.push({ at: code.length, id: i.id, loc: i.loc, holes: i.holes.map((h) => { const o = { path: h.path }; if (h.value !== undefined) o.value = h.value; if (h.sym) o.sym = h.sym; if (h.slot !== undefined) o.stack = slotAt[h.slot]; const place = (k) => { if (i.vals?.[k] !== undefined) return { value: i.vals[k] }; const v = i.uses[k]; return v <= 0 ? { value: 0 } : remat.has(v) ? { value: remat.get(v) } : reg[v] >= 0 ? { reg: reg[v] } : { spill: spill.get(v) }; }; if (h.use !== undefined) Object.assign(o, place(h.use)); if (h.use2 !== undefined) o.len = place(h.use2); return o; }) }); break;
        default: throw new Error('codegen ' + i.op);
      }
    }
    const t = b.term, next = f.blocks[bi + 1]; loc = t.loc;
    if (t.op === 'jmp') { if (t.t !== next) put(0, { jmp: t.t }); } else if (t.op === 'br') {
      const a = src(t.a, T5), b2 = src(t.b, T6);
      if (t.f === next) branch(t.cc, a, b2, t.t); else if (t.t === next) branch(negate(t.cc), a, b2, t.f); else { branch(t.cc, a, b2, t.t); put(0, { jmp: t.f }); }
    } else if (t.op === 'ret') { shuffle(t.args.map((v, k) => [10 + k, v])); epilogue(); } else put(0x100073, { trap: 'unreachable' });
  });
  for (const t of traps.values()) { labels.set(t.id, code.length); loc = t.loc; put(0x100073, { trap: t.kind }); }
  // branches reach 4 KB; the ones that need more become an inverted branch around a jump
  const far = new Set(); let at;
  for (let ch = true; ch;) { ch = false; at = [0]; for (const i of code) at.push(at.at(-1) + (far.has(i) ? 8 : 4)); code.forEach((i, k) => { if (i.br !== undefined && !far.has(i)) { const d = at[labels.get(i.to)] - at[k]; if (d < -4096 || d > 4094) { far.add(i); ch = true; } } }); }
  const words = [], locs = [], calls = [], syms = [], trapAt = [];
  code.forEach((i, k) => {
    const pc = at[k], w = words.length;
    if (i.br !== undefined) { const d = at[labels.get(i.to)] - pc; if (far.has(i)) { words.push(encB(8, i.b, i.a, i.br ^ 1), encJ(d - 4, 0)); locs.push(i.loc); } else words.push(encB(d, i.b, i.a, i.br)); } else if (i.jmp) words.push(encJ(at[labels.get(i.jmp)] - pc, 0)); else { if (i.call) calls.push([w, i.call]); if (i.hi) syms.push([w, i.hi, i.off]); if (i.trap) trapAt.push([w, i.trap]); words.push(i.w); }
    locs.push(i.loc);
  });
  return { name: f.name, words, locs, calls, syms, trapAt, notes: notes.map((n) => ({ ...n, at: at[n.at] >> 2 })), frame };
}
