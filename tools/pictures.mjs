// Takes the pictures of the README from the finished page, in an installed Chrome or Edge without a window.
//   node tools/pictures.mjs [desktop|fall|why|how|break ...]     writes docs/fall.webp and the others
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from './build.mjs';
import { film } from './film.mjs';
import { script, screenPng } from './shot.mjs';
import { system } from './system.mjs';
import { powerOn } from '../src/avlu/system.js';
import { Machine, SECOND_TICKS, applyInput } from '../src/machine/state.js';
import { run as machine } from '../src/machine/fast.js';
const BROWSERS = [process.env.BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'], exe = BROWSERS.find((p) => p && existsSync(p)); if (!exe) throw new Error('no browser found; name one with BROWSER=');
const OUT = process.env.OUT ?? new URL('../docs/', import.meta.url), sleep = (ms) => new Promise((q) => setTimeout(q, ms)), home = mkdtempSync(join(tmpdir(), 'zerre-')), page = join(home, 'zerre.html'); writeFileSync(page, build().html);
const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(home, 'user')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--force-prefers-reduced-motion=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const address = await new Promise((q, no) => { let s = ''; child.stderr.on('data', (d) => { s += d; const m = /ws:\/\/[^\s]+/.exec(s); if (m) q(m[0]); }); child.on('exit', () => no(new Error('the browser stopped\n' + s))); setTimeout(() => no(new Error('the browser does not answer\n' + s)), 20000); });
const ws = new WebSocket(address), open = new Map(); let id = 0, session; await new Promise((q) => { ws.onopen = q; }); ws.onmessage = (m) => { const a = JSON.parse(m.data), f = open.get(a.id); if (f) { open.delete(a.id); a.error ? f[1](new Error(a.error.message)) : f[0](a.result); } };
const call = (method, params = {}) => new Promise((q, no) => { open.set(++id, [q, no]); ws.send(JSON.stringify({ id, method, params, sessionId: session })); });
const run = async (code) => { const r = await call('Runtime.evaluate', { expression: `(async () => { const z = globalThis.zerre, $ = (q) => document.querySelector(q), wait = (ms) => new Promise((q) => setTimeout(q, ms)); ${code} })()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
/** Opens the page fresh, in English, at the given size. */
const fresh = async (width, height, deviceScaleFactor = 1) => { await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false }); await call('Page.navigate', { url: 'about:blank' }); await call('Page.navigate', { url: 'file:///' + page.replaceAll('\\', '/') }); for (let k = 0; k < 200; k++) { await sleep(50); if (await run('return z?.world && z.mode === "play"').catch(() => 0)) break; } await run('if (document.documentElement.lang !== "en") $("#tongue").click();'); };
/** Saves the page, or a part of it: x, y, width, height. */
const shoot = async (name, part) => { const { data } = await call('Page.captureScreenshot', { ...name.endsWith('.webp') ? { format: 'webp', quality: 82 } : { format: 'png' }, ...part && { clip: { x: part[0], y: part[1], width: part[2], height: part[3], scale: 1 } } }), b = Buffer.from(data, 'base64'); writeFileSync(new URL(name, OUT), b); console.log(name.padEnd(12), (b.length / 1024).toFixed(0), 'KB'); };
const HEAD = 'const p = z.world.picture(z.world.m); let dot; for (let i = 45 * 480; i < 200 * 480 && !dot; i++) if (p[i] === 42 && p[i + 1] === 42 && p[i + 2] === 42 && p[i + 481] === 42) dot = { x: i % 480 + 1, y: (i / 480 | 0) + 1 }; if (!dot) throw new Error("no snake");', TURN = 'const press = async (k) => { z.send(1, k); await wait(90); z.send(2, k); await wait(330); }; await press(2); await press(4);';
const SIZE = [860, 556];
const scenes = {
  desktop() { const m = powerOn(new Machine(), system()); for (const [at, e] of script('@0.3 click 274 34;@0.8 app 7;@1.6 drag 150 20 121 14;@2.4 app 1;@3.2 drag 200 57 316 88;@3.6 press left;@3.9 release left;@4 press up;@4.6 release up')) { machine(m, at); applyInput(m, e); } machine(m, 5.5 * SECOND_TICKS); const b = screenPng(m); writeFileSync(new URL('desktop.png', OUT), b); console.log('desktop.png ', (b.length / 1024).toFixed(0), 'KB'); },
  async why() { await fresh(1180, 700, 1.5); await run(`await wait(250); ${TURN} ${HEAD} z.setMode("ask"); z.pointer = dot; z.cards.ask(dot.x, dot.y); for (let k = 0; k < 80 && !z.cards.a; k++) await wait(50); await wait(900);`); await shoot('why.png', [14, 52, 1160, 476]); },
  async how() { await fresh(1180, 700, 1.5); await run(`await wait(250); ${TURN} ${HEAD} z.descendDot(dot.x, dot.y, z.world.m.tick); for (let k = 0; k < 200 && !z.lift.r; k++) await wait(50); await wait(400); z.lift.go(4); await wait(2600);`); await shoot('chip.webp'); await run('z.lift.go(2); await wait(2600); const on = [...$("#board").children].filter((b) => /on$/.test(b.innerText)).length; if (on !== +$("#tell .lead b").innerText) throw new Error("the labels do not say what the text says");'); await shoot('cell.png'); },
  async break() { await fresh(1180, 700, 1.5); await run('await wait(1500); $("#break").click(); await z.world.chipReady(); await wait(300);'); for (const i of (process.env.CUT ?? '6').split(',')) { await run(`$('[data-i="${i}"]').click(); await wait(7000);`); await shoot(process.env.CUT ? `break${i}.png` : 'break.png', [6, 178, 790, 272]); } },
  async fall() {
    await fresh(...SIZE); await run('await wait(700)'); const shots = []; let on = true, over = false, last = null; const camera = (async () => { while (!over) { if (!on) { last = null; await sleep(5); continue; } const t = performance.now(), { data } = await call('Page.captureScreenshot', { format: 'webp', quality: 52 }); if (last) last[1] = t - last[2]; if (on) shots.push(last = [Buffer.from(data, 'base64'), 60, t]); await sleep(Math.max(0, 85 - (performance.now() - t))); } })();
    const cut = () => { on = false; if (shots.length) shots.at(-1)[1] = 60; }, hold = (ms) => { cut(); shots.at(-1)[1] = ms; };
    await run(TURN + ' await wait(250);'); await run(`${HEAD} z.setMode("ask"); z.ring(dot.x, dot.y); globalThis.dot = dot; await wait(150);`); hold(1100); await run('z.descendDot(dot.x, dot.y, z.world.rec.end); for (let k = 0; k < 200 && !z.lift.r; k++) await wait(50); await wait(500);');
    on = true; await sleep(200); hold(1300); for (const n of [8, 7, 6, 5, 4, 3, 2, 1]) { on = true; await run(`z.lift.go(${n}); await wait(${n === 4 ? 1500 : n < 4 ? 1300 : 480});`); hold(n > 4 ? 900 : 1000); } over = true; await camera;
    const b = film(shots, ...SIZE); writeFileSync(new URL('fall.webp', OUT), b); console.log('fall.webp', (b.length / 1024).toFixed(0), 'KB', shots.length, 'pictures', (shots.reduce((a, s) => a + s[1], 0) / 1000).toFixed(1), 's'); if (process.env.SHEET) [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1].forEach((f, k) => writeFileSync(new URL(`f${k}.webp`, OUT), shots[Math.round(f * (shots.length - 1))][0]));
  },
};
try { const { targetInfos } = await call('Target.getTargets'), { sessionId } = await call('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true }); session = sessionId; await call('Page.enable'); const want = process.argv.slice(2); for (const [name, f] of Object.entries(scenes)) if (!want.length || want.includes(name)) await f(); }
finally { child.removeAllListeners('exit'); const gone = new Promise((q) => child.on('exit', q)); session = undefined; call('Browser.close').catch(() => {}); await Promise.race([gone, sleep(3000)]); child.kill(); await sleep(300); try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { console.log('left behind: ' + home); } }
process.exit();
