# MCP server in Electron: research notes (as of 2026-11-27)

Legend: [V] verified from the fetched source, [K] from prior knowledge / adapted, NOT verified live.

## 0. Recommended pins

| Package | Version | Note |
|---|---|---|
| `@modelcontextprotocol/server` | `2.4.0` (npm `latest`) [V] | v2 line, Node >=20, dep `zod ^4.2.0` |
| `@modelcontextprotocol/node` | match v2 (run `npm view @modelcontextprotocol/node version`) | Node http adapter, NOT verified version |
| `@modelcontextprotocol/client` | v2 line | for bridge |
| `zod` | `^4.2.0` (import `zod/v4`) [V] | zod v3 unsupported in v2 |
| `@modelcontextprotocol/sdk` (v1 fallback) | npm `latest` tag is `1.32.2` [V] | v1.x branch gets fixes "for at least six months after 2026-07-27" i.e. until roughly late Jan 2027 [V] |
| `mcp-remote` | `0.17.1` [V] | optional bridge |
| `electron` | `45.5.0` (npm latest) [V]; releases page showed 45.x stable (Chromium 160, Node 26.x snippet, jumbled) | Electron supports latest 3 majors |

Safest choice: v2 is now the stable line (README on `main` says "stable release line, implementing the 2026-07-28 MCP spec"), v1 is maintenance only. v2 `createMcpHandler` defaults to also serving 2025-era clients (stateless legacy mode) [V], but the docs do not name Claude Code/Cursor/Claude Desktop, so smoke test each. If any client fails, fall back to v1 `@modelcontextprotocol/sdk` pinned exactly (code in section 1b), which every client is known to work with.

## 1a. v2 server (packages `@modelcontextprotocol/server` + `@modelcontextprotocol/node`)

Sources: https://github.com/modelcontextprotocol/typescript-sdk , https://ts.sdk.modelcontextprotocol.io/v2/serving/http.html , https://ts.sdk.modelcontextprotocol.io/v2/servers/tools.html , https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2.md , https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling.html , https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28.md

