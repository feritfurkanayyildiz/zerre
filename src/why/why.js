// "Why?": starts at one dot on the screen and walks back through the instructions that produced it.
// Every step on the way is an instruction that really ran; nothing here guesses.
import { RAM_BASE, SECOND_TICKS, SCREEN_W } from '../machine/state.js';
import { SNAP } from '../record/recorder.js';
import { Trace, ROWS } from './trace.js';
import { Program } from './program.js';
import { Heap } from '../base/heap.js';
import { fromByte } from '../soz/parse.js';

const OFF = (a) => (a - RAM_BASE) >>> 0, SLOT0 = 0x100000, SLOT = 0x80000, APP_AT = 0x4010, TEXT_LIMIT = 48;
/** Places where the walk stops because the answer is known: clock, chance, scheduling. */
const ENDS = { frames: 'time', next_frame: 'time', current: 'time', rand_state: 'chance' };

export class Why {
  /** programs: { kernel: image, name: image, ... }. */
  constructor(rec, scout, programs) { this.rec = rec; this.s = scout; this.kernel = new Program('kernel', programs.kernel); this.apps = Object.entries(programs).filter(([n]) => n !== 'kernel').map(([n, i]) => new Program(n, i)); this.traces = []; this.limit = 1500; }
  add(name, image) { this.apps.push(new Program(name, image)); }

  // ---- finding moments ----
  trace(tick) {
    for (const t of this.traces) if (t.from <= tick && t.to > tick + 1 && t.n > t.first) return t;
    const { rec, s } = this, seg = rec.snaps[rec.before(tick) + 1], busy = Math.max(0.05, seg ? 1 - seg.idle / SNAP : 1), to = Math.min(rec.end, tick + 4000), from = Math.max(rec.start, to - Math.min(SNAP / 2, Math.floor(ROWS / busy)));
    const t = new Trace(rec, s, from, to); t.owner = new Map(); this.traces.unshift(t); if (this.traces.length > 5) this.traces.pop(); this.spent.traces++; return t;
  }
  /** The program an address belongs to, checked against the instruction that was really there. */
  program(t, r) {
    const off = OFF(t.pc(r)); if (off < SLOT0) return { p: this.kernel, at: off, base: 0 }; const slot = Math.floor((off - SLOT0) / SLOT), base = SLOT0 + slot * SLOT + APP_AT, at = off - base, w = t.word(r);
    const fits = (p) => at >= 0 && at < p.end && p.words[at >> 2] === w; const known = t.owner.get(slot); if (known && fits(known)) return { p: known, at, base };
    const good = this.apps.filter(fits); let best = good[0]; if (good.length > 1) { let score = -1; for (const p of good) { let n = 0; for (let q = r, k = 0; q > t.first && k < 4000; q--, k++) { const o = OFF(t.pc(q)) - base; if (o >= 0 && o < SLOT) n += o < p.end && p.words[o >> 2] === t.word(q) ? 1 : -9; } if (n > score || score === -1) { score = n; best = p; } } }
    if (best) t.owner.set(slot, best); return { p: best ?? null, at, base };
  }
  sameSide(t, a, b) { const x = OFF(t.pc(a)), y = OFF(t.pc(b)); return x < SLOT0 ? y < SLOT0 : y >= SLOT0 && Math.floor((x - SLOT0) / SLOT) === Math.floor((y - SLOT0) / SLOT); }
  /** Walks back in the same activation of a function. visit(row) may return true to stop. Returns the row of the call. */
  frame(t, r, visit) {
    let deep = 0; const kernel = OFF(t.pc(r)) < SLOT0; for (let q = r - 1; q >= t.first; q--) {
      if (kernel && t.kind(q) === 16) return q; if (!this.sameSide(t, r, q)) continue; const w = t.word(q), op = w & 0x7f;
      if ((op === 0x67 || op === 0x6f) && t.kind(q) !== 16) { const rd = w >>> 7 & 31; if (rd === 1) { if (deep === 0) return q; deep--; if (deep === 0 && visit?.(q)) return -2; continue; } if (op === 0x67 && rd === 0) { deep++; continue; } }
      if (deep === 0 && visit?.(q)) return -2;
    } return -1;
  }

