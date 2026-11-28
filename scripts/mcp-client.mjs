#!/usr/bin/env node
// Tiny dependency-free MCP-over-HTTP client for the running abani app.
//   node scripts/mcp-client.mjs list
//   node scripts/mcp-client.mjs call paint '{"brush":"round","color":"#336699","strokes":[[[10,10],[200,100]]]}'
//   node scripts/mcp-client.mjs call view_canvas '{}' --out /tmp/x.jpg
//   echo '{...}' | node scripts/mcp-client.mjs call paint -      (args from stdin; or @file.json)
// As a module: import { callTool, listTools } from './mcp-client.mjs'
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const MCP_URL = process.env.ABANI_MCP_URL || `http://127.0.0.1:${process.env.ABANI_PORT || 7337}/mcp`;
let nextId = 1;

async function rpc(method, params, { notify = false, url = MCP_URL } = {}) {
  const body = { jsonrpc: '2.0', method, params };
  if (!notify) body.id = nextId++;
  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error(`Cannot reach the abani app at ${url} (${e.cause?.code ?? e.message}). Is it running?`);
  }
  if (notify) return undefined;
  const text = await r.text();
  let msg;
  if ((r.headers.get('content-type') || '').includes('text/event-stream')) {
    for (const ev of text.split(/\r?\n\r?\n/)) {
      const d = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (!d) continue;
      const m = JSON.parse(d);
      if (m.id === body.id) msg = m;
    }
  } else {
    try {
      msg = JSON.parse(text);
    } catch {
      throw new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`);
    }
  }
  if (!msg) throw new Error(`No response (HTTP ${r.status})`);
  if (msg.error) throw new Error(`MCP error ${msg.error.code}: ${msg.error.message}`);
  return msg.result;
}

let initialized = false;
export async function initialize() {
  if (initialized) return;
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'abani-mcp-client', version: '0.1.0' },
  });
  await rpc('notifications/initialized', undefined, { notify: true });
  initialized = true;
}

export async function listTools() {
  await initialize();
  return (await rpc('tools/list', {})).tools;
}

/** Returns the raw MCP result: { content: [...], isError? }. Images have { type:'image', data(base64), mimeType }. */
export async function callTool(name, args = {}) {
  await initialize();
  return rpc('tools/call', { name, arguments: args });
}

/** Text parts joined, plus the first image (if any). */
export function summarize(result) {
  const text = (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const image = (result.content || []).find((c) => c.type === 'image');
  return { text, image, isError: !!result.isError };
}

async function main() {
  const argv = process.argv.slice(2);
  let out;
  const oi = argv.indexOf('--out');
  if (oi >= 0) out = argv.splice(oi, 2)[1];
  const [cmd, name, rawArgs] = argv;
  if (cmd === 'list') {
    for (const t of await listTools()) console.log(`${t.name}\n  ${t.description}\n`);
    return;
  }
  if (cmd === 'call' && name) {
    let src = rawArgs ?? '{}';
    if (src === '-') src = await new Response(process.stdin).text();
    else if (src.startsWith('@')) src = await readFile(src.slice(1), 'utf8');
    let args;
    try {
      args = JSON.parse(src || '{}');
    } catch (e) {
      throw new Error(`Arguments are not valid JSON: ${e.message}`);
    }
    const res = await callTool(name, args);
    const { text, image, isError } = summarize(res);
    if (text) console.log(text);
    if (image) {
      if (out) {
        writeFileSync(out, Buffer.from(image.data, 'base64'));
        console.log(`image (${image.mimeType}) written to ${out}`);
      } else console.log(`[image ${image.mimeType}, ${image.data.length} base64 chars; use --out <file> to save it]`);
    }
    if (isError) process.exitCode = 1;
    return;
  }
  console.log('Usage:\n  mcp-client.mjs list\n  mcp-client.mjs call <tool> [json|-|@file] [--out file]\nEnv: ABANI_MCP_URL, ABANI_PORT');
  process.exitCode = 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
