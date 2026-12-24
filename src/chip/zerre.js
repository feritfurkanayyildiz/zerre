import { parseTel, elaborate } from '../tel/tel.js';
/** The circuit of the processor from its source text. */
export const buildNet = (src) => elaborate(parseTel(src), 'Zerre');
