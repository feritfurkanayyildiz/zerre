// Builds the operating system: the kernel image, the programs and the first disk.
import { compile } from '../soz/compile.js';
import { writeFile, encode } from './fs.js';
import { DISK_SIZE } from '../machine/state.js';

export const PROGRAMS = ['yilan', 'dehliz', 'boya', 'defter', 'dosyalar', 'ucbirim', 'saat', 'atolye'];
const APP_ENTRY = (init) => `${init ? 'mv s0, a0\nmv s1, a1\ncall __init\nmv a0, s0\nmv a1, s1\n' : ''}call main\nli a0, 0\nli a7, 0\necall`;
const APP_ASM = 'sys: mv a7, a0\nmv a0, a1\nmv a1, a2\nmv a2, a3\necall\nret';
export const SLOT_BASE = 0x80100000, SLOT_SIZE = 0x80000, APP_AT = 0x4000 + 16;

export function compileApp(name, read, options = {}) {
  let im = compile(name, read, { entry: APP_ENTRY(false), asm: APP_ASM, ...options });
  if (im.hasInit) im = compile(name, read, { entry: APP_ENTRY(true), asm: APP_ASM, ...options });
  const file = new Uint8Array(16 + im.bytes.length), dv = new DataView(file.buffer); dv.setInt32(0, 0x3152525a, true); dv.setInt32(4, file.length, true); dv.setInt32(8, im.bss + 16, true); file.set(im.bytes, 16); im.file = file; return im;
}
export function compileKernel(read, boot, options = {}) {
  const cut = boot.indexOf('sleep:'), entry = boot.slice(0, cut), asm = boot.slice(cut);
  let im = compile('kernel', read, { entry, asm, ...options });
  if (im.hasInit) im = compile('kernel', read, { entry: entry.replace('call kernel_start', 'call __init\n call kernel_start'), asm, ...options }); return im;
}
/** read(name) gives Söz source; extra: [name, text] files that are already on the disk. */
export function buildSystem(read, boot, extra = [], options = {}) {
  const kernel = compileKernel(read, boot, options), apps = {}, disk = new Uint8Array(DISK_SIZE);
  for (const n of PROGRAMS) if (read(n) !== null) { apps[n] = compileApp(n, read, options); writeFile(disk, n, apps[n].file); }
  for (const [name, text] of extra) writeFile(disk, name, encode(text)); return { kernel, apps, disk };
}
/** Puts a fresh machine at its first instruction. */
export function powerOn(m, sys, bootTime = 12 * 3600) { m.ram.fill(0); m.loadImage(sys.kernel.bytes); m.disk.set(sys.disk); m.bootTime = bootTime; return m; }
