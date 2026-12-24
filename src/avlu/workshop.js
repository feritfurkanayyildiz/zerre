// The compiler that answers the Atölye program: reads deneme.soz from the disk, writes back a program or an error.
import { compileApp } from './system.js';
import { readFile, writeFile, decode, encode } from './fs.js';
/** Returns { ok, sectors } where sectors are the disk writes that carry the answer into the machine. */
export function answer(disk, read, name = 'deneme') {
  const copy = disk.slice(), text = readFile(copy, name + '.soz'), src = (n) => (n === name ? decode(text ?? new Uint8Array()) : read(n));
  try { const app = compileApp(name, src); return { ok: true, app, sectors: writeFile(copy, name, app.file) }; } catch (e) {
    if (!e.text && !/disk is full/.test(e.message)) throw e; const said = e.text ?? e.message; return { ok: false, said, sectors: writeFile(copy, 'hata.txt', encode(said)) };
  }
}
/** Brings an answer into the machine at an instruction boundary: disk sectors and the event that announces them. */
export function deliver(m, a) { for (const [s, b] of a.sectors) m.writeSector(s, b); }
