// Draws the 5 x 7 letters (with room for Turkish marks above and below) and writes them as a Söz table.
import { writeFileSync } from 'node:fs';
import { toByte } from '../src/soz/parse.js';
const G = { A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E11101711110E', H: '1111111F111111',
  I: '0E04040404040E', J: '0702020202120C', K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11191513111111', O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211',
  S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04', W: '11111115151B11', X: '11110A040A1111', Y: '11110A04040404', Z: '1F01020408101F',
  a: '00000E010F110F', b: '10101E1111111E', c: '00000E1110110E', d: '01010F1111110F', e: '00000E111F100E', f: '06081C08080808', g: '00000F1111110F010E', h: '10101E11111111', 'ı': '00000C0404040E', i: '04000C0404040E',
  j: '0200060202020202120C'.slice(0, 18), k: '10101214181412', l: '0C04040404040E', m: '00001A15151515', n: '00001E11111111', o: '00000E1111110E', p: '00001E1111111E1010', q: '00000F1111110F0101', r: '00001619101010', s: '00000F100E011E',
  t: '08081C08080906', u: '0000111111110F', v: '00001111110A04', w: '0000111115150A', x: '0000110A040A11', y: '0000111111110F010E', z: '00001F0204081F',
  0: '0E11131519110E', 1: '040C040404040E', 2: '0E11010608101F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E', 6: '0608101E11110E', 7: '1F010204080808', 8: '0E11110E11110E', 9: '0E11110F01020C',
  '!': '04040404040004', '"': '0A0A0A00000000', '#': '0A0A1F0A1F0A0A', $: '040F140E051E04', '%': '18190204081303', '&': '0C12140815120D', "'": '04040800000000', '(': '02040808080402', ')': '08040202020408', '*': '0004150E150400',
  '+': '0004041F040400', ',': '00000000000C0C0408', '-': '0000001F000000', '.': '00000000000C0C', '/': '00010204081000', ':': '000C0C000C0C00', ';': '000C0C000C0C0408', '<': '02040810080402', '=': '00001F001F0000', '>': '08040201020408',
  '?': '0E110102040004', '@': '0E11171517100E', '[': '0E08080808080E', '\\': '00100804020100', ']': '0E02020202020E', '^': '040A1100000000', _: '0000000000001F', '`': '08040200000000', '{': '02040408040402', '|': '04040404040404', '}': '08040402040408', '~': '00000815020000', '·': '00000004000000' };
const table = new Uint8Array(256 * 11);
const put = (ch, hex, above = '', below = '') => {
  const at = toByte(ch) * 11, rows = hex.match(/../g).map((h) => parseInt(h, 16)); rows.forEach((r, i) => { table[at + 2 + i] = r; });
  (above.match(/../g) || []).forEach((h, i) => { table[at + i] |= parseInt(h, 16); }); (below.match(/../g) || []).forEach((h, i) => { table[at + 9 + i] |= parseInt(h, 16); });
};
for (const c in G) put(c, G[c]);
put('Ğ', G.G, '110E'); put('Ü', G.U, '0A00'); put('Ö', G.O, '0A00'); put('İ', G.I, '0400'); put('Ç', G.C, '', '040C'); put('Ş', G.S, '', '040C');
put('ğ', G.g, '00110E'); put('ü', G.u, '00000A'); put('ö', G.o, '00000A'); put('ç', G.c, '', '040C'); put('ş', G.s, '', '040C'); put('â', G.a, '00040A'); put('î', G['ı'], '00040A'); put('û', G.u, '00040A');
table.set([0, 0, 0x1f, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1f], 127 * 11);
const list = []; for (let i = 0; i < 256; i++) list.push('  ' + Array.from(table.subarray(i * 11, i * 11 + 11)).join(', '));
writeFileSync(new URL('../src/avlu/lib/font.soz', import.meta.url), `// 256 letters, 11 rows each, five dots per row. Written by tools/font.mjs.\nconst LETTER_H = 11\nconst LETTER_W = 6\nvar font: [2816]u8 = [\n${list.join(',\n')}\n]\n`);
// A full turn has 1024 steps; the table holds sine times 16384.
const sine = Array.from({ length: 1024 }, (_, i) => Math.round(16384 * Math.sin((i * Math.PI) / 512)));
const lines = []; for (let i = 0; i < 1024; i += 16) lines.push('  ' + sine.slice(i, i + 16).join(', '));
writeFileSync(new URL('../src/avlu/lib/turn.soz', import.meta.url), `// Sine times 16384 for 1024 steps of a full turn. Written by tools/font.mjs.\nvar sine: [1024]i16 = [\n${lines.join(',\n')}\n]\nfn sin(a: i32) -> i32 { return sine[a & 1023] as i32 }\nfn cos(a: i32) -> i32 { return sine[a + 256 & 1023] as i32 }\n`);
