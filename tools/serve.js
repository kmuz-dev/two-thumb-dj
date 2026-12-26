// A small file server for this Mac only. Serves four folders and nothing else.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OPEN = ['app', 'engine', 'vendor', 'library'];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.flac': 'audio/flac', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const PORT = Number(process.env.PORT) || 8940;

export const server = createServer((req, res) => {
  const no = (code) => res.writeHead(code).end();
  // Refuse other host names, so a web page cannot reach this server through a trick domain.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) return no(403);
  if (req.method !== 'GET' && req.method !== 'HEAD') return no(405);
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return no(400);
  }
  if (path === '/') path = '/app/index.html';
  const rel = normalize(path).replace(/^[/\\]+/, '');
  if (rel.includes('\0') || !OPEN.includes(rel.split(sep)[0]) || !TYPES[extname(rel)]) return no(404);
  const file = join(ROOT, rel);
  let size;
  try {
    const st = statSync(file);
    if (!st.isFile()) return no(404);
    size = st.size;
  } catch {
    return no(404);
  }
  res.writeHead(200, {
    'Content-Type': TYPES[extname(rel)],
    'Content-Length': size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Two-Thumb DJ is ready: http://localhost:${PORT}`));
}
