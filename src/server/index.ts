import fs from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { GalleryStore } from './gallery';
import os from 'node:os';
import path from 'node:path';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { APP_NAME, DEFAULT_PORT, MCP_PATH, type StatusResponse } from '../shared/protocol';
import { HttpError, saveUpload } from './save';
import { serveStatic } from './static';
import { defaultBrushesDir, listImportedBrushes, serveBrushFile } from './brushes';
import { StudioHub, isLocalOrigin } from './studio';
import { buildMcpServer } from './tools';

export interface ServerOptions {
  port?: number;
  outputDir?: string;
  rendererDir?: string;
  /** Called by POST /api/reveal with a saved file path (Electron: shell.showItemInFolder). */
  onReveal?: (filePath: string) => void;
  log?: (msg: string) => void;
}

export interface RunningServer {
  port: number;
  url: string;
  mcpUrl: string;
  outputDir: string;
  hub: StudioHub;
  http: Server;
  close(): Promise<void>;
}

export class PortInUseError extends Error {
  constructor(public port: number) {
    super(
      `Port ${port} is already in use. Another ${APP_NAME} instance (or program) is listening on 127.0.0.1:${port}. ` +
        `Quit it, or choose another port with the ABANI_PORT environment variable.`,
    );
    this.name = 'PortInUseError';
  }
}

export function defaultOutputDir(): string {
  return process.env.ABANI_OUTPUT || path.join(os.homedir(), 'Pictures', APP_NAME);
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit = 64 * 1024): Promise<any> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > limit) throw new HttpError(413, 'Body too large');
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

export async function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const envPort = process.env.ABANI_PORT ? Number(process.env.ABANI_PORT) : undefined;
  const wantedPort = opts.port ?? (envPort && Number.isInteger(envPort) ? envPort : DEFAULT_PORT);
  const outputDir = path.resolve(opts.outputDir ?? defaultOutputDir());
  const rendererDir = path.resolve(opts.rendererDir ?? path.join(process.cwd(), 'dist', 'renderer'));
  const log = opts.log ?? (() => {});

  const hub = new StudioHub(APP_NAME);
  const gallery = new GalleryStore(outputDir);
  const mcpHandler = createMcpHandler(() => buildMcpServer(hub), {
    onerror: (e: Error) => log(`MCP error: ${e.message}`),
  } as any);
  const mcpNode = toNodeHandler(mcpHandler, { onerror: (e) => log(`MCP adapter error: ${e.message}`) });
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();

  let actualPort = wantedPort;
  const status = (): StatusResponse => ({
    app: APP_NAME,
    port: actualPort,
    mcpUrl: `http://127.0.0.1:${actualPort}${MCP_PATH}`,
    outputDir,
    studioConnected: hub.connected,
  });

  const http = createServer(async (req, res) => {
    try {
      if (!validateHost(req, res) || !validateOrigin(req, res)) return;
      const pathname = (req.url ?? '/').split('?')[0];
      const origin = req.headers.origin;
      if (origin && isLocalOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'content-type, accept, mcp-session-id, mcp-protocol-version',
        }).end();
        return;
      }
      if (pathname === MCP_PATH) {
        if (req.method !== 'POST') return void (await mcpNode(req, res));
        // Parse here so the client app announced at initialize can be credited in the gallery
        // (stateless transport: no later request carries it).
        const body = await readJson(req, 8 * 1024 * 1024);
        for (const msg of Array.isArray(body) ? body : [body]) {
          const info = msg?.method === 'initialize' ? msg.params?.clientInfo : undefined;
          if (info && typeof info.name === 'string') {
            hub.lastClient = { name: info.name.slice(0, 80), ...(typeof info.version === 'string' ? { version: info.version.slice(0, 40) } : {}) };
          }
        }
        await mcpNode(req, res, body);
        return;
      }
      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname);
        return;
      }
      serveStatic(rendererDir, APP_NAME, req, res, pathname);
    } catch (e) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (e instanceof HttpError) {
        res.setHeader('Connection', 'close');
        json(res, e.status, { error: e.message });
      } else {
        log(`Request error: ${(e as Error).message}`);
        json(res, 500, { error: 'Internal error' });
      }
    }
  });

  async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (pathname === '/api/status' && req.method === 'GET') return json(res, 200, status());
    if (pathname === '/api/brushes' && req.method === 'GET') return json(res, 200, { brushes: listImportedBrushes(defaultBrushesDir()) });
    if (pathname.startsWith('/api/brushes/file/') && req.method === 'GET' && serveBrushFile(defaultBrushesDir(), pathname, res)) return;
    if (pathname === '/api/save' && req.method === 'POST') {
      const file = await saveUpload(req, outputDir, url.searchParams.get('kind') ?? '', url.searchParams.get('name') ?? '');
      log(`Saved ${file}`);
      return json(res, 200, { path: file });
    }
    if (pathname === '/api/gallery' && req.method === 'GET') return json(res, 200, { items: gallery.list() });
    if (pathname === '/api/gallery/add' && req.method === 'POST') {
      const item = gallery.add(await readJson(req, 16 * 1024 * 1024));
      log(`Gallery: "${item.title}"${item.model ? ` by ${item.model}` : ''}`);
      return json(res, 200, item);
    }
    const m = /^\/api\/gallery\/(image|thumb)\/([0-9a-f-]{36})$/.exec(pathname);
    if (m && req.method === 'GET') {
      const item = gallery.get(m[2]);
      const file = item && (m[1] === 'image' ? item.path : gallery.thumbPath(item.id));
      if (!file || !fs.existsSync(file)) return json(res, 404, { error: 'Not found' });
      res.writeHead(200, {
        'Content-Type': m[1] === 'image' ? 'image/png' : 'image/jpeg',
        'Content-Length': fs.statSync(file).size,
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (pathname === '/api/reveal' && req.method === 'POST') {
      if (!opts.onReveal) return json(res, 501, { error: 'Reveal is only available in the desktop app' });
      const body = await readJson(req);
      const p = typeof body.path === 'string' ? path.resolve(body.path) : '';
      if (!p || !p.startsWith(outputDir + path.sep)) throw new HttpError(400, 'path must be a file inside the output directory');
      opts.onReveal(p);
      res.writeHead(204).end();
      return;
    }
    json(res, 404, { error: 'Not found' });
  }

  hub.attach(http);
  // Node's default 5 min requestTimeout must never cut an MCP call short; studio waits are bounded above.
  http.requestTimeout = 0;
  http.headersTimeout = 60_000;

  await new Promise<void>((resolve, reject) => {
    http.once('error', (e: NodeJS.ErrnoException) => reject(e.code === 'EADDRINUSE' ? new PortInUseError(wantedPort) : e));
    http.listen(wantedPort, '127.0.0.1', () => resolve());
  });
  const addr = http.address();
  if (addr && typeof addr === 'object') actualPort = addr.port;
  http.on('error', (e) => log(`Server error: ${e.message}`));

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}/`,
    mcpUrl: `http://127.0.0.1:${actualPort}${MCP_PATH}`,
    outputDir,
    hub,
    http,
    async close() {
      hub.close();
      await mcpHandler.close?.();
      http.closeAllConnections?.();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
