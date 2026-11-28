#!/usr/bin/env node
// stdio <-> Streamable HTTP MCP bridge for clients that only speak stdio (e.g. Claude Desktop).
// Reads JSON-RPC messages (one per line) on stdin, POSTs them to the running app, writes responses to stdout.
// stdout carries ONLY JSON-RPC; all logs go to stderr. No dependencies (Node >= 18).
import readline from 'node:readline';

const URL_ = process.env.ABANI_MCP_URL || `http://127.0.0.1:${process.env.ABANI_PORT || 7337}/mcp`;
const log = (...a) => console.error('[abani-bridge]', ...a);
const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');

let sessionId;
let protocolVersion;
let inflight = 0;
let closing = false;

function emitSseData(text) {
  for (const ev of text.split(/\r?\n\r?\n/)) {
    const data = ev
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data.trim()) process.stdout.write(data.trim() + '\n');
  }
}

async function handle(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    log('ignoring non-JSON line');
    return;
  }
  const first = Array.isArray(msg) ? msg.find((m) => m && m.id !== undefined) : msg;
  const id = first?.id;
  try {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    if (protocolVersion) headers['mcp-protocol-version'] = protocolVersion;
    const r = await fetch(URL_, { method: 'POST', headers, body: line });
    sessionId ??= r.headers.get('mcp-session-id') || undefined;
    if (r.status === 202 || r.status === 204) return;
    const text = await r.text();
    const ct = r.headers.get('content-type') || '';
    if (!r.ok && !text.trim().startsWith('{')) {
      throw new Error(`HTTP ${r.status} ${r.statusText} from ${URL_}`);
    }
    if (ct.includes('text/event-stream')) emitSseData(text);
    else if (text.trim()) {
      process.stdout.write(text.trim() + '\n');
    }
    if (msg.method === 'initialize') {
      try {
        const m = ct.includes('text/event-stream') ? null : JSON.parse(text);
        protocolVersion = m?.result?.protocolVersion;
      } catch {
        /* ignore */
      }
    }
  } catch (e) {
    const cause = e?.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(String(e?.message));
    const message = cause
      ? `The abani app is not running (nothing is listening at ${URL_}). Start the abani app, then retry.`
      : `abani bridge error: ${e?.message ?? e}`;
    log(message);
    if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32000, message } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  inflight++;
  handle(line).finally(() => {
    inflight--;
    if (closing && inflight === 0) process.exit(0);
  });
});
rl.on('close', () => {
  closing = true;
  if (inflight === 0) process.exit(0);
});
log(`bridging stdio to ${URL_}`);