  // ---- the walk ----
  explain(x, y, tick) {
    const { rec, s } = this, t0 = performance.now(); this.spent = { traces: 0, nodes: 0, hops: 0 }; rec.goTo(s, tick); const fb = s.fb, at = fb + y * SCREEN_W + x | 0, colour = s.ram[OFF(at)];
    const heap = new Heap(), all = [], done = new Map(), leaves = []; const add = (n) => { if (n.w > 0.004) heap.push(-n.w, all.push(n) - 1); };
    // While the dot is only being copied to the screen, how the copying was arranged matters little.
    const from = (parent, w, via) => { const copying = !parent || (parent.copying && (via === 'memory' || (via === 'data' && w >= 0.98))); return { parent, w: parent ? parent.w * w * (parent.copying && !copying && parent.kernel ? 0.12 : 1) : w, via, copying }; };
    const mem = (t, r, a, n) => { // the last write to byte a before row r of trace t
      const sym = OFF(a) < SLOT0 ? this.endAt(a) : this.endInApp(t, r, a); if (sym) { leaves.push({ ...n, kind: sym, tick: t.tick(r) }); return; }
      let q = t.memBefore(a, r); if (q >= 0) return add({ ...n, t, r: q, lane: a - t.addr(q) }); this.spent.hops++; const when = rec.lastWrite(s, OFF(a), t.first < t.n ? t.tick(t.first) : t.from);
      if (when < 0) leaves.push({ ...n, kind: 'image', addr: a, tick: rec.start }); else { const u = this.trace(when); q = u.row(when); add({ ...n, t: u, r: q, lane: a - u.addr(q) }); }
    };
    const reg = (t, r, i, n, lane = 0) => { // lane: the one byte of the value that matters (when it is only being copied)
      if (!i || i === 2) return; let u = t, q = t.regBefore(i, r); for (let k = 0; q < 0 && k < 2 && u.tick(u.first) > rec.start; k++) { u = this.trace(u.tick(u.first) - 1); q = u.regBefore(i, u.row(u === t ? 0 : t.tick(t.first) - 1) + 1); } if (q < 0) return;
      // a counter that steps by a constant is one fact, however many rounds the loop made
      const step = (z) => { const w = u.word(z); return (w & 0x7f) === 0x13 && (w >>> 12 & 7) === 0 && (w >>> 15 & 31) === i && (w >>> 7 & 31) === i; }; if (step(q)) { n = { ...n, w: n.w * 0.93, steps: true }; for (let k = 0; k < 4000 && step(q); k++) { const z = u.regBefore(i, q); if (z < 0) break; q = z; } }
      add({ ...n, t: u, r: q, lane }); };
    const last = this.trace(tick - 1); mem(last, last.row(tick - 1) + 1, at, from(null, 1, 'pixel')); let best = 0, solid = false;
    while (heap.n && this.spent.nodes < 5000 && performance.now() - t0 < this.limit) {
      const n = all[heap.pop()], { t, r } = n; n.kernel = OFF(t.pc(r)) < SLOT0; if (n.w < (best ? Math.max(0.02, best * 0.3) : solid ? 0.02 : 0.012)) break; const key = t.tick(r); if (done.has(key)) continue; done.set(key, n); this.spent.nodes++;
      let again = 0; for (let p = n.parent; p; p = p.parent) if (p.pcv === t.pc(r)) again++; n.pcv = t.pc(r); if (again) { n.w *= 0.45 ** again; if (n.w < 0.004) continue; }
      const w = t.word(r), op = w & 0x7f, a = w >>> 15 & 31, b = w >>> 20 & 31, kind = t.kind(r);
      if (kind === 16) { if (w === 0x73) this.decided(t, r, n, reg, add, from); else leaves.push({ ...n, kind: 'time', tick: t.tick(r) }); continue; }
      if (op === 0x23) { const kernel = n.kernel; reg(t, r, b, from(n, 0.98, 'data'), n.lane); reg(t, r, a, from(n, kernel ? 0.45 : 0.85, 'place')); this.decided(t, r, n, reg, add, from); } else if (op === 0x03) {
        const ad = t.addr(r), dev = (ad >>> 0) < RAM_BASE; if (dev) { const l = this.device(ad >>> 0, t.val(r), t.tick(r)); if (l) { leaves.push({ ...n, ...l }); if (l.kind === 'input') best = Math.max(best, n.w); } continue; }
        mem(t, r, ad + Math.min(n.lane, (kind & 7) - 1) | 0, from(n, 1, 'memory')); reg(t, r, a, from(n, 0.5, 'place'));
      } else if (op === 0x13 && !a || op === 0x37 || op === 0x17) { leaves.push({ ...n, kind: 'const', tick: t.tick(r) }); if (n.w > 0.5) solid = true; this.decided(t, r, n, reg, add, from); } else if (op === 0x13) { reg(t, r, a, from(n, w >> 20 === 0 && (w >>> 12 & 7) === 0 ? 1 : 0.93, 'data'), w >> 20 === 0 ? n.lane : 0); if (n.via === 'data') this.decided(t, r, n, reg, add, from); } else if (op === 0x33) { reg(t, r, a, from(n, 0.9, 'data')); reg(t, r, b, from(n, 0.9, 'data')); this.decided(t, r, n, reg, add, from); } else if (op === 0x63) { reg(t, r, a, from(n, 0.93, 'data')); reg(t, r, b, from(n, 0.93, 'data')); this.decided(t, r, n, reg, add, from); } else if (op === 0x6f || op === 0x67) this.decided(t, r, n, reg, add, from);
    }
    const short = heap.n > 0 && (this.spent.nodes >= 5000 || performance.now() - t0 >= this.limit); // some of the weaker paths were left out
    const rank = { input: 1e6, chance: 12, time: 0.3, image: 1, const: 0.7 }; leaves.sort((p, q) => rank[q.kind] * q.w - rank[p.kind] * p.w); const seen = new Set(), inputs = leaves.filter((l) => l.kind === 'input' && !seen.has(l.input) && seen.add(l.input)).slice(0, 5);
    const answer = { x, y, tick, colour, at: OFF(at), inputs: inputs.map((l) => l.input), leaf: leaves[0]?.kind ?? null }; let main = leaves.find((l) => l.kind !== 'input') ?? leaves[0]; answer.proof = null;
    for (const l of inputs) { const p = this.without(l.input, OFF(at), tick, colour); if (p.changed) { answer.proof = p; main = l; break; } answer.proof ??= p; }
    answer.path = this.path(main); answer.cards = this.cards(main, last, tick, answer); answer.short = short; answer.ms = performance.now() - t0; answer.spent = { ...this.spent }; return answer;
  }
  /** Adds what decided that row r ran: the branch before it, or the call of its function. */
  decided(t, r, n, reg, add, from) {
    const { p, at } = this.program(t, r); if (!p) return; const pcs = p.decide(at), base = t.pc(r) - at | 0; let found = -1;
    const call = this.frame(t, r, (q) => { if (pcs.length && pcs.includes(t.pc(q) - base | 0)) { found = q; return true; } return false; });
    if (found >= 0) add({ ...from(n, n.via === 'branch' ? 0.6 : 0.72, 'branch'), t, r: found }); else if (call >= 0) add({ ...from(n, 0.9, 'call'), t, r: call });
  }
  endAt(a) { this.kends ??= Object.entries(ENDS).map(([k, v]) => [this.kernel.image.symbols.get(k), v]).filter(([q]) => q !== undefined); const o = OFF(a); for (const [q, v] of this.kends) if (o >= q && o < q + 4) return v; return null; }
  endInApp(t, r, a) { if (OFF(t.pc(r)) < SLOT0) return null; const { p, base } = this.program(t, r); if (!p) return null; const q = p.image.symbols.get('rand_state'), o = OFF(a) - base; return q !== undefined && o >= q && o < q + 4 ? 'chance' : null; }
  device(ad, val, tick) {
    if (ad === 0x10002000) { const ins = this.rec.inputs; for (let i = this.rec.firstInput(tick + 1) - 1; i >= 0 && tick - ins[i].tick < SECOND_TICKS; i--) if (ins[i].word === val) return { kind: 'input', input: i, tick: ins[i].tick }; }
    if (ad >= 0x10001000 && ad < 0x10002000) return { kind: 'time', tick }; return null;
  }
  /** The same recording without one input (and without the matching release): does the dot change? */
  without(i, off, tick, colour) {
    const ins = this.rec.inputs, e = ins[i], skip = new Set([i]), kind = e.word >>> 24, pay = e.word & 0xffff; if (tick - e.tick > 40 * SECOND_TICKS) return { input: i, tried: false, changed: false };
    if (kind === 1) for (let k = i + 1; k < ins.length; k++) if (ins[k].word >>> 24 === 2 && (ins[k].word & 0xff) === (pay & 0xff)) { skip.add(k); break; }
    this.rec.goTo(this.s, tick, skip); const now = this.s.ram[off]; return { input: i, tried: true, changed: now !== colour, colour: now };
  }

