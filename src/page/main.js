// The page: a little computer in the middle, and three questions you can ask it.
import { SECOND_TICKS } from '../machine/state.js';
import { World } from './world.js';
import { Monitor, connect, keyCode, spot, parts, W, H } from './screen.js';
import { Sound } from './sound.js';
import { say, setLang, language, $, ago } from './say.js';
import { land } from './land.js';
import { WhyPanel } from './cards.js';
import { Lift } from './lift.js';
import { Breaker } from './breaker.js';
import { info } from './info.js';
import { tour } from './tour.js';
import { toByte } from '../soz/parse.js';
export class App {
  constructor() {
    this.mode = 'boot'; this.sound = new Sound(); this.screen = new Monitor($('screen')); this.screen2 = new Monitor($('screen2')); this.spot = null; $('land').innerHTML = land(); this.pointer = { x: 240, y: 135 }; this.cards = new WhyPanel(this); this.breaker = new Breaker(this); this.lift = new Lift(this); this.words(); this.hint(say('Bilgisayar açılıyor: işletim sistemi şu anda derleniyor…', 'Starting up: the operating system is being compiled right now…')); setTimeout(() => this.start(), 60);
  }
  start() {
    this.world = new World(); this.world.rec.run(9e6); this.last = performance.now(); $('boot').classList.add('gone'); setTimeout(() => $('boot').remove(), 700); this.setMode('play'); const send = (k, p) => { this.world.input(k, p); if (!this.touched && (k === 1 || k === 4)) { this.touched = true; setTimeout(() => this.mode === 'play' && $('ask').classList.add('call'), 6000); } }, live = () => this.mode === 'play' || this.mode === 'break';
    this.send = send; this.flush = [connect($('screen'), send, live), connect($('screen2'), send, () => this.mode === 'break')]; for (const id of ['screen', 'screen2']) $(id).addEventListener('pointermove', (e) => { this.pointer = spot($(id), e); if (this.mode === 'ask') this.look(e); }); $('screen').addEventListener('pointerleave', () => { $('lens').hidden = true; }); $('screen').addEventListener('pointerdown', (e) => { if (this.mode === 'ask') { const p = spot($('screen'), e); this.cards.ask(p.x, p.y); } });
    this.buttons(); if (matchMedia('(pointer: coarse)').matches) this.touch = true; this.setMode('play'); this.fromLink(); requestAnimationFrame((t) => this.frame(t)); $('screen').focus({ preventScroll: true });
  }
  fromLink() { const m = /^#boz=([\d.,]+)$/.exec(location.hash); if (!m) return; this.world.pass(0); let n = 0; const wait = setInterval(() => { if (this.world.m.tick > 3 * SECOND_TICKS || ++n > 200) { clearInterval(wait); this.setMode('break'); this.breaker.cut(m[1].split(',').map((q) => { const [net, value] = q.split('.').map(Number); return { net, value: value ? 1 : 0 }; })); } }, 100); }
  /** Draws, and lets time pass while somebody plays. */
  frame(now) { try { this.draw(now); } catch (e) { if (!this.said) console.error(this.said = e); } requestAnimationFrame((t) => this.frame(t)); }
  draw(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; if (document.hidden) return; const live = this.mode === 'play' || this.mode === 'break'; if (live) { for (const f of this.flush) f(); this.world.pass(dt); const p = this.world.picture(this.world.m); this.screen.show(p); if (this.mode === 'break') this.breaker.frame(dt); } this.sound.play(this.world.m.sound, !live); if (this.mode === 'how') this.lift.frame(dt);
  }
  setMode(mode) {
    const from = this.mode; this.mode = mode; document.body.dataset.mode = mode; for (const v of ['ask', 'how', 'break']) $(v).setAttribute('aria-pressed', String(v === mode)); $('time').hidden = mode !== 'ask'; $('side').hidden = mode !== 'ask' && mode !== 'break'; $('cut').hidden = mode !== 'break' || !this.world?.broken; $('lens').hidden = true; $('lift').hidden = mode !== 'how'; $('pad').hidden = !this.touch || (mode !== 'play' && mode !== 'break'); if (mode !== 'ask' && mode !== 'how') $('mark').innerHTML = ''; if (mode !== 'play') $('ask').classList.remove('call'); $('app').inert = mode === 'how';
    if (mode === 'ask' && from !== 'ask' && from !== 'how') { this.tick = this.world.rec.end; this.showAt(this.tick); this.cards.intro(); } if (mode === 'break') this.breaker.open(); if (from === 'break' && mode !== 'break') { this.world.repair(); $('cut').hidden = true; } this.caption(); this.hint(mode === 'play' ? this.touched ? '' : say('Oklarla <b>Yılan</b> oyna. Sonra <b>Neden?</b> de ve bir noktaya dokun.', 'Play <b>Snake</b> with the arrow keys. Then press <b>Why?</b> and touch a dot.') : mode === 'ask' ? say('Zaman durdu. Merak ettiğin noktaya dokun ya da geçmişte gezin.', 'Time has stopped. Touch the dot you wonder about, or travel through the past.') : mode === 'break' ? say('İki bilgisayar aynı tuşları alıyor. Tek fark, çipteki bir tel.', 'Both computers get the same keys. The only difference is one wire on the chip.') : '');
    if (mode === 'play' || mode === 'break') $('screen').focus({ preventScroll: true });
  }
  hint(html) { $('hint').innerHTML = html; }
  caption() { const c = $('whole').querySelector('figcaption'); c.innerHTML = this.mode === 'break' && this.world.broken ? `<b>${say('Sağlam', 'Healthy')}</b>` : ''; }
  // ---- the past ----
  /** Shows the screen as it was after `tick` instructions. */
  showAt(tick) { const { rec } = this.world; this.tick = Math.max(rec.start, Math.min(rec.end, Math.round(tick))); this.past = this.world.picture(this.world.at(this.tick)).slice(); this.screen.show(this.past); $('slider').value = 1000 * (this.tick - rec.start) / Math.max(1, rec.end - rec.start); const d = rec.end - this.tick; $('when').textContent = d < 2 ? say('şimdi', 'now') : ago(d); $('branch').hidden = d < 2; }
  /** A magnifying glass over the dots. */
  look(e) {
    const p = this.pointer, l = $('lens'), g = $('screen').parentElement.getBoundingClientRect(); if (e.pointerType === 'touch') return; l.hidden = false; l.style.left = `${e.clientX - g.left}px`; l.style.top = `${e.clientY - g.top - 86}px`; const c = l.getContext('2d'), im = c.createImageData(99, 99); for (let y = 0; y < 99; y++) for (let x = 0; x < 99; x++) { const sx = p.x - 5 + Math.floor(x / 9), sy = p.y - 5 + Math.floor(y / 9), i = (y * 99 + x) * 4, mid = Math.floor(x / 9) === 5 && Math.floor(y / 9) === 5 && (x % 9 === 0 || y % 9 === 0 || x % 9 === 8 || y % 9 === 8), rgb = mid ? [255, 255, 255] : sx < 0 || sy < 0 || sx >= W || sy >= H ? [13, 6, 34] : parts(this.past[sy * W + sx]); im.data.set([...rgb, 255], i); } c.putImageData(im, 0, 0);
  }
  ring(x, y) { $('mark').innerHTML = `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="7"/><circle cx="${x + 0.5}" cy="${y + 0.5}" r="1.6" style="stroke-width:.7"/>`; }
  /** A dot worth asking about: one that changed a moment ago, otherwise the one under the pointer. */
  goodDot() { const { rec } = this.world, now = this.world.picture(this.world.at(rec.end)).slice(), old = this.world.picture(this.world.at(Math.max(rec.start, rec.end - 4e6))), list = []; for (let i = 0; i < now.length; i++) if (now[i] !== old[i] && Math.abs(i % W - this.pointer.x) + Math.abs(Math.floor(i / W) - this.pointer.y) > 12) list.push(i); const i = list.length ? list[list.length >> 1] : this.pointer.y * W + this.pointer.x; return { x: i % W, y: Math.floor(i / W) }; }
  /** Goes down the lift from a dot, or from the instruction of a card. */
  descend(tick, byte, dot) { this.lift.back = this.mode === 'ask' ? 'ask' : 'play'; this.setMode('how'); return this.lift.open(tick, byte, dot); }
  descendDot(x, y, tick) { const s = this.world.storeOf(x, y, tick); return this.descend(s.tick, s.byte, { x, y, tick }); }
  // ---- words and buttons ----
  words() {
    const t = (id, h) => { $(id).innerHTML = h; }; t('motto', say('Her noktasının nedenini bilen küçük bir bilgisayar', 'A small computer that knows the reason for every dot')); t('ask', `<b>${say('Neden?', 'Why?')}</b><span>${say('bir noktanın geçmişi', 'the past of a dot')}</span>`); t('how', `<b>${say('Nasıl?', 'How?')}</b><span>${say('transistöre kadar in', 'down to the transistor')}</span>`); t('break', `<b>${say('Boz', 'Break')}</b><span>${say('bir teli kes, izle', 'cut a wire and watch')}</span>`); t('tour', say('Gezdir', 'Show me')); t('tongue', language() === 'tr' ? 'EN' : 'TR'); t('sound', this.sound.on ? '♫' : '♪'); $('sound').setAttribute('aria-label', say('ses', 'sound')); $('tongue').setAttribute('aria-label', language() === 'tr' ? 'English' : 'Türkçe'); $('about').setAttribute('aria-label', say('hakkında', 'about')); t('branch', say('Buradan devam et', 'Continue from here')); document.documentElement.lang = language();
  }
  buttons() {
    const on = (id, f) => $(id).addEventListener('click', f), swap = (m) => () => this.setMode(this.mode === m ? 'play' : m); on('ask', swap('ask')); on('break', swap('break')); on('how', () => { if (this.mode === 'ask' && this.spot) return this.descendDot(this.spot.x, this.spot.y, this.spot.tick); const d = this.goodDot(); this.spot = { ...d, tick: this.world.rec.end }; return this.descendDot(d.x, d.y, this.world.rec.end); }); on('sound', () => { $('sound').setAttribute('aria-pressed', String(this.sound.toggle())); this.words(); }); on('tongue', () => { setLang(language() === 'tr' ? 'en' : 'tr'); this.words(); this.setMode(this.mode); this.cards.render(); this.breaker.render(); }); on('about', () => info(this)); on('tour', () => tour(this));
    on('branch', () => { this.world.rec.branch(this.tick); this.world.how = null; this.setMode('play'); }); let want = null; $('slider').addEventListener('input', () => { const { rec } = this.world; if (want === null) requestAnimationFrame(() => { this.showAt(want); this.cards.moved(); want = null; }); want = rec.start + $('slider').value / 1000 * (rec.end - rec.start); }); const step = (d) => { this.showAt(this.tick + d * 250000); this.cards.moved(); }; on('back1', () => step(-1)); on('next1', () => step(1));
    addEventListener('keydown', (e) => { if (e.key !== 'Escape' && !['ask', 'how'].includes(this.mode)) return; if (this.mode === 'how') this.lift.key(e); else if (this.mode === 'ask' && e.key === 'Escape') this.setMode('play'); else if (this.mode === 'ask' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.activeElement !== $('slider')) step(e.key === 'ArrowLeft' ? -1 : 1); });
    for (const b of $('pad').querySelectorAll('[data-key]')) { const k = +b.dataset.key; b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.send(1, k); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => this.send(2, k)); } on('letters', () => $('typed').focus()); $('typed').addEventListener('input', () => { for (const ch of $('typed').value) { const c = toByte(ch); this.send(1, c); this.send(2, c); } $('typed').value = ''; }); $('typed').addEventListener('keydown', (e) => { const c = keyCode(e); if (['Backspace', 'Enter'].includes(e.key) && c) { this.send(1, c); this.send(2, c & 255); e.preventDefault(); } }); addEventListener('blur', () => { for (const k of [1, 2, 3, 4]) if (this.mode === 'play') this.send(2, k); });
  }
}
globalThis.zerre = new App();
