// Puts single WebP pictures one after another into one moving WebP. A picture is [bytes, milliseconds].
const chunk = (name, data) => { const b = Buffer.alloc(8 + data.length + (data.length & 1)); b.write(name, 0, 'latin1'); b.writeUInt32LE(data.length, 4); data.copy(b, 8); return b; }, three = (n) => Buffer.from([n & 255, n >> 8 & 255, n >> 16 & 255]);
/** The chunks that hold the picture itself. */
function inside(webp) { const out = []; for (let at = 12; at + 8 <= webp.length;) { const name = webp.toString('latin1', at, at + 4), size = webp.readUInt32LE(at + 4); if (['VP8 ', 'VP8L', 'ALPH'].includes(name)) out.push(chunk(name, webp.subarray(at + 8, at + 8 + size))); at += 8 + size + (size & 1); } if (!out.length) throw new Error('not a WebP picture'); return Buffer.concat(out); }
export function film(pictures, width, height) {
  const size = [three(width - 1), three(height - 1)], parts = [chunk('VP8X', Buffer.concat([Buffer.from([2, 0, 0, 0]), ...size])), chunk('ANIM', Buffer.from([0, 0, 0, 255, 0, 0]))]; for (const [webp, ms] of pictures) parts.push(chunk('ANMF', Buffer.concat([three(0), three(0), ...size, three(Math.max(20, Math.round(ms))), Buffer.from([2]), inside(webp)])));
  const body = Buffer.concat([Buffer.from('WEBP'), ...parts]), head = Buffer.alloc(8); head.write('RIFF'); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body]);
}
