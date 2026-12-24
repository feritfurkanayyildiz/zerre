// Things that are always true in the processor, whatever program runs. Each one is proved by induction:
// if all of them hold now, they hold after one more clock cycle, and they hold after reset.
import { Aig } from './aig.js';
import { toBits } from './bits.js';
import { Solver } from './sat.js';
import { Checker } from './check.js';
const inRam = (g, bit) => g.and(bit(31), g.all(Array.from({ length: 8 }, (_, i) => bit(23 + i) ^ 1)));
export const RULES = [
  { name: 'x0 is never written', of: (s, g) => g.and(s('wb'), g.all(s.word('ir', 5, 7).map((l) => l ^ 1))) ^ 1 },
  { name: 'the state is one of the five', of: (s, g) => g.and(s('st', 2), g.or(s('st', 1), s('st', 0))) ^ 1 },
  { name: 'a result is stored only in the first cycle of the next instruction', of: (s, g) => g.or(s('wb') ^ 1, g.all([...s.word('st', 3).map((l) => l ^ 1), s('second') ^ 1])) },
  { name: 'only loads and stores wait for memory, only products and quotients wait for the divider', of: (s, g) => { const at = (k) => g.all(s.word('st', 3).map((l, i) => l ^ (k >> i & 1 ^ 1))), op = (k, but = 0) => g.all(s.word('ir', 7).flatMap((l, i) => (but >> i & 1 ? [] : [l ^ (k >> i & 1 ^ 1)]))); return g.and(g.or(at(2) ^ 1, op(0x03, 0x20)), g.or(at(3) ^ 1, op(0x33))); } },
  { name: 'the program counter is a multiple of four', of: (s, g) => g.all(['pc', 'csr.ep', 'csr.tvec'].flatMap((n) => [s(n, 0) ^ 1, s(n, 1) ^ 1])) },
  { name: 'an instruction that is being fetched lies in the RAM', of: (s, g) => g.or(g.all([...s.word('st', 3).map((l) => l ^ 1), s('second'), s('fetch_ok')]) ^ 1, inRam(g, (i) => s('pc', i))) },
  { name: 'a user program that waits for memory waits for the RAM', of: (s, g) => g.or(g.all([s('st', 2) ^ 1, s('st', 1), s('st', 0) ^ 1, s('second'), s('machine') ^ 1]) ^ 1, inRam(g, (i) => s('res', i))) },
];
export const PROMISES = [ // about the pins, given the rules above
  { name: 'a user program never touches anything but the RAM', of: (o, s, g) => g.or(g.and(o('valid'), s('machine') ^ 1) ^ 1, inRam(g, (i) => o('addr', i))) },
  { name: 'reading an instruction never writes', of: (o, s, g) => g.or(g.or(s('st', 0), g.or(s('st', 1), s('st', 2))), g.all([0, 1, 2, 3].map((i) => o('wmask', i) ^ 1))) },
];
/** Returns a list of { name, holds }. */
export function proveRules(net) {
  const g = new Aig(), outs = new Map(toBits(net, g, 'chain').map((o) => [o.name, o.lit])); const state = (n, i = 0) => g.input(`zerre.${n}[${i}]`), next = (n, i = 0) => outs.get(`next zerre.${n}[${i}]`), pin = (n, i = 0) => outs.get(`out ${n}[${i}]`), init = new Map(net.regs.map((r) => [r.name, r.init])), first = (n, i = 0) => init.get('zerre.' + n) >>> i & 1; for (const f of [state, next, first]) f.word = (n, w, lo = 0) => Array.from({ length: w }, (_, i) => f(n, lo + i));
  const now = RULES.map((r) => r.of(state, g)), goals = [...RULES.map((r) => ({ name: r.name, lit: r.of(next, g), start: r.of(first, g) === 1 })), ...PROMISES.map((r) => ({ name: r.name, lit: r.of(pin, state, g), start: true }))], rst = g.input('in rst[0]');
  return goals.map(({ name, lit, start }) => { if (lit < 2) return { name, holds: lit === 1 && start }; const used = g.cone([lit, ...now]), id = new Int32Array(g.size).fill(-1), clauses = []; let n = 0; for (let k = 0; k < g.size; k++) if (used[k] || k === rst >> 1) id[k] = n++; const m = (l) => 2 * id[l >> 1] + (l & 1); for (let k = 1; k < g.size; k++) if (used[k] && g.isAnd(k)) { const o = 2 * id[k], x = m(g.a[k]), y = m(g.b[k]); clauses.push([o ^ 1, x], [o ^ 1, y], [o, x ^ 1, y ^ 1]); } if (used[0]) clauses.push([1]); for (const l of now) if (l > 1) clauses.push([m(l)]); clauses.push([m(rst ^ 1)], [m(lit ^ 1)]);
    const c = new Checker(n); for (const q of clauses) c.given(q); let fine = true, steps = 0; const s = new Solver(n, (q) => { steps++; if (!c.follows(q)) fine = false; }); for (const q of clauses) s.add(q); const r = s.solve([]); return { name, holds: start && r === false && fine && c.follows([]), steps }; });
}
