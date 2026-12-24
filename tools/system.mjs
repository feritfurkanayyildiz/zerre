import { readFileSync, existsSync } from 'node:fs';
import { buildSystem } from '../src/avlu/system.js';
const dir = new URL('../src/avlu/', import.meta.url);
export const read = (n) => { for (const d of ['', 'lib/', 'apps/']) { const u = new URL(d + n + '.soz', dir); if (existsSync(u)) return readFileSync(u, 'utf8').replaceAll('\r\n', '\n'); } return null; };
export const boot = readFileSync(new URL('boot.s', dir), 'utf8').replaceAll('\r\n', '\n');
export const files = ['oku.txt', 'deneme.soz'].map((n) => [n, readFileSync(new URL(n.replace('.soz', '.txt'), dir), 'utf8').replaceAll('\r\n', '\n')]);
export const system = (options) => buildSystem(read, boot, files, options);
