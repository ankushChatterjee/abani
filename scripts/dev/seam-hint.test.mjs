// Unit test for the paint reply's seam hint.  node scripts/dev/seam-hint.test.mjs
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const { outputFiles } = await build({ entryPoints: ['src/server/seams.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { seamHint } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const ring = (cx, cy, r, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
let fails = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { fails++; console.log('FAIL', name, '-', e.message); } };
t('rings split at angle 0 (the shield seam) warn', () => {
  const s = []; for (let r = 40; r < 300; r += 12) { s.push(ring(680, 560, r, 0, 2.5)); s.push(ring(680, 560, r, 2.5, 2 * Math.PI)); }
  assert.match(seamHint(s, 22) ?? '', /meet end to end/);
});
t('two halves of each row meeting mid-canvas warn', () => {
  const s = []; for (let y = 50; y < 250; y += 9) s.push([[450, y], [760, y]], [[140, y], [450, y]]);
  assert.ok(seamHint(s, 22));
});
t('long rows split by a maximum length (my floor) warn', () => {
  const s = []; for (let y = 830; y < 1150; y += 40) for (let x = 0; x < 1536; x += 340) s.push([[x, y], [x + 340, y]]);
  assert.ok(seamHint(s, 100));
});
t('a normal fill, strokes starting at a common edge, is quiet', () => {
  const s = []; for (let y = 10; y < 600; y += 14) s.push([[-10, y], [450, y + 2], [910, y]]);
  assert.equal(seamHint(s, 32), null);
});
t('overlapping (staggered) ends are quiet', () => {
  const s = []; for (let y = 50; y < 250; y += 9) { const j = (y * 37) % 60; s.push([[420 + j, y], [760, y]], [[140, y], [480 + j, y]]); }
  assert.equal(seamHint(s, 22), null);
});
t('strokes fanning out from one point (grass, rays) are quiet', () => {
  const s = []; for (let a = -1.2; a <= 1.2; a += 0.2) s.push([[400, 500], [400 + 200 * Math.sin(a), 500 - 200 * Math.cos(a)]]);
  assert.equal(seamHint(s, 10), null);
});
t('a single closed ellipse run past its start is quiet', () => {
  assert.equal(seamHint([ring(500, 400, 200, 0, 2.3 * Math.PI, 14)], 12), null);
});
t('two butt joints are below the threshold', () => {
  assert.equal(seamHint([[[0, 0], [100, 0]], [[100, 0], [200, 0]], [[0, 50], [100, 50]], [[100, 50], [200, 50]]], 20), null);
});
process.exit(fails ? 1 : 0);
