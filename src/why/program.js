// What the compiler knows about a program, looked up by address: functions, source places, notes,
// and which branches decide whether an instruction runs at all.
export class Program {
  constructor(name, image) {
    this.name = name; this.image = image; this.words = new Int32Array(image.bytes.buffer, image.bytes.byteOffset, image.pcLoc.length); this.end = this.words.length * 4; this.deciders = new Map();
    this.fns = [...image.fns].sort((a, b) => a.at - b.at); this.notesByFn = new Map();
    for (const [pc, list] of image.notes) for (const n of list) { const meta = image.noteText[n.id], fn = image.locs[n.loc].fn; const v = { pc, ...n, ...meta }; if (!this.notesByFn.has(fn)) this.notesByFn.set(fn, []); this.notesByFn.get(fn).push(v); }
  }
  fnAt(pc) { let lo = 0, hi = this.fns.length - 1; while (lo <= hi) { const q = (lo + hi) >> 1, f = this.fns[q]; if (pc < f.at) hi = q - 1; else if (pc >= f.end) lo = q + 1; else return f; } return null; }
  /** Source places of an instruction, innermost first (functions that were copied into others stay visible). */
  chain(pc) { const out = [], { locs, pcLoc } = this.image; for (let l = pcLoc[pc >> 2]; l > 0; l = locs[l].up) out.push(locs[l]); return out; }
  place(p) { const f = this.image.files[Math.floor(p / 0x1000000)]; return { file: f?.name ?? '?', line: (p >> 8) & 0xffff, col: p & 255 }; }
  lineText(p) { const f = this.image.files[Math.floor(p / 0x1000000)]; return f ? f.src.split('\n')[((p >> 8) & 0xffff) - 1]?.trim() ?? '' : ''; }
  /** Notes whose statement contains this instruction, innermost first. */
  notesFor(pc) {
    const out = []; for (const l of this.chain(pc)) { const here = (this.notesByFn.get(l.fn) || []).filter((n) => { const q = this.image.locs[n.loc]; return q.up === l.up && l.p >= n.p && l.p <= n.end; }); here.sort((a, b) => a.end - a.p - (b.end - b.p)); const seen = new Set(); for (const n of here) if (!seen.has(n.id)) { seen.add(n.id); out.push({ ...n, also: here.filter((x) => x.id === n.id).map((x) => x.pc) }); } }
    return out;
  }
  /** The last note above this instruction whose block is still open in the source: it still describes what is going on. */
  noteAbove(pc) {
    const c = this.chain(pc); for (const l of c) { const f = this.image.files[Math.floor(l.p / 0x1000000)], here = (this.notesByFn.get(l.fn) || []).filter((n) => { const q = this.image.locs[n.loc]; return q.up === l.up && n.end < l.p; }); if (!f || !here.length) continue; f.lines ??= f.src.split('\n'); const row = (p) => (p >> 8) & 0xffff, deep = (r) => /^\s*/.exec(f.lines[r - 1])[0].length; here.sort((a, b) => b.p - a.p);
      for (const n of here) { const d = deep(row(n.p)); let ok = deep(row(l.p)) >= d; for (let r = row(n.p); ok && r < row(l.p); r++) if (f.lines[r - 1].trim() && deep(r) < d) ok = false; if (ok) return { ...n, also: here.filter((x) => x.id === n.id).map((x) => x.pc) }; } } return null;
  }
  /** The branches that decide whether the instruction at pc runs (offsets in the image). */
  decide(pc) {
    const f = this.fnAt(pc); if (!f) return []; let d = this.deciders.get(f); if (!d) this.deciders.set(f, (d = controlDependence(this.words, f.at >> 2, f.end >> 2))); return d.of[d.block[(pc - f.at) >> 2]];
  }
}
const isBranch = (w) => (w & 0x7f) === 0x63, isJal = (w) => (w & 0x7f) === 0x6f, isJalr = (w) => (w & 0x7f) === 0x67, rdOf = (w) => w >>> 7 & 31;
const bOff = (w) => (w >> 31 << 12) | (w << 4 & 0x800) | (w >>> 20 & 0x7e0) | (w >>> 7 & 0x1e), jOff = (w) => (w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe);
/** Classic control dependence from post-dominators. Edges into "ebreak" (broken rules) are left out: they are not decisions of the program. */
export function controlDependence(words, from, to) {
  const n = to - from, head = new Uint8Array(n + 1); head[0] = 1; const trap = (i) => i >= 0 && i < n && words[from + i] === 0x00100073;
  for (let i = 0; i < n; i++) { const w = words[from + i]; if (isBranch(w)) { head[i + 1] = 1; const t = i + (bOff(w) >> 2); if (t >= 0 && t < n) head[t] = 1; } else if (isJal(w) && rdOf(w) === 0) { head[i + 1] = 1; const t = i + (jOff(w) >> 2); if (t >= 0 && t < n) head[t] = 1; } else if (isJalr(w) && rdOf(w) === 0) head[i + 1] = 1; }
  const block = new Int32Array(n), starts = []; for (let i = 0; i < n; i++) { if (head[i]) starts.push(i); block[i] = starts.length - 1; }
  const N = starts.length, EXIT = N, succ = []; for (let b = 0; b < N; b++) {
    const i = (starts[b + 1] ?? n) - 1, w = words[from + i], s = []; const go = (t) => { if (t < 0 || t >= n) s.push(EXIT); else if (!trap(t)) s.push(block[t]); };
    if (isBranch(w)) { go(i + (bOff(w) >> 2)); go(i + 1); } else if (isJal(w) && rdOf(w) === 0) go(i + (jOff(w) >> 2)); else if (isJalr(w) && rdOf(w) === 0) s.push(EXIT); else if (w === 0x00100073) s.push(EXIT); else go(i + 1); if (!s.length) s.push(EXIT); succ.push([...new Set(s)]);
  }
  // blocks that never leave (endless loops) are tied to the exit so that every block has a post-dominator
  const pred = Array.from({ length: N + 1 }, () => []); succ.forEach((s, b) => s.forEach((t) => pred[t].push(b)));
  const order = [], seen = new Uint8Array(N + 1); const dfs = (r) => { const st = [[r, 0]]; seen[r] = 1; while (st.length) { const top = st.at(-1); if (top[1] < pred[top[0]].length) { const c = pred[top[0]][top[1]++]; if (!seen[c]) { seen[c] = 1; st.push([c, 0]); } } else { order.push(top[0]); st.pop(); } } };
  dfs(EXIT); for (let b = N - 1; b >= 0; b--) if (!seen[b]) { succ[b].push(EXIT); pred[EXIT].push(b); order.pop(); seen[EXIT] = 0; const keep = order.slice(); order.length = 0; order.push(...keep); dfs(EXIT); }
  const num = new Int32Array(N + 1).fill(-1); order.forEach((b, i) => { num[b] = i; }); const idom = new Int32Array(N + 1).fill(-1); idom[EXIT] = EXIT;
  for (let again = true; again;) { again = false; for (let q = order.length - 2; q >= 0; q--) { const b = order[q]; let d = -1; for (const s of succ[b]) if (idom[s] >= 0) { if (d < 0) d = s; else { let x = s; while (x !== d) { while (num[x] < num[d]) x = idom[x]; while (num[d] < num[x]) d = idom[d]; } } } if (d >= 0 && idom[b] !== d) { idom[b] = d; again = true; } } }
  const of = Array.from({ length: N }, () => []); for (let b = 0; b < N; b++) if (succ[b].length > 1) { const pc = ((starts[b + 1] ?? n) - 1 + from) * 4; if (!isBranch(words[pc >> 2])) continue; for (const s of succ[b]) for (let x = s; x !== idom[b] && x !== EXIT && x >= 0; x = idom[x]) if (!of[x].includes(pc)) of[x].push(pc); }
  return { block, of, starts };
}
