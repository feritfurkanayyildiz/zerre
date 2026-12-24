// Covers the AND gates with cells from the library, as cheaply as possible while staying fast enough.
// For every gate and both of its polarities the best cell is chosen among all small groups of gates ("cuts") that end there.
const K = 4, KEEP = 10;
const VAR = [0xaaaa, 0xcccc, 0xf0f0, 0xff00];
/** All ways to use the cells: for each number of inputs, truth table -> list of { cell, pins (leaf per pin), inv (leaves wanted inverted) }. */
export function patterns(cells) {
  const table = [null, new Map(), new Map(), new Map(), new Map()], perms = (n) => (n === 0 ? [[]] : perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)])));
  for (const c of cells) { if (!c.fn || /^(INV|BUF|DLY)|X2$/.test(c.name)) continue; const n = c.pins.length; for (const p of perms(n)) for (let inv = 0; inv < 1 << n; inv++) { const tt = c.fn(...p.map((l) => VAR[l] ^ (inv >> l & 1 ? 0xffff : 0))) & 0xffff; let list = table[n].get(tt); if (!list) table[n].set(tt, (list = [])); if (!list.some((q) => q.cell === c && q.inv === inv)) list.push({ cell: c, pins: p, inv }); } }
  return table;
}
/** cost: { area(cell), delay(cell) } ; g: gates ; outs: literals that must exist. Returns the chosen cells. */
export function cover(g, outs, table, cost, { limit = Infinity, rounds = 6 } = {}) {
  const N = g.size, used = g.cone(outs), order = []; for (let n = 1; n < N; n++) if (used[n] && g.isAnd(n)) order.push(n);
  // cuts: up to four leaves (sorted) and the truth table over them
  const cuts = new Array(N), refs = new Float32Array(N * 2).fill(1), cnt = new Int32Array(N); for (const n of order) { cnt[g.a[n] >> 1]++; cnt[g.b[n] >> 1]++; } for (const l of outs) cnt[l >> 1]++; for (let n = 0; n < N; n++) refs[2 * n] = refs[2 * n + 1] = Math.max(1, cnt[n] * 0.7);
  const expand = (tt, from, to) => { let r = 0; for (let m = 0; m < 1 << to.length; m++) { let k = 0; for (let i = 0; i < from.length; i++) if (m >> to.indexOf(from[i]) & 1) k |= 1 << i; if (tt >> k & 1) r |= 1 << m; } for (let s = 1 << to.length; s < 16; s *= 2) r |= r << s; return r & 0xffff; };
  const flow = new Float32Array(N); const triv = (n) => ({ l: [n], tt: 0xaaaa }); for (let n = 0; n < N; n++) if (used[n] && !g.isAnd(n)) cuts[n] = [triv(n)];
  for (const n of order) { const x = g.a[n], y = g.b[n], out = [], seen = new Set(); for (const p of cuts[x >> 1]) for (const q of cuts[y >> 1]) { const l = [...new Set([...p.l, ...q.l])].sort((a, b) => a - b); if (l.length > K) continue; const key = l.join(); if (seen.has(key)) continue; seen.add(key); const tt = (expand(p.tt, p.l, l) ^ (x & 1 ? 0xffff : 0)) & (expand(q.tt, q.l, l) ^ (y & 1 ? 0xffff : 0)); let f = 0; for (const k of l) f += flow[k]; if (table[l.length].has(tt) || table[l.length].has(tt ^ 0xffff)) out.push({ l, tt, f }); else out.push({ l, tt, f: f + 1e6 }); } out.sort((a, b) => a.f - b.f || a.l.length - b.l.length); const good = out.slice(0, KEEP); flow[n] = (good[0].f % 1e6 + 1) / Math.max(1, cnt[n]); cuts[n] = [...good, triv(n)]; }
  const INV = cost.area('INV1'), DI = cost.delay('INV1'), at = new Float32Array(2 * N), af = new Float32Array(2 * N), pick = new Array(2 * N).fill(null), need = new Float32Array(2 * N).fill(Infinity); let best = null;
  for (let n = 0; n < N; n++) if (used[n] && !g.isAnd(n)) { at[2 * n + 1] = DI; af[2 * n + 1] = INV / refs[2 * n + 1]; pick[2 * n + 1] = 'inv'; if (n === 0) { at[1] = 0; af[1] = 0; pick[1] = null; } }
  for (let round = 0; round < rounds; round++) {
    const fast = round === 0; for (const n of order) {
      for (let ph = 0; ph < 2; ph++) { let ba = Infinity, bf = Infinity, bp = null; const i = 2 * n + ph; for (const c of cuts[n]) { if (c.l.length === 1) continue; const list = table[c.l.length].get(ph ? c.tt ^ 0xffff : c.tt); if (!list) continue; for (const m of list) { let t = 0, f = cost.area(m.cell.name); for (let k = 0; k < c.l.length; k++) { const j = 2 * c.l[k] + (m.inv >> k & 1); if (at[j] > t) t = at[j]; f += af[j]; } t += cost.delay(m.cell.name); f /= refs[i]; const ok = t <= need[i]; if (fast ? t < ba - 0.01 || (t < ba + 0.01 && f < bf) : bp && ok && ba > need[i] ? true : ok || ba > need[i] ? (ok ? f < bf - 1e-4 || (f < bf + 1e-4 && t < ba) : t < ba) : false) { ba = t; bf = f; bp = { cut: c, m }; } } } at[i] = ba; af[i] = bf; pick[i] = bp; }
      for (let ph = 0; ph < 2; ph++) { const i = 2 * n + ph, j = i ^ 1, t = at[j] + DI, f = af[j] * refs[j] / (refs[j] + 0.0) + INV / refs[i]; if (pick[j] === 'inv' || pick[j] === null) continue; if (pick[i] === null || (fast ? t < at[i] : t <= need[i] && (f < af[i] || at[i] > need[i]))) { at[i] = t; af[i] = f; pick[i] = 'inv'; } }
    }
    // what is really needed, from the outputs back
    const count = new Int32Array(2 * N), todo = [], want = (l) => { if (l > 1 && count[l]++ === 0) todo.push(l); }; let worst = 0; for (const l of outs) if (l > 1) worst = Math.max(worst, at[l]); const lim = Math.max(worst, limit); need.fill(Infinity); for (const l of outs) { need[l] = lim; want(l); } let area = 0, cells = 0;
    const visit = []; { const st = [...todo]; const seen = new Set(st); while (st.length) { const i = st.pop(), p = pick[i]; visit.push(i); const leaves = p === null ? [] : p === 'inv' ? [i ^ 1] : p.cut.l.map((l, k) => 2 * l + (p.m.inv >> k & 1)); for (const j of leaves) { if (j < 2) continue; count[j]++; if (!seen.has(j)) { seen.add(j); st.push(j); } } } }
    visit.sort((a, b) => (at[b] - at[a]) || (b - a)); const chosen = []; for (const i of visit) { const p = pick[i]; if (p === null) continue; const name = p === 'inv' ? 'INV1' : p.m.cell.name, d = cost.delay(name), leaves = p === 'inv' ? [i ^ 1] : p.cut.l.map((l, k) => 2 * l + (p.m.inv >> k & 1)); area += cost.area(name); cells++; for (const j of leaves) need[j] = Math.min(need[j], need[i] - d); chosen.push({ out: i, cell: name, pins: p === 'inv' ? [i ^ 1] : p.m.pins.map((l) => 2 * p.cut.l[l] + (p.m.inv >> l & 1)) }); }
    if (!best || (round > 0 && area < best.area)) best = { chosen, area, worst, cells }; if (round === 0) best.area = Infinity;
    for (let i = 0; i < 2 * N; i++) refs[i] = Math.max(1, round === 0 ? count[i] : (refs[i] + 2 * count[i]) / 3);
  } return best;
}