  // ---- telling it ----
  path(leaf) {
    const out = []; for (let n = leaf; n; n = n.parent) { if (!n.t) continue; const { p, at } = this.program(n.t, n.r); const l = p?.chain(at)[0]; const q = l && p.place(l.p); out.push({ tick: n.t.tick(n.r), pc: n.t.pc(n.r) >>> 0, word: n.t.word(n.r), value: n.t.val(n.r), via: n.via, program: p?.name ?? '?', fn: p?.fnAt(at)?.name ?? '', file: q?.file, line: q?.line, text: l ? p.lineText(l.p) : '' }); } return out;
  }
  /** The nearest note around a row: in its own statement, or in one of the callers. */
  noteOf(t, r) { for (let k = 0, q = r; k < 8 && q >= 0; k++) { const { p, at, base } = this.program(t, q); if (!p) return null; const n = p.notesFor(at)[0]; if (n) return { n, p, base, t, r: q }; const up = p.noteAbove(at); if (up) { const from = this.frame(t, q), pcs = up.also.map((o) => o + base + RAM_BASE | 0); for (let k2 = q; k2 > Math.max(from, t.first - 1); k2--) if (pcs.includes(t.pc(k2))) return { n: up, p, base, t, r: k2 }; } if (OFF(t.pc(q)) < SLOT0 && t.kind(q) === 16) return null; q = this.frame(t, q); } return null; }
  /** The row at which the values of a note can be read. */
  noteRow({ n, base, t, r }) {
    const pcs = n.also.map((o) => o + base + RAM_BASE | 0); const ok = (q) => pcs.includes(t.pc(q)); if (ok(r)) return r;
    if (n.after) for (let q = r; q < t.n && q < r + 60000; q++) if (ok(q)) return q; for (let q = r; q >= t.first; q--) if (ok(q)) return q; return -1;
  }
  cards(leaf, last, tick, answer) {
    const chain = []; for (let n = leaf; n; n = n.parent) if (n.t) chain.push(n); chain.reverse(); const out = [], seen = new Set();
    const push = (t, r, w, more = 0) => { const f = this.noteOf(t, r); if (!f) return; if (more) { const up = this.frame(f.t, f.r); if (up >= 0) push(f.t, up, w - 0.5, more - 1); } const q = this.noteRow(f); if (q < 0) return; const key = f.n.id + f.p.name + f.t.tick(q); if (seen.has(key)) return; seen.add(key); out.push({ kind: 'note', w, tick: f.t.tick(q), pc: f.t.pc(q) >>> 0, f, id: f.n.id, program: f.p.name, place: f.p.place(f.n.p) }); };
    if (chain[0]) push(chain[0].t, chain[0].r, 3); const draw = chain.find((n) => n.via === 'data' || n.via === 'memory' ? OFF(n.t.pc(n.r)) >= SLOT0 && (n.t.kind(n.r) & 8) : false); if (draw) push(draw.t, draw.r, 3, 2); for (const n of chain) push(n.t, n.r, n.w);
    // one note may have been met many times on the way: keep the one nearest to the dot
    const notes = new Map(); for (const c of out) { const k = c.program + c.id, o = notes.get(k); if (!o || c.w > o.w) notes.set(k, c); } let list = [...notes.values()]; list.sort((a, b) => a.tick - b.tick); while (list.length > 5) { let low = 0; list.forEach((c, i) => { if (c.w < list[low].w) low = i; }); list.splice(low, 1); }
    for (const c of list) { this.rec.goTo(this.s, c.tick); c.text = this.fill(c.f.n, c.f.base); delete c.f; delete c.w; }
    if (leaf?.kind === 'input') { const i = leaf.input; list.unshift({ kind: 'input', input: i, word: this.rec.inputs[i].word, tick: this.rec.inputs[i].tick }); } else if (leaf && (leaf.kind !== 'const' || !list.length)) list.unshift({ kind: leaf.kind, tick: leaf.kind === 'image' ? this.rec.start : leaf.tick });
    list.push({ kind: 'pixel', tick, x: answer.x, y: answer.y, colour: answer.colour }); list.sort((a, b) => a.tick - b.tick); return list;
  }
  /** Fills the holes of a note from the state of the scout machine, which stands exactly at that instruction. */
  fill(n, base) {
    const { s } = this, w32 = (o) => s.i32[(o & 0x7fffff) >> 2], place = (h) => (h.value !== undefined ? h.value : h.reg !== undefined ? s.x[h.reg] : h.spill !== undefined ? w32(OFF(s.x[2]) + h.spill) : 0);
    const vals = n.holes.map((h, i) => {
      const ty = n.types[i]; let addr = null, v = null; if (h.sym !== undefined) addr = base + h.sym; else if (h.stack !== undefined) addr = OFF(s.x[2]) + h.stack; else v = place(h);
      for (const q of h.path || []) { if (q.deref) { addr = OFF(v !== null ? v : w32(addr)); v = null; } addr += q.off; if (q.len) addr += 4; }
      if (ty.k === 'text') { let at, len; if (ty.arr) { at = addr; len = ty.arr; } else if (addr !== null) { at = OFF(w32(addr)); len = w32(addr + 4); } else { at = OFF(v); len = h.len ? place(h.len) : 0; } let out = ''; for (let k = 0; k < Math.min(len, TEXT_LIMIT); k++) { const c = s.ram[(at + k) & 0x7fffff]; if (!c) break; out += fromByte(c); } return out; }
      if (v === null) { const o = addr & 0x7fffff; v = ty.size === 1 ? (ty.signed ? s.i8[o] : s.ram[o]) : ty.size === 2 ? (ty.signed ? s.i16[o >> 1] : s.u16[o >> 1]) : w32(o); } if (ty.k === 'enum') return ty.names[v] ?? String(v); if (ty.k === 'char') return fromByte(v & 255); return ty.k === 'bool' ? String(!!v) : String(ty.signed ? v : v >>> 0);
    });
    const out = {}; for (const l in n.text) out[l] = n.text[l].replace(/\{(\d+)\}/g, (_, i) => vals[i]); return out;
  }
}
