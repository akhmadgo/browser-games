// Local preview of dist/ under the same path as the live site.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const base = '/browser-games/';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' };
const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(base)) { res.writeHead(302, { location: base }); return res.end(); }
  p = p.slice(base.length);
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const file = path.resolve(dist, p);
  const ok = file.startsWith(dist + path.sep);
  try { if (!ok) throw 0; const b = await readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404, { 'content-type': types['.html'] }); res.end(await readFile(path.join(dist, '404.html')).catch(() => 'Not found')); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${base}`));
