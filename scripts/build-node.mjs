import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = (p) => path.join(root, p);
const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, logLevel: 'info', legalComments: 'none' };

await Promise.all([
  build({
    ...common,
    entryPoints: [r('src/server/main.ts')],
    outfile: r('dist/server.mjs'),
    format: 'esm',
    external: ['bufferutil', 'utf-8-validate'],
    // CJS deps (ws) bundled into ESM need require()
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  }),
  build({
    ...common,
    entryPoints: [r('src/electron/main.ts')],
    outfile: r('dist/electron-main.cjs'),
    format: 'cjs',
    external: ['electron', 'bufferutil', 'utf-8-validate'],
    // the ESM-only MCP packages are bundled, so import.meta is unused in this entry
    logOverride: { 'empty-import-meta': 'silent' },
  }),
  build({
    ...common,
    entryPoints: [r('scripts/bridge.mjs')],
    outfile: r('dist/bridge.mjs'),
    format: 'esm',
    sourcemap: false,
  }),
]);
