// A small circuit simulator: transistors, resistors and capacitors, solved with Newton steps inside an adaptive trapezoidal rule.
// The transistor follows the EKV model: one smooth formula from "off" to "fully on".
import { VDD, GATE } from '../cells/tech.js';
const UT = 0.02585, N = 1.35;
export const FET = { n: { vt: 0.45, kp: 120e-6 }, p: { vt: 0.45, kp: 48e-6 } };
/** Capacitance per micrometre of width: gate to each end, and each end to the ground below (farad). */
export const CAP = { gate: 1.05e-15, end: 0.9e-15 };
const soft = (v) => { const x = v / (2 * UT); if (x > 30) return [x, 1]; const e = Math.exp(x); return [Math.log1p(e), e / (1 + e)]; };
/** Drain current of an n transistor (all voltages against its own bulk) and its slopes for gate, drain, source. */
export function current(par, w, vg, vd, vs, out) {
  const vp = (vg - par.vt) / N, is = 2 * N * par.kp * (w / GATE) * UT * UT, [f, df] = soft(vp - vs), [r, dr] = soft(vp - vd), k = 1 + 0.06 * Math.abs(vd - vs), i0 = is * (f * f - r * r), gf = is * f * df / UT, gr = is * r * dr / UT, s = Math.sign(vd - vs) * 0.06;
  out[0] = i0 * k; out[1] = (gf - gr) / N * k; out[2] = gr * k + i0 * s; out[3] = -gf * k - i0 * s; return out;
}
export class Circuit {
  constructor() { this.names = []; this.index = new Map(); this.fets = []; this.res = []; this.caps = []; this.drive = new Map(); }
  node(n) { let i = this.index.get(n); if (i === undefined) this.index.set(n, (i = this.names.push(n) - 1)); return i; }
  /** Adds a transistor with its own capacitances. w in nanometres. */
  fet(type, g, a, b, w) { const q = { type, g: this.node(g), a: this.node(a), b: this.node(b), w }; this.fets.push(q); const u = w / 1000; this.cap(g, a, CAP.gate * u); this.cap(g, b, CAP.gate * u); this.cap(a, 'VSS', CAP.end * u * 0.5); this.cap(b, 'VSS', CAP.end * u * 0.5); return q; }
  resistor(a, b, r) { this.res.push({ a: this.node(a), b: this.node(b), g: 1 / r }); }
  cap(a, b, c) { if (a !== b) this.caps.push({ a: this.node(a), b: this.node(b), c }); }
  /** A node held at a voltage: a number or a function of time (seconds). */
  source(n, v) { this.drive.set(this.node(n), typeof v === 'number' ? () => v : v); }
  /** Adds the transistors of a library cell. pins: pin -> outer node; inner nets get the prefix. */
  cell(c, pins, prefix = '') { const at = (n) => (n === 'VDD' || n === 'VSS' ? n : pins[n] ?? prefix + n); for (const [type, g, a, b] of c.t) this.fet(type, at(g), at(a), at(b), type === 'p' ? 1500 : 1000); }
  prepare() { this.source('VDD', this.drive.get(this.index.get('VDD')) ?? VDD); this.source('VSS', 0); const n = this.names.length; this.free = []; this.slot = new Int32Array(n).fill(-1); for (let i = 0; i < n; i++) if (!this.drive.has(i)) { this.slot[i] = this.free.length; this.free.push(i); } this.n = this.free.length; this.A = new Float64Array(this.n * this.n); this.b = new Float64Array(this.n); const m = new Map(); for (const c of this.caps) { const k = Math.min(c.a, c.b) * n + Math.max(c.a, c.b), o = m.get(k); if (o) o.c += c.c; else m.set(k, { ...c }); } this.sum = [...m.values()]; this.ic = new Float64Array(this.sum.length); this.v = new Float64Array(n); this.tmp = [0, 0, 0, 0]; }
  /** One Newton solve at time t. h = 0: no capacitors (steady state). Returns the number of rounds, or 0 when it fails. */
  solve(t, h, old, trap) {
    const { v, slot, n, A, b, tmp } = this; for (const [i, f] of this.drive) v[i] = f(t); const kc = trap ? 2 / h : 1 / h;
    for (let round = 1; round <= 60; round++) {
      A.fill(0); b.fill(0); const add = (i, j, g) => { const p = slot[i], q = slot[j]; if (p >= 0 && q >= 0) A[p * n + q] += g; }, flow = (i, c) => { const p = slot[i]; if (p >= 0) b[p] -= c; };
      for (const r of this.res) { const c = (v[r.a] - v[r.b]) * r.g; flow(r.a, c); flow(r.b, -c); add(r.a, r.a, r.g); add(r.b, r.b, r.g); add(r.a, r.b, -r.g); add(r.b, r.a, -r.g); }
      for (const q of this.fets) { let c; if (q.type === 'n') c = current(FET.n, q.w, v[q.g], v[q.a], v[q.b], tmp); else { const u = VDD; c = current(FET.p, q.w, u - v[q.g], u - v[q.a], u - v[q.b], tmp); c[0] = -c[0]; } flow(q.a, c[0]); flow(q.b, -c[0]); add(q.a, q.g, c[1]); add(q.a, q.a, c[2]); add(q.a, q.b, c[3]); add(q.b, q.g, -c[1]); add(q.b, q.a, -c[2]); add(q.b, q.b, -c[3]); }
      if (h) this.sum.forEach((k, i) => { const g = k.c * kc, c = g * (v[k.a] - v[k.b] - (old[k.a] - old[k.b])) - (trap ? this.ic[i] : 0); flow(k.a, c); flow(k.b, -c); add(k.a, k.a, g); add(k.b, k.b, g); add(k.a, k.b, -g); add(k.b, k.a, -g); });
      for (let i = 0; i < n; i++) A[i * n + i] += 1e-12; if (!lu(A, b, n)) return 0; let big = 0; for (let i = 0; i < n; i++) { const d = Math.max(-0.4, Math.min(0.4, b[i])); v[this.free[i]] += d; big = Math.max(big, Math.abs(d)); } if (big < 1e-6) return round;
    } return 0;
  }
  /** Runs until `end` seconds. watch: node names. start: Map name -> voltage as a first guess of the steady state. */
  run(end, watch, { start = {}, tol = 2e-3, max = end / 40 } = {}) {
    this.prepare(); const { v } = this; for (const k in start) if (this.index.has(k)) v[this.index.get(k)] = start[k]; if (!this.solve(0, 0, v, false)) { // steady state the slow way: let time run with everything held
      for (let k = 0, o = v.slice(); k < 400; k++) { this.solve(0, 1e-11, o, false); o = v.slice(); } }
    const ids = watch.map((w) => this.node(w)), out = { t: [0], v: ids.map((i) => [v[i]]) }; let t = 0, h = end / 2000, old = v.slice(), prev = null, ph = h; this.ic.fill(0); let first = true; this.steps = 0;
    while (t < end) {
      h = Math.min(h, max, end - t); const ok = this.solve(t + h, h, old, !first); let err = 0; if (ok && prev) for (const i of this.free) { const guess = old[i] + (old[i] - prev[i]) * h / ph; err = Math.max(err, Math.abs(v[i] - guess)); }
      if (!ok || (err > tol * 25 && h > end * 1e-7)) { v.set(old); h *= ok ? 0.4 : 0.2; if (h < 1e-17) throw new Error('no solution'); continue; }
      this.sum.forEach((k, i) => { const d = v[k.a] - v[k.b] - (old[k.a] - old[k.b]); this.ic[i] = first ? k.c / h * d : 2 * k.c / h * d - this.ic[i]; }); first = false; prev = old; ph = h; old = v.slice(); t += h; this.steps++; out.t.push(t); ids.forEach((i, k) => out.v[k].push(v[i])); if (err < tol * 8) h *= 1.5;
    } return out;
  }
}
/** Solves A x = b in place with pivoting. */
function lu(A, b, n) {
  for (let k = 0; k < n; k++) { let p = k, m = Math.abs(A[k * n + k]); for (let i = k + 1; i < n; i++) { const a = Math.abs(A[i * n + k]); if (a > m) { m = a; p = i; } } if (m < 1e-300) return false; if (p !== k) { for (let j = k; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = b[k]; b[k] = b[p]; b[p] = t; } const d = 1 / A[k * n + k]; for (let i = k + 1; i < n; i++) { const f = A[i * n + k] * d; if (!f) continue; for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j]; b[i] -= f * b[k]; } }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j]; b[i] = s / A[i * n + i]; } return true;
}
/** Time at which a waveform crosses `level` after t0 in the given direction, or -1. */
export function cross(w, k, level, up, t0 = 0) { const { t } = w, v = w.v[k]; for (let i = 1; i < t.length; i++) if (t[i] > t0 && (up ? v[i - 1] < level && v[i] >= level : v[i - 1] > level && v[i] <= level)) { const at = t[i - 1] + (t[i] - t[i - 1]) * (level - v[i - 1]) / (v[i] - v[i - 1]); if (at > t0) return at; } return -1; }
export const ramp = (from, to, at, len) => (t) => (t <= at ? from : t >= at + len ? to : from + (to - from) * (t - at) / len);
