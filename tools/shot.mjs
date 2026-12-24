// Runs the machine and saves what is on its screen: node tools/shot.mjs out.png seconds [events: s:kind:payload ...]
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { Machine, RAM_BASE, SCREEN_W, SCREEN_H, SECOND_TICKS, event, applyInput } from '../src/machine/state.js';
import { run } from '../src/machine/fast.js';
import { system } from './system.mjs';
import { powerOn } from '../src/avlu/system.js';
import { toByte } from '../src/soz/parse.js';
import { palette } from '../src/view/palette.js';
export function png(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export function screenPng(m, scale = 2) {
  const pal = palette(), w = SCREEN_W * scale, h = SCREEN_H * scale, rgb = new Uint8Array(w * h * 3), fb = (m.fb - RAM_BASE) >>> 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = m.ram[fb + (y / scale | 0) * SCREEN_W + (x / scale | 0)] * 4, o = (y * w + x) * 3; rgb[o] = pal[c]; rgb[o + 1] = pal[c + 1]; rgb[o + 2] = pal[c + 2]; } return png(rgb, w, h);
}
/** Small scripts: "@2 click 100 50", "@2.5 key left", "@3 type hello", "@4 app 2". Seconds must not go backwards. */
export function script(text) {
  const out = [], KEYS = { up: 1, down: 2, left: 3, right: 4, back: 8, tab: 9, enter: 13, home: 14, end: 15, esc: 27, space: 32, del: 127 }; let s = 0; const pt = (x, y) => (x << 12) | y;
  const add = (k, p, d = 0.03) => { out.push([Math.round(s * SECOND_TICKS), event(k, p)]); s += d; };
  for (const part of text.split(';')) {
    const w = part.trim().split(' '); if (w[0][0] === '@') s = Math.max(s, Number(w.shift().slice(1))); const [op, ...a] = w;
    if (op === 'key') { const c = KEYS[a[0]] ?? toByte(a[0]); add(1, c); add(2, c); } else if (op === 'press') add(1, KEYS[a[0]] ?? toByte(a[0])); else if (op === 'release') add(2, KEYS[a[0]] ?? toByte(a[0]));
    else if (op === 'type') for (const ch of a.join(' ')) { add(1, toByte(ch), 0.02); add(2, toByte(ch), 0.02); }
    else if (op === 'click') { add(4, pt(+a[0], +a[1])); add(5, pt(+a[0], +a[1])); } else if (op === 'app') { add(4, pt(136 + a[0] * 29, 256)); add(5, pt(136 + a[0] * 29, 256)); }
    else if (op === 'drag') { add(4, pt(+a[0], +a[1])); for (let i = 1; i <= 12; i++) add(3, pt(Math.round(+a[0] + (a[2] - a[0]) * i / 12), Math.round(+a[1] + (a[3] - a[1]) * i / 12))); add(5, pt(+a[2], +a[3])); } else if (op === 'wheel') add(6, a[0] & 0xffff);
  } return out;
}
if (process.argv[1]?.endsWith('shot.mjs')) {
  const [out, secs, text] = process.argv.slice(2), sys = system(), m = powerOn(new Machine(), sys), t = performance.now(); m.waited = 0;
  for (const [at, e] of text ? script(text) : []) { run(m, at); applyInput(m, e); } run(m, Math.round(Number(secs) * SECOND_TICKS));
  writeFileSync(out, screenPng(m)); console.log(m.out.trimEnd().replaceAll('\n', ' / '), `| ${(m.tick / 1e6).toFixed(0)}M ticks in ${(performance.now() - t).toFixed(0)} ms, kernel ${sys.kernel.bytes.length}, ${Object.entries(sys.apps).map(([n, a]) => n + ' ' + a.file.length).join(', ')}`);
}
