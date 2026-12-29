// Serves the site on this computer only. shot.mjs uses it too.
//
//   node .claude/scripts/server.mjs          http://localhost:8123
//
// The real /api runs on Cloudflare (_worker/), so the Spotify line gets a made-up song here.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 8123;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };

const COVER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="#D9583B" d="M0 0h32v32H0z"/><circle cx="21" cy="12" r="7" fill="#F6D9A8"/><path fill="#2B2A4C" d="m0 24 10-9 8 7 6-5 8 7v8H0z"/></svg>';
const SAMPLE = { playing: true, track: 'Sample Song', artist: 'Sample Artist', url: 'https://open.spotify.com/', art: `data:image/svg+xml,${encodeURIComponent(COVER)}` };

export const createServer = () => http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/api/now-playing') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(SAMPLE));
  const file = path.join(ROOT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
}