Facts [V]:
- `McpServer` from `@modelcontextprotocol/server`; `registerTool(name, {title, description, inputSchema: z.object({...}), annotations}, handler)`. The old variadic `.tool()` is removed. Raw zod shapes still work via deprecated overloads, but wrap with `z.object()`.
- Image content: `{ type: 'image', data: <base64>, mimeType: 'image/png' }`; can be mixed with text blocks in one `content` array.
- Annotations (`readOnlyHint` etc.) are hints only.
- Stateless HTTP: `createMcpHandler(factory)` builds a fresh McpServer per request, `toNodeHandler(handler)` for node:http, plus `localhostHostValidation()` / `localhostOriginValidation()` (DNS-rebinding guard, 403s). Bind `127.0.0.1`.
- Sessions: only on the 2025-era transport `NodeStreamableHTTPServerTransport` (v1's `StreamableHTTPServerTransport` renamed) with `sessionIdGenerator`; `undefined` = stateless. Protocol 2026-07-28 has no `Mcp-Session-Id`.
- `StdioServerTransport` import: `@modelcontextprotocol/server/stdio`; client: `@modelcontextprotocol/client/stdio`.
- `instructions`: docs fetched did not show it. In v1 it is `new McpServer(info, { instructions })` [K]; assume the same in v2 and check types (`ServerOptions`).
- v2 migration codemod: `npx @modelcontextprotocol/codemod@beta v1-to-v2 .`. Breaking: package split (sdk -> server/client/core/node/express/...), Zod v3 dropped, `McpError`->`ProtocolError`, `StreamableHTTPError`->`SdkHttpError`, `registerResource` needs metadata arg, `extra.*` -> `ctx.mcpReq`/`ctx.http`.

Minimal example (assembled from the verified snippets; the `instructions` option and image tool are [K]/adapted, typecheck before relying on):

```ts
// main/mcp.ts
import { createServer } from 'node:http';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';

function buildServer() {
  const server = new McpServer(
    { name: 'abani', version: '0.1.0' },
    { instructions: 'Drive the abani canvas. Call snapshot to see the result after drawing.' } // [K]
  );

  server.registerTool(
    'snapshot',
    {
      title: 'Canvas snapshot',
      description: 'Return the current canvas as an image',
      inputSchema: z.object({ maxEdge: z.number().int().min(64).max(1568).default(1024) }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false }
    },
    async ({ maxEdge }) => {
      const base64Png = await renderCanvasPng(maxEdge); // your code, returns base64 WITHOUT data: prefix
      return {
        content: [
          { type: 'text', text: `Canvas ${maxEdge}px` },
          { type: 'image', data: base64Png, mimeType: 'image/png' }
        ]
      };
    }
  );
  return server;
}

const handler = createMcpHandler(buildServer); // default legacy: serves 2025-era clients too
const nodeHandler = toNodeHandler(handler);
const validateHost = localhostHostValidation();
const validateOrigin = localhostOriginValidation();

export function startMcp(port = 7337) {
  const http = createServer((req, res) => {
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (req.url?.startsWith('/mcp')) { void nodeHandler(req, res); return; }
    res.writeHead(404).end();
  });
  http.listen(port, '127.0.0.1');
  return { http, close: () => { handler.close(); http.close(); } };
}
```

Caveat: stateless per-request factory means tools that touch the live canvas must call into shared module state / IPC to the renderer, not hold state on the McpServer.

## 1b. v1 fallback (`@modelcontextprotocol/sdk@1.x`, pin exact) [K, adapted from https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/v1.x/src/examples/server/simpleStatelessStreamableHttp.ts which was [V]]

```ts
import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as z from 'zod/v4'; // v1 accepts zod v3 or v4

function getServer() {
  const s = new McpServer({ name: 'abani', version: '0.1.0' }, { instructions: '...' });
  s.registerTool('snapshot',
    { description: 'Canvas image', inputSchema: { maxEdge: z.number().default(1024) }, // v1: raw shape
      annotations: { readOnlyHint: true } },
    async ({ maxEdge }) => ({ content: [{ type: 'image', data: await png(maxEdge), mimeType: 'image/png' }] }));
  return s;
}

createServer(async (req, res) => {
  if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  const server = getServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); // stateless
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}).listen(7337, '127.0.0.1');
```
Session mode (v1/v2-legacy): `sessionIdGenerator: () => randomUUID()`, keep a Map keyed by `mcp-session-id`, create transport on `initialize`, route later POST/GET/DELETE by header, 404 unknown id, 400 missing id (pattern in the v2 sessions page). Stateless is simpler and fine for this app since all state lives in the app, not in the MCP session. Express in v1: `createMcpExpressApp()` from `@modelcontextprotocol/sdk/server/express.js` (host validation built in) [V from example imports].

## 2. stdio <-> Streamable HTTP bridge

Option A (zero code): `npx -y mcp-remote@0.17.1 http://127.0.0.1:7337/mcp --allow-http` [V that package exists, bin `mcp-remote`; `--allow-http` flag from memory [K], needed because it requires https by default except localhost - check `--help`]. Supports OAuth, which you do not need.

Option B (tiny own script, ~25 lines, no extra proxy deps). Raw JSON-RPC passthrough is the simplest and avoids re-implementing capabilities: read newline-delimited JSON from stdin, POST each to the app, relay response (JSON or SSE) lines to stdout. Works for stateless servers.

```js
// bridge.mjs  (node >=20, no deps)
import readline from 'node:readline';
const URL_ = process.env.ABANI_MCP_URL ?? 'http://127.0.0.1:7337/mcp';
const rl = readline.createInterface({ input: process.stdin });
let sid;
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
rl.on('line', async (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  try {
    const r = await fetch(URL_, { method: 'POST', body: line, headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      ...(sid ? { 'mcp-session-id': sid } : {}) } });
    sid ??= r.headers.get('mcp-session-id') ?? undefined;
    if (r.status === 202 || r.status === 204) return;       // notification accepted
    const text = await r.text();
    if ((r.headers.get('content-type') ?? '').includes('text/event-stream')) {
      for (const ev of text.split('\n\n')) {
        const d = ev.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
        if (d) process.stdout.write(d + '\n');
      }
    } else if (text) process.stdout.write(text.trim() + '\n');
  } catch (e) {
    if (msg.id !== undefined) out({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `abani app not reachable at ${URL_}: ${e.message}` } });
  }
});
```
[K, untested.] Option C: SDK Client + Server proxying (`StreamableHTTPClientTransport(new URL(url))` on the client side, `StdioServerTransport` on the other, forward requests via `setRequestHandler`); heavier and v1/v2 API differences make it brittle. Recommendation: ship Option B, document Option A as alternative. Never write anything but JSON-RPC to stdout (use stderr for logs).

## 3. Client configuration

Source: https://code.claude.com/docs/en/mcp [V]
- Claude Code HTTP: `claude mcp add --transport http abani http://127.0.0.1:7337/mcp` (scopes `-s local|project|user`, default local; headers `--header "Name: value"`).
- Claude Code stdio: `claude mcp add --transport stdio abani -- node /abs/path/bridge.mjs`
- `.mcp.json` (project root):
```json
{
  "mcpServers": {
    "abani-http": { "type": "http", "url": "http://127.0.0.1:7337/mcp" },
    "abani-stdio": { "command": "node", "args": ["/abs/path/bridge.mjs"], "env": { "ABANI_MCP_URL": "http://127.0.0.1:7337/mcp" } }
  }
}
```
A `url` entry without `type` is a config error. Supports `${VAR}` / `${VAR:-default}`. Env: `MCP_TIMEOUT` (startup ms), `MCP_TOOL_TIMEOUT`, per-server `timeout`.
- Claude Desktop: file `~/Library/Application Support/Claude/claude_desktop_config.json` (mac), `%APPDATA%\Claude\claude_desktop_config.json` (win) [V, https://modelcontextprotocol.io/docs/develop/connect-local-servers]. Entries are command/args/env (stdio), so use the bridge:
```json
{ "mcpServers": { "abani": { "command": "node", "args": ["/abs/path/bridge.mjs"] } } }
```
Remote HTTP servers in Claude Desktop go through Connectors UI and normally need a public https URL [K, not verified], so the stdio bridge is the right route. Restart Desktop after edits. Logs: `~/Library/Logs/Claude/mcp*.log`. GUI apps may lack your shell PATH: use absolute path to `node`.
- Cursor: `.cursor/mcp.json` or `~/.cursor/mcp.json` [V, https://cursor.com/docs/context/mcp]:
```json
{ "mcpServers": {
  "abani": { "url": "http://127.0.0.1:7337/mcp" },
  "abani-stdio": { "type": "stdio", "command": "node", "args": ["/abs/path/bridge.mjs"] } } }
```
Cursor interpolation uses `${env:NAME}`, `${workspaceFolder}`.

## 4. Limits for image results

Sources: https://code.claude.com/docs/en/mcp (output limits section) [V]; https://platform.claude.com/docs/en/build-with-claude/vision [V]
- Claude Code: warning above 10,000 tokens; default max 25,000 tokens (`MAX_MCP_OUTPUT_TOKENS`); image-returning tools are STILL subject to this token limit and are not exempt via `anthropic/maxResultSizeChars` (text only). Text over 50,000 chars is spilled to a file. HTTP responses >16 MiB fail. Claude Code shows PNG/JPEG/GIF/WebP inline (may be scaled/compressed) and saves original bytes to a file under `~/.claude/projects/.../tool-results` (v2.1.283+).
- Vision: tokens = ceil(w/28) * ceil(h/28). Standard models: max long edge 1568 px, max 1568 tokens. Claude 4.7+ (high-res tier): 2576 px, 4784 tokens. Examples: 1000x1000 = 1296 tok; 1456x819 ~1560 tok; 2576x1449 = 4784 tok. Per-image max 10 MB base64 on API/claude.ai (5 MB Bedrock). Over 20 images in a request: keep each dim <= 3000 px. Images accumulate in conversation history and are resent every turn.
- Sizing recommendation: default snapshot long edge 1024 px (~1.3k tokens), allow up to 1568 (safe for all models, ~1.5k tokens), never exceed 1568 by default. Prefer JPEG q~85 for photographic/painterly content (a 1024px PNG of a painting can be 1-2 MB, JPEG 100-250 KB); PNG only for flat art/alpha. Keep payload under ~1 MB base64. Offer `maxEdge`, `format` params and a `region` crop param so the AI can zoom instead of asking for big images. Resize in the app before returning (the API rejects oversized tool_result images in computer-use flows rather than downscaling).

## 5. Electron

Sources: https://registry.npmjs.org/electron/latest (45.5.0, node >=22.12 for the npm package) [V]; https://www.electronjs.org/docs/latest/tutorial/security [V]; https://www.electronjs.org/docs/latest/api/browser-window [V]; https://www.electronjs.org/docs/latest/api/command-line-switches [V partially].

Secure setup: `contextIsolation: true` (default since 12), `nodeIntegration: false`, `sandbox: true` (default since 20), keep `webSecurity` on, deny new windows via `setWindowOpenHandler`, restrict `will-navigate` using `new URL()` origin compare, set a CSP, validate IPC sender, never expose raw `ipcRenderer`, set `session.setPermissionRequestHandler` (Electron auto-approves by default).

```ts
import { app, BrowserWindow } from 'electron';
app.commandLine.appendSwitch('force_high_performance_gpu');        // [V] switch exists (dual-GPU Macs)
app.commandLine.appendSwitch('ignore-gpu-blocklist');              // [K]
app.commandLine.appendSwitch('disable-renderer-backgrounding');    // [V] optional, global
// app.commandLine.appendSwitch('use-angle', 'metal');             // [K] Metal is already the default ANGLE backend on macOS in modern Chromium; only set to force/compare
const PORT = 7337; // same server as MCP; serve renderer assets at /
app.whenReady().then(async () => {
  startMcp(PORT); // also serves static renderer on 127.0.0.1
  const win = new BrowserWindow({ width: 1400, height: 900, webPreferences: {
    contextIsolation: true, nodeIntegration: false, sandbox: true,
    preload: path.join(__dirname, 'preload.js'),
    backgroundThrottling: false } });                                // [V]: default true
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== `http://127.0.0.1:${PORT}`) e.preventDefault(); });
  await win.loadURL(`http://127.0.0.1:${PORT}/`);
});
```
Notes: if any webContents has backgroundThrottling false, the whole window keeps drawing [V]. A minimized/hidden window may still be throttled by the OS; use `paintWhenInitiallyHidden` (default true) and avoid `show:false` for the canvas window if rendering must continue.

WebGL2 [K unless stated; no Electron-specific docs found]:
- `getContext('webgl2', { powerPreference: 'high-performance', antialias: false, preserveDrawingBuffer: false, desynchronized: false })`. For snapshots call `toBlob`/`readPixels` in the same task as the draw, or render to an FBO and `readPixels`; with preserveDrawingBuffer false the canvas is cleared after compositing.
- Chromium on macOS uses ANGLE -> Metal; WebGL2 is available. Float render targets need `gl.getExtension('EXT_color_buffer_float')` (check non-null; fall back to `EXT_color_buffer_half_float` / RGBA16F); linear filtering of float textures needs `OES_texture_float_linear`. Always feature-detect at startup and expose the result in a debug/status tool. Verify in this app on the target machines: not verified here.
- Avoid GPU->CPU readbacks per frame; use `readPixels` only for snapshot; consider `OffscreenCanvas` in a worker later.

Canvas recording [partially V]:
- `canvas.captureStream(fps)` + `MediaRecorder` is standard Chromium. Probe with `MediaRecorder.isTypeSupported()` in order: `video/mp4;codecs=avc1` (Chromium added MP4 muxing; H.264 needs an encoder available; Electron's Chromium build includes ffmpeg with proprietary codecs? NOT verified), `video/webm;codecs=vp9`, `video/webm;codecs=h264`, `video/webm;codecs=vp8`, `video/webm`. VP9/VP8 webm is the safe baseline. (Sources: MDN isTypeSupported https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static ; Chromium MP4 intent https://groups.google.com/a/chromium.org/g/blink-dev/c/p1OMVj1FrMI .) Run the probe in the actual Electron build and log results.
- Set `videoBitsPerSecond` (e.g. 8e6); WebM output from MediaRecorder lacks seek cues/duration; remux with ffmpeg if needed.
- Saving: collect chunks (`ondataavailable`), build a Blob, then either (a) IPC: `ipcRenderer.invoke('save-video', await blob.arrayBuffer())` exposed via preload `contextBridge`, main writes with `fs.writeFile` (validate sender, use `dialog.showSaveDialog` or a fixed output dir), or (b) `fetch('http://127.0.0.1:PORT/upload', {method:'POST', body: blob})` to the local server which streams to disk (good for large files, and lets the MCP tool return the file path). Guard POST endpoint with a random per-launch token and Host/Origin checks.

## Not verified
- Exact current v1 `@modelcontextprotocol/sdk` latest (npm tag said 1.32.2) and whether Claude Code/Cursor/Claude Desktop negotiate fine with a v2 `createMcpHandler` legacy-stateless server.
- `instructions` option in v2 and exact `@modelcontextprotocol/node` version.
- `mcp-remote --allow-http` flag, Claude Desktop native remote-HTTP config, H.264/MP4 MediaRecorder support in Electron 45, EXT_color_buffer_float on target GPUs, ANGLE switch behavior.
