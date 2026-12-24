// The cells as circuits: each transistor is [type, gate, source, drain]. fn gives the logic for the mapper and the simulators.
const inv = (a, y, n = 1) => Array.from({ length: n }, () => [['p', a, 'VDD', y], ['n', a, 'VSS', y]]).flat();
/** An inverter that lets go of its output unless ck is 1 (and ckb is 0). */
const tri = (a, y, ck, ckb, id) => [['p', a, 'VDD', `x${id}p`], ['p', ckb, `x${id}p`, y], ['n', ck, `x${id}n`, y], ['n', a, 'VSS', `x${id}n`]];
const C = (name, pins, out, fn, t, more = {}) => ({ name, pins, out, fn, t, ...more });
export const CELLS = [
  C('INV1', ['A'], 'Y', (a) => ~a, inv('A', 'Y')), C('INV2', ['A'], 'Y', (a) => ~a, inv('A', 'Y', 2)), C('INV4', ['A'], 'Y', (a) => ~a, inv('A', 'Y', 4)), C('INV8', ['A'], 'Y', (a) => ~a, inv('A', 'Y', 8)),
  C('BUF2', ['A'], 'Y', (a) => a, [...inv('A', 'n'), ...inv('n', 'Y', 2)]), C('BUF4', ['A'], 'Y', (a) => a, [...inv('A', 'n', 2), ...inv('n', 'Y', 4)]), C('BUF8', ['A'], 'Y', (a) => a, [...inv('A', 'n', 3), ...inv('n', 'Y', 8)]),
  C('DLY', ['A'], 'Y', (a) => a, [...inv('A', 'n'), ...inv('n', 'm'), ...inv('m', 'k'), ...inv('k', 'Y')]),
  C('NAND2', ['A', 'B'], 'Y', (a, b) => ~(a & b), [['p', 'A', 'VDD', 'Y'], ['p', 'B', 'VDD', 'Y'], ['n', 'A', 'x', 'Y'], ['n', 'B', 'VSS', 'x']]),
  C('NAND2X2', ['A', 'B'], 'Y', (a, b) => ~(a & b), [['p', 'A', 'VDD', 'Y'], ['p', 'B', 'VDD', 'Y'], ['n', 'A', 'x', 'Y'], ['n', 'B', 'VSS', 'x'], ['p', 'A', 'VDD', 'Y'], ['p', 'B', 'VDD', 'Y'], ['n', 'A', 'w', 'Y'], ['n', 'B', 'VSS', 'w']]),
  C('NAND3', ['A', 'B', 'C'], 'Y', (a, b, c) => ~(a & b & c), [['p', 'A', 'VDD', 'Y'], ['p', 'B', 'VDD', 'Y'], ['p', 'C', 'VDD', 'Y'], ['n', 'A', 'x', 'Y'], ['n', 'B', 'w', 'x'], ['n', 'C', 'VSS', 'w']]),
  C('NOR2', ['A', 'B'], 'Y', (a, b) => ~(a | b), [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'Y'], ['n', 'A', 'VSS', 'Y'], ['n', 'B', 'VSS', 'Y']]),
  C('NOR2X2', ['A', 'B'], 'Y', (a, b) => ~(a | b), [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'Y'], ['n', 'A', 'VSS', 'Y'], ['n', 'B', 'VSS', 'Y'], ['p', 'A', 'VDD', 'w'], ['p', 'B', 'w', 'Y'], ['n', 'A', 'VSS', 'Y'], ['n', 'B', 'VSS', 'Y']]),
  C('NOR3', ['A', 'B', 'C'], 'Y', (a, b, c) => ~(a | b | c), [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'w'], ['p', 'C', 'w', 'Y'], ['n', 'A', 'VSS', 'Y'], ['n', 'B', 'VSS', 'Y'], ['n', 'C', 'VSS', 'Y']]),
  C('AND2', ['A', 'B'], 'Y', (a, b) => a & b, [['p', 'A', 'VDD', 'm'], ['p', 'B', 'VDD', 'm'], ['n', 'A', 'x', 'm'], ['n', 'B', 'VSS', 'x'], ...inv('m', 'Y', 1)]),
  C('OR2', ['A', 'B'], 'Y', (a, b) => a | b, [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'm'], ['n', 'A', 'VSS', 'm'], ['n', 'B', 'VSS', 'm'], ...inv('m', 'Y', 1)]),
  C('AOI21', ['A', 'B', 'C'], 'Y', (a, b, c) => ~(a & b | c), [['p', 'A', 'VDD', 'q'], ['p', 'B', 'VDD', 'q'], ['p', 'C', 'q', 'Y'], ['n', 'A', 'x', 'Y'], ['n', 'B', 'VSS', 'x'], ['n', 'C', 'VSS', 'Y']]),
  C('OAI21', ['A', 'B', 'C'], 'Y', (a, b, c) => ~((a | b) & c), [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'Y'], ['p', 'C', 'VDD', 'Y'], ['n', 'A', 'q', 'Y'], ['n', 'B', 'q', 'Y'], ['n', 'C', 'VSS', 'q']]),
  C('AOI22', ['A', 'B', 'C', 'D'], 'Y', (a, b, c, d) => ~(a & b | c & d), [['p', 'A', 'VDD', 'q'], ['p', 'B', 'VDD', 'q'], ['p', 'C', 'q', 'Y'], ['p', 'D', 'q', 'Y'], ['n', 'A', 'x', 'Y'], ['n', 'B', 'VSS', 'x'], ['n', 'C', 'w', 'Y'], ['n', 'D', 'VSS', 'w']]),
  C('OAI22', ['A', 'B', 'C', 'D'], 'Y', (a, b, c, d) => ~((a | b) & (c | d)), [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'Y'], ['p', 'C', 'VDD', 'w'], ['p', 'D', 'w', 'Y'], ['n', 'A', 'q', 'Y'], ['n', 'B', 'q', 'Y'], ['n', 'C', 'VSS', 'q'], ['n', 'D', 'VSS', 'q']]),
  C('XOR2', ['A', 'B'], 'Y', (a, b) => a ^ b, [['p', 'A', 'VDD', 'x'], ['p', 'B', 'x', 'm'], ['n', 'A', 'VSS', 'm'], ['n', 'B', 'VSS', 'm'], ['p', 'A', 'VDD', 'q'], ['p', 'B', 'VDD', 'q'], ['p', 'm', 'q', 'Y'], ['n', 'A', 'w', 'Y'], ['n', 'B', 'VSS', 'w'], ['n', 'm', 'VSS', 'Y']]),
  C('XNOR2', ['A', 'B'], 'Y', (a, b) => ~(a ^ b), [['p', 'A', 'VDD', 'm'], ['p', 'B', 'VDD', 'm'], ['n', 'A', 'x', 'm'], ['n', 'B', 'VSS', 'x'], ['p', 'A', 'VDD', 'w'], ['p', 'B', 'w', 'Y'], ['p', 'm', 'VDD', 'Y'], ['n', 'A', 'q', 'Y'], ['n', 'B', 'q', 'Y'], ['n', 'm', 'VSS', 'q']]),
  C('MUX2', ['A', 'B', 'S'], 'Y', (a, b, s) => a & s | b & ~s, [...inv('S', 'k'), ['p', 'A', 'VDD', 'q'], ['p', 'S', 'VDD', 'q'], ['p', 'B', 'q', 'm'], ['p', 'k', 'q', 'm'], ['n', 'A', 'x', 'm'], ['n', 'S', 'VSS', 'x'], ['n', 'B', 'w', 'm'], ['n', 'k', 'VSS', 'w'], ...inv('m', 'Y')]),
  C('DFF', ['D', 'CK'], 'Q', null, [...inv('CK', 'cb'), ...inv('cb', 'ci'), ...tri('D', 'a', 'cb', 'ci', 1), ...inv('a', 'b'), ...tri('b', 'a', 'ci', 'cb', 2), ...tri('b', 'c', 'ci', 'cb', 3), ...inv('c', 'e'), ...tri('e', 'c', 'cb', 'ci', 4), ...inv('c', 'Q')], { kind: 'flop' }),
  // register 0 always reads as zero: no memory, only the two read drivers, with their data input tied to the supply
  C('RZERO', ['E', 'EB', 'F', 'FB'], 'QA', null, [...tri('VDD', 'QA', 'E', 'EB', 1), ...tri('VDD', 'QB', 'F', 'FB', 2)], { kind: 'zero', outs: ['QA', 'QB'] }),
  // one bit of the register file: a latch and two read drivers on shared wires
  C('RBIT', ['D', 'W', 'WB', 'E', 'EB', 'F', 'FB'], 'QA', null, [...tri('D', 'a', 'W', 'WB', 1), ...inv('a', 'b'), ...tri('b', 'a', 'WB', 'W', 2), ...tri('a', 'QA', 'E', 'EB', 3), ...tri('a', 'QB', 'F', 'FB', 4)], { kind: 'bit', outs: ['QA', 'QB'] }),
];
/** Cells without logic: empty space and the contacts that keep the ground under the transistors quiet. */
export const EMPTY = [{ name: 'FILL1', cols: 1 }, { name: 'FILL2', cols: 2 }, { name: 'FILL4', cols: 4 }, { name: 'FILL8', cols: 8 }, { name: 'TAP', cols: 2, tap: true }];
export const cellByName = Object.fromEntries(CELLS.map((c) => [c.name, c]));
