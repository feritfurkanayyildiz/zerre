// The disk format of Avlu, for the outside: building the first disk, and handing files in while the machine runs.
import { toByte, fromByte } from '../soz/parse.js';
const FILES = 128, EXTENTS = 20, BLOCK = 1024, FIRST = 17, INODES = 1024;
export const encode = (s) => Uint8Array.from([...s], toByte), decode = (b) => Array.from(b, fromByte).join('');
export function listFiles(disk) {
  const out = [], dv = new DataView(disk.buffer, disk.byteOffset);
  for (let i = 0; i < FILES; i++) {
    const at = INODES + i * 128; if (!disk[at + 29]) continue; const ext = [];
    for (let e = 0; e < EXTENTS; e++) { const n = dv.getUint16(at + 38 + e * 4, true); if (n) ext.push([dv.getUint16(at + 36 + e * 4, true), n]); }
    out.push({ i, name: decode(disk.subarray(at, at + disk[at + 28])), size: dv.getInt32(at + 32, true), ext });
  }
  return out;
}
export function readFile(disk, name) {
  const f = listFiles(disk).find((x) => x.name === name); if (!f) return null; const out = new Uint8Array(f.size); let at = 0;
  for (const [b, n] of f.ext) { const part = disk.subarray(b * BLOCK, (b + n) * BLOCK).subarray(0, f.size - at); out.set(part, at); at += part.length; } return out;
}
/** Writes a file. Returns the changed 512-byte sectors as [number, bytes]; the last one is the switch-over. */
export function writeFile(disk, name, data) {
  const files = listFiles(disk), old = files.find((f) => f.name === name), taken = new Uint8Array(disk.length / BLOCK); taken.fill(1, 0, FIRST); for (const f of files) for (const [b, n] of f.ext) taken.fill(1, b, b + n);
  let i = old ? old.i : 0; if (!old) while (files.some((f) => f.i === i)) i++; const ext = []; let need = Math.ceil(data.length / BLOCK);
  for (let b = FIRST; b < taken.length && need; b++) if (!taken[b]) { if (ext.length && ext.at(-1)[0] + ext.at(-1)[1] === b) ext.at(-1)[1]++; else ext.push([b, 1]); need--; }
  if (need || i >= FILES || ext.length > EXTENTS) throw new Error('disk is full'); const changed = []; let at = 0;
  for (const [b, n] of ext) for (let s = 0; s < n * 2; s++, at += 512) if (at < data.length) { const p = disk.subarray(b * BLOCK + s * 512, b * BLOCK + s * 512 + 512); p.fill(0); p.set(data.subarray(at, at + 512)); changed.push([b * 2 + s, p.slice()]); }
  const p = INODES + i * 128, dv = new DataView(disk.buffer, disk.byteOffset), nm = encode(name); disk.fill(0, p, p + 128); disk.set(nm, p); disk[p + 28] = nm.length; disk[p + 29] = 1; dv.setInt32(p + 32, data.length, true);
  ext.forEach(([b, n], k) => { dv.setUint16(p + 36 + k * 4, b, true); dv.setUint16(p + 38 + k * 4, n, true); }); const s = p >> 9; changed.push([s, disk.slice(s << 9, (s << 9) + 512)]); return changed;
}
