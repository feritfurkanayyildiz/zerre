// The rules of the imagined factory: a 0.18 micrometre process of my own, close to real ones of that class.
// All lengths are in nanometres. Everything sits on a grid of 600 (wires) and 300 (transistor gates).
export const P = 600;                       // distance between neighbouring wires
export const TRACKS = 9, HEIGHT = TRACKS * P; // a row of cells is nine wires high
export const LAYERS = ['nwell', 'ndiff', 'pdiff', 'poly', 'cut', 'm1', 'v1', 'm2', 'v2', 'm3', 'v3', 'm4', 'v4', 'm5'];
export const L = Object.fromEntries(LAYERS.map((n, i) => [n, i]));
/** Smallest width and smallest gap per layer. Cuts and vias are squares of exactly `w`. */
export const RULES = {
  nwell: { w: 1200, s: 1200 }, ndiff: { w: 220, s: 280 }, pdiff: { w: 220, s: 280 }, poly: { w: 180, s: 240 }, cut: { w: 200, s: 250 },
  m1: { w: 260, s: 240 }, v1: { w: 260, s: 340 }, m2: { w: 280, s: 280 }, v2: { w: 260, s: 340 }, m3: { w: 280, s: 280 }, v3: { w: 260, s: 340 }, m4: { w: 280, s: 280 }, v4: { w: 260, s: 340 }, m5: { w: 280, s: 280 },
};
export const GATE = 180;                     // length of a transistor
export const WN = 1000, WP = 1500;           // widths of one finger
export const N0 = 400, P0 = HEIGHT - 400 - WP; // lower edges of the two transistor strips
export const RAIL = 440;                     // width of the supply wires (half of it belongs to each row)
export const VDD = 1.8;
/** Wires: resistance per square (ohm) and capacitance (femtofarad per micrometre of length). */
export const WIRE = { m1: { r: 0.08, c: 0.21 }, m2: { r: 0.08, c: 0.2 }, m3: { r: 0.08, c: 0.2 }, m4: { r: 0.08, c: 0.2 }, m5: { r: 0.04, c: 0.22 } }, VIA_R = 5;
