// Files that travel inside the page. tools/build.mjs fills this list; in the source tree it is empty.
export const ASSETS = globalThis.ZERRE_ASSETS ?? {};
export const text = (name) => { const t = ASSETS[name]; if (t === undefined) throw new Error('missing file ' + name); return t; };
/** Unpacks a base64 file that was squeezed with deflate. */
export async function unsqueeze(name) { const b = Uint8Array.from(atob(text(name)), (c) => c.charCodeAt(0)); return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
