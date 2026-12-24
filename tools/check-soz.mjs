// Type-checks the operating system quickly and prints readable errors.
import { load, showError } from '../src/soz/compile.js';
import { check } from '../src/soz/types.js';
import { read } from './system.mjs';
import { PROGRAMS } from '../src/avlu/system.js';
let bad = 0;
for (const f of ['kernel', ...PROGRAMS]) { if (read(f) === null) continue; let files; try { const l = load(f, read); files = l.files; check(l.decls); } catch (e) { bad++; console.log(`${f}: ${showError(e, files)}`); } }
console.log(bad ? `${bad} with errors` : 'all fine'); process.exit(bad ? 1 : 0);
