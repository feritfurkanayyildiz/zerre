// Two languages, and small helpers for building the page.
let lang = (globalThis.navigator?.language ?? 'tr').startsWith('tr') ? 'tr' : 'en';
export const language = () => lang;
export const setLang = (l) => { lang = l; document.documentElement.lang = l; };
export const say = (tr, en) => (lang === 'tr' ? tr : en);
export const pick = (o) => o[lang] ?? o.en ?? o.tr;
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const $ = (id) => document.getElementById(id);
export const num = (n, d = 0) => n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const hex8 = (n) => (n >>> 0).toString(16).padStart(8, '0');
/** "0.42 s before", for a distance in ticks. */
export const ago = (ticks) => { const s = ticks / 15e6; return s < 0.0005 ? say('aynı anda', 'at the same moment') : s < 0.1 ? say(`${num(s * 1000, 1)} ms önce`, `${num(s * 1000, 1)} ms earlier`) : say(`${num(s, 2)} sn önce`, `${num(s, 2)} s earlier`); };
const KEYS = { 1: ['yukarı ok', 'up arrow'], 2: ['aşağı ok', 'down arrow'], 3: ['sol ok', 'left arrow'], 4: ['sağ ok', 'right arrow'], 8: ['geri sil', 'backspace'], 9: ['sekme', 'tab'], 13: ['enter', 'enter'], 27: ['esc', 'esc'], 32: ['boşluk', 'space'] };
/** What an input event was, in words. */
export function eventName(word, letter) {
  const kind = word >>> 24, p = word & 0xffffff, at = `${p >> 12}, ${p & 4095}`; if (kind === 1 || kind === 2) { const k = KEYS[p & 255], n = k ? k[lang === 'tr' ? 0 : 1] : `“${letter(p & 255)}”`; return kind === 1 ? say(`Sen ${n} tuşuna bastın.`, `You pressed ${n}.`) : say(`Sen ${n} tuşunu bıraktın.`, `You released ${n}.`); }
  return kind === 3 ? say(`Fareyi oynattın (${at}).`, `You moved the pointer (${at}).`) : kind === 4 ? say(`Ekrana tıkladın (${at}).`, `You clicked the screen (${at}).`) : kind === 5 ? say(`Düğmeyi bıraktın (${at}).`, `You let go of the button (${at}).`) : kind === 6 ? say('Tekerleği çevirdin.', 'You turned the wheel.') : say('Diske yeni bir dosya geldi.', 'A new file arrived on the disk.');
}
