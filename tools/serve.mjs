// Builds the page and shows it at http://localhost:8011. Every reload builds again.
import { createServer } from 'node:http';
import { statSync } from 'node:fs';
const port = +(process.env.PORT || 8011), age = () => ['build.mjs', 'webfont.mjs'].map((f) => statSync(new URL(f, import.meta.url)).mtimeMs).join('-');
createServer(async (q, r) => { if (q.url.split('?')[0] !== '/') { r.writeHead(404); return r.end(); } try { const { build } = await import(`./build.mjs?${age()}`), { html } = build(); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); r.end(html); } catch (e) { r.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); r.end(String(e.stack)); } }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
