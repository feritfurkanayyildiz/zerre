// Makes dist/zerre.html: one file with everything inside. The same sources always give the same file, byte for byte.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { webfont } from './webfont.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\\/g, '/'), read = (p) => readFileSync(root + p, 'utf8').replace(/\r\n/g, '\n');
/** Puts modules one after another. Each becomes a function that returns what it exports. */
export function bundle(entry) {
  const done = new Map(), out = []; const join = (from, to) => { const p = from.split('/').slice(0, -1); for (const q of to.split('/')) if (q === '..') p.pop(); else if (q !== '.') p.push(q); return p.join('/'); };
  const visit = (path, trail) => {
    if (done.has(path)) { if (!done.get(path)) throw new Error('modules go in a circle: ' + [...trail, path].join(' > ')); return; } done.set(path, false); let src = read(path); const names = [], heads = [];
    src = src.replace(/^import\s+(?:(\{[^}]*\})|\*\s+as\s+(\w+))\s+from\s+'([^']+)';?[ \t]*$/gm, (_, list, star, to) => { if (!to.startsWith('.')) throw new Error(`${path} needs ${to}, which a page does not have`); const p = join(path, to); visit(p, [...trail, path]); heads.push(`const ${star ?? list.replace(/\s+as\s+/g, ': ')} = Z$[${JSON.stringify(p)}];`); return ''; });
    if (/^import\b/m.test(src)) throw new Error('unknown import in ' + path); src = src.replace(/^(.*?)export\s*\{([^}]*)\}\s*(?:from\s+'([^']+)')?;?/gm, (all, before, list, from) => { if (/\/\/|\*/.test(before)) return all; if (from) { const p = join(path, from); visit(p, [...trail, path]); heads.push(`const ${list.replace(/^/, '{').replace(/$/, '}').replace(/\s+as\s+/g, ': ')} = Z$[${JSON.stringify(p)}];`); } for (const n of list.split(',').map((s) => s.trim()).filter(Boolean)) { const [a, b] = n.split(/\s+as\s+/); names.push(from ? (b ?? a) : b ? `${b}: ${a}` : a); } return before; });
    src = src.replace(/^export\s+((?:async\s+)?(?:function\*?|class|const|let)\s+)(\{[^}]*\}|[\w$]+)/gm, (_, kind, name) => { for (const n of name.replace(/[{}]/g, '').split(',')) names.push(n.trim()); return kind + name; }); // "export const a = 1, b = 2" also exports b
    for (const m of read(path).matchAll(/^export\s+(?:const|let)\s+(.*)$/gm)) { let deep = 0, word = '', text = m[1], quote = ''; for (let i = 0; i < text.length; i++) { const c = text[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; } if ('\'"`'.includes(c)) { quote = c; continue; } if ('([{'.includes(c)) deep++; else if (')]}'.includes(c)) deep--; else if (c === ';' && !deep) break; else if (c === ',' && !deep) { const q = /^,\s*([\w$]+)\s*=(?!=|>)/.exec(text.slice(i)); if (q && !names.includes(q[1])) names.push(q[1]); } } void word; }
    if (/^export\b/m.test(src)) throw new Error('unknown export in ' + path); done.set(path, true); out.push(`// ---- ${path} ----\nZ$[${JSON.stringify(path)}] = (() => {\n${heads.join('\n')}\n${src.trim()}\nreturn { ${[...new Set(names)].join(', ')} };\n})();`);
  }; visit(entry, []); return { code: `const Z$ = {};\n${out.join('\n')}`, files: done.size };
}
export function assets() {
  const a = {}; for (const d of ['', 'lib/', 'apps/']) for (const f of readdirSync(root + 'src/avlu/' + d).sort()) if (/\.(soz|s|txt)$/.test(f)) a[`avlu/${d}${f}`] = read(`src/avlu/${d}${f}`); a['cpu.tel'] = read('src/chip/cpu.tel'); a['timing.json'] = read('src/spice/timing.json'); a['zerre.chip'] = readFileSync(root + 'src/chip/zerre.chip').toString('base64'); return a;
}
export function build() {
  const js = bundle('src/page/main.js'), css = read('src/page/style.css').replace('FONT_FILE', `data:font/ttf;base64,${Buffer.from(webfont()).toString('base64')}`), data = JSON.stringify(assets()).replace(/</g, '\\u003c'), code = js.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const put = (t, key, v) => { if (!t.includes(key)) throw new Error('no place for ' + key); return t.split(key).join(v); }; let html = read('src/page/index.html'); html = put(html, '/*CSS*/', css); html = put(html, '/*ASSETS*/', `globalThis.ZERRE_ASSETS=${data}`); html = put(html, '/*CODE*/', code); return { html, files: js.files };
}
if (process.argv[1]?.endsWith('build.mjs')) { const t = performance.now(), { html, files } = build(), bytes = Buffer.from(html); mkdirSync(root + 'dist', { recursive: true }); writeFileSync(root + 'dist/zerre.html', bytes); console.log(`dist/zerre.html  ${(bytes.length / 1e6).toFixed(2)} MB from ${files} modules in ${(performance.now() - t).toFixed(0)} ms\nsha256 ${createHash('sha256').update(bytes).digest('hex')}`); if (bytes.length > 5e6) throw new Error('larger than 5 MB'); }
