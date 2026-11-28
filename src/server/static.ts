import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

const PLACEHOLDER = (app: string, dir: string) =>
  `<!doctype html><meta charset="utf-8"><title>${app}</title><body style="background:#141312;color:#ddd;font:15px system-ui;padding:3em">` +
  `<h1>${app}</h1><p>The server is running, but the renderer has not been built yet (looked in <code>${dir}</code>).</p>` +
  `<p>Run <code>npm run build:renderer</code> and reload.</p>`;

export function serveStatic(rendererDir: string, appName: string, req: IncomingMessage, res: ServerResponse, pathname: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (rel.includes('\0')) {
    res.writeHead(400).end('Bad request');
    return;
  }
  const root = path.resolve(rendererDir);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(root, '.' + path.sep + rel.replace(/^\/+/, ''));
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  let st = existsSync(file) ? statSync(file) : null;
  let target = file;
  if (st?.isDirectory()) {
    target = path.join(file, 'index.html');
    st = existsSync(target) ? statSync(target) : null;
  }
  if (!st || !st.isFile()) {
    if (pathname === '/' && !existsSync(root)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : PLACEHOLDER(appName, root));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const type = MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const rs = createReadStream(target);
  rs.on('error', () => res.destroy());
  rs.pipe(res);
}
