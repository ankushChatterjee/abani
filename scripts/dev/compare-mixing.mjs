#!/usr/bin/env node
// Renders the fixed scenes in src/renderer/engine/compare.ts on the real GPU and saves PNGs.
//   node scripts/dev/compare-mixing.mjs OUT_DIR [--scene name,name] [--src RENDERER_DIR] [--check] [--bench]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const out = path.resolve(args[0] ?? 'compare-out');
mkdirSync(out, { recursive: true });
const root = path.resolve(opt('src') ?? 'src/renderer');
const server = await createServer({ configFile: false, root, base: './', logLevel: 'error', server: { port: 5199, strictPort: false, host: '127.0.0.1', hmr: false } });
await server.listen();
const url = `${server.resolvedUrls.local[0]}engine-compare.html`;
const runner = path.join(tmpdir(), `abani-compare-${process.pid}.cjs`);
writeFileSync(runner, `
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { backgroundThrottling: false } });
  w.webContents.on('console-message', (e) => console.log('[page]', e.message));
  try {
    await w.loadURL(${JSON.stringify(url)});
    const js = (s) => w.webContents.executeJavaScript(s);
    for (let i = 0; i < 100 && !(await js('!!window.compare')); i++) await new Promise((r) => setTimeout(r, 100));
    const names = ${JSON.stringify(opt('scene')?.split(',') ?? null)} ?? await js('compare.names');
    for (const n of names) {
      fs.writeFileSync(path.join(${JSON.stringify(out)}, n + '.png'), Buffer.from(await js('compare.shoot(' + JSON.stringify(n) + ')'), 'base64'));
      console.log('saved', n);
    }
    if (${args.includes('--check')}) console.log([...(await js('compare.checks()')), ...(await js('compare.repairs()'))].join('\\n'));
    if (${args.includes('--bench')}) console.log('bench', JSON.stringify(await js('compare.bench()')));
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
});`);
const electron = createRequire(import.meta.url)('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise((r) => spawn(electron, [runner], { stdio: 'inherit', env }).on('exit', r));
rmSync(runner, { force: true });
await server.close();
process.exit(code ?? 1);
