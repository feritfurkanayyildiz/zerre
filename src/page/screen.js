// The monitor: 480 x 270 dots, 256 fixed colours. Also turns fingers, mouse and keyboard into events for the machine.
import { palette } from '../view/palette.js';
import { toByte } from '../soz/parse.js';
export const W = 480, H = 270;
const table = new Uint32Array(palette().slice().buffer);
export class Monitor { constructor(canvas) { this.canvas = canvas; canvas.width = W; canvas.height = H; this.c = canvas.getContext('2d', { alpha: false }); this.image = this.c.createImageData(W, H); this.dots = new Uint32Array(this.image.data.buffer); } show(bytes) { const { dots } = this; for (let i = 0; i < dots.length; i++) dots[i] = table[bytes[i]]; this.c.putImageData(this.image, 0, 0); } }
export const colour = (c) => { const p = palette(); return `rgb(${p[c * 4]} ${p[c * 4 + 1]} ${p[c * 4 + 2]})`; };
export const parts = (c) => [...palette().subarray(c * 4, c * 4 + 3)];
const NAMES = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 3, ArrowRight: 4, Backspace: 8, Enter: 13, Home: 14, End: 15, PageUp: 16, PageDown: 17, Escape: 27, Delete: 127 };
/** The code the machine knows for a key of the real keyboard, or 0. */
export function keyCode(e) { let c = NAMES[e.key] ?? 0; if (!c && [...e.key].length === 1) { c = toByte(e.key); if (c === 63 && e.key !== '?') return 0; } return c ? c | (e.ctrlKey ? 256 : 0) | (e.shiftKey ? 512 : 0) : 0; }
export const spot = (el, e) => { const r = el.getBoundingClientRect(); return { x: Math.max(0, Math.min(W - 1, Math.floor((e.clientX - r.left) / r.width * W))), y: Math.max(0, Math.min(H - 1, Math.floor((e.clientY - r.top) / r.height * H))) }; };
/** Connects an element with a machine. send(kind, payload); on() says whether events should go there now. */
export function connect(el, send, on) {
  let move = null, down = false; const flush = () => { if (move) { send(3, move.x << 12 | move.y); move = null; } }; el.addEventListener('pointermove', (e) => { if (on()) move = spot(el, e); }); el.addEventListener('pointerdown', (e) => { if (!on() || e.button) return; const p = spot(el, e); move = null; down = true; send(3, p.x << 12 | p.y); send(4, p.x << 12 | p.y); try { el.setPointerCapture(e.pointerId); } catch { /* old browser */ } }); const up = (e) => { if (!down) return; down = false; flush(); const p = spot(el, e); send(5, p.x << 12 | p.y); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { if (!on()) return; e.preventDefault(); send(6, (e.deltaY > 0 ? 1 : -1) & 0xffffff); }, { passive: false }); const held = new Set(); const free = () => { const a = document.activeElement; return !a || a === document.body || a === el || a.classList.contains('play'); };
  addEventListener('keydown', (e) => { if (!on() || !free() || e.metaKey || e.altKey) return; const c = keyCode(e); if (!c || (e.ctrlKey && 'crtwnlf'.includes(e.key.toLowerCase()))) return; e.preventDefault(); if (e.repeat && c <= 4 && false) return; held.add(c & 255); send(1, c); }); addEventListener('keyup', (e) => { const c = keyCode(e) & 255; if (held.delete(c) && on()) send(2, c); }); return flush;
}
