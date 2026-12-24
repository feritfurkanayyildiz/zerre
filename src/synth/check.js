// Checks a proof made by somebody else. It shares no code with the solver and trusts nothing but the clauses it was given.
// Every step claims "this clause follows". The check: assume the opposite and follow only forced values; a contradiction must appear.
export class Checker {
  constructor(vars) { this.w = Array.from({ length: vars * 2 }, () => []); this.v = new Int8Array(vars * 2); this.t = []; this.done = 0; this.fixed = 0; this.steps = 0; this.broken = false; }
  #yes(l) { this.v[l] = 1; this.v[l ^ 1] = -1; this.t.push(l); }
  /** Follows forced values. Returns true when two of them disagree. */
  #run() { const { v, w, t } = this; while (this.done < t.length) { const no = t[this.done++] ^ 1, list = w[no]; let keep = 0, clash = false; for (let i = 0; i < list.length; i++) { const c = list[i]; if (c.gone) continue; if (clash) { list[keep++] = c; continue; } const other = c[0] === no ? c[1] : c[0]; if (v[other] === 1) { list[keep++] = c; continue; } let found = -1; for (let k = 2; k < c.length; k++) if (v[c[k]] !== -1) { found = k; break; } if (found >= 0) { const l = c[found]; c[found] = no; c[0] = other; c[1] = l; w[l].push(c); continue; } list[keep++] = c; if (v[other] === -1) clash = true; else this.#yes(other); } list.length = keep; if (clash) return true; } return false; }
  /** A clause that is given (part of the problem). */
  given(lits) { this.#store(lits); }
  #store(lits) { const c = [...new Set(lits)]; if (c.some((l) => c.includes(l ^ 1))) return null; const { v } = this; c.sort((a, b) => (v[a] === -1) - (v[b] === -1)); if (c.length === 0 || v[c[0]] === -1) { this.broken = true; return null; } if (c.length === 1 || v[c[1]] === -1) { if (v[c[0]] !== 1) { this.#yes(c[0]); if (this.#run()) this.broken = true; this.fixed = this.t.length; } if (c.length === 1) return null; } this.w[c[0]].push(c); this.w[c[1]].push(c); return c; }
  /** Does the clause follow? If so it is kept and a handle for forget() comes back. */
  follows(lits) { this.steps++; if (this.broken) return true; const { v, t } = this; let ok = false; for (const l of lits) { if (v[l] === 1) { ok = true; break; } if (v[l] === 0) this.#yes(l ^ 1); } if (!ok) ok = this.#run(); while (t.length > this.fixed) { const l = t.pop(); v[l] = v[l ^ 1] = 0; } this.done = this.fixed; if (!ok) return false; this.last = this.#store(lits); return true; }
  forget(c) { if (c) c.gone = true; }
}
