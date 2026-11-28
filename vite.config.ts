import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Renderer root is src/renderer. index.html = observer app, engine-test.html = engine team's harness.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'src/renderer/index.html'),
      },
    },
  },
  server: { host: '127.0.0.1', strictPort: true },
});
