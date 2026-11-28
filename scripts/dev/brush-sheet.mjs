// Paints a reference sheet: every brush, plus pigment-mixing tests. Requires the app to be running.
//   node scripts/dev/brush-sheet.mjs
import { callTool } from '../mcp-client.mjs';
const summarize = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');

const call = async (name, args) => {
  const r = await callTool(name, args);
  if (r.isError) throw new Error(`${name}: ${summarize(r)}`);
  return r;
};

const brushes = [
  ['round', '#1f4fa3'], ['flat', '#c2372e'], ['filbert', '#2f7d4f'], ['fan', '#6b4a2b'],
  ['palette_knife', '#e3a72f'], ['dry_brush', '#3a3f55'], ['wash', '#2a6fb0'], ['watercolor_round', '#a8324a'],
  ['ink', '#15130f'], ['charcoal', '#2b2926'], ['airbrush', '#d0562b'], ['blender', '#000000'],
];

await call('new_canvas', { width: 1536, height: 1152, surface: 'linen', title: 'Brush sheet' });

// One wavy stroke per brush, pressure rising then falling, in two columns.
for (let i = 0; i < brushes.length; i++) {
  const [brush, color] = brushes[i];
  const col = i % 2, row = Math.floor(i / 2);
  const x0 = 70 + col * 500, y = 90 + row * 120;
  const pts = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    pts.push([x0 + t * 420, y + Math.sin(t * Math.PI * 2) * 22, 0.25 + 0.75 * Math.sin(t * Math.PI)]);
  }
  if (brush === 'blender') {
    // give the blender something wet to pull through
    await call('paint', { brush: 'flat', color: '#c2372e', size: 50, strokes: [[[x0, y - 20], [x0 + 200, y - 20]]] });
    await call('paint', { brush: 'flat', color: '#f2d13a', size: 50, strokes: [[[x0 + 200, y + 20], [x0 + 420, y + 20]]] });
    await call('paint', { brush, color, size: 60, strokes: [[[x0 + 40, y - 30], [x0 + 210, y], [x0 + 380, y + 30]], [[x0 + 380, y - 20], [x0 + 200, y + 5], [x0 + 60, y + 25]]] });
  } else {
    await call('paint', { brush, color, strokes: [pts], note: brush });
  }
}

// Mixing: wet blue crossed by wet yellow → green where they meet.
const mx = 1080, my = 90;
await call('paint', { brush: 'flat', color: '#1f4fa3', size: 70, load: 1, strokes: [[[mx, my + 40], [mx + 380, my + 40]], [[mx, my + 110], [mx + 380, my + 110]]], note: 'wet blue' });
await call('paint', { brush: 'flat', color: '#f2d13a', size: 70, load: 1, strokes: [[[mx + 80, my - 20], [mx + 80, my + 200]], [[mx + 160, my - 20], [mx + 160, my + 200]]], note: 'yellow through wet blue' });
await call('paint', { brush: 'blender', color: '#000000', size: 70, strokes: [[[mx + 230, my + 20], [mx + 330, my + 130], [mx + 240, my + 150], [mx + 340, my + 40]]] });

// White tint ladder: red → white, blended on canvas.
const ty = 380;
for (let i = 0; i < 6; i++) {
  const r = await call('mix_colors', { colors: [{ color: '#c2372e', parts: 6 - i }, { color: '#ffffff', parts: i * 1.5 + 0.001 }] });
  const hex = summarize(r).match(/#[0-9a-f]{6}/i)[0];
  await call('paint', { brush: 'filbert', color: hex, size: 60, strokes: [[[mx + i * 64, ty], [mx + i * 64 + 10, ty + 90]]] });
}

// Glaze over dry: opaque yellow, dried, then thin blue over it.
const gy = 560;
await call('paint', { brush: 'flat', color: '#f2d13a', size: 90, strokes: [[[mx, gy], [mx + 380, gy]]] });
await call('dry_canvas', {});
await call('paint', { brush: 'flat', color: '#1f4fa3', size: 60, opacity: 0.25, strokes: [[[mx + 60, gy - 70], [mx + 60, gy + 70]]] });
await call('paint', { brush: 'wash', color: '#1f4fa3', size: 80, strokes: [[[mx + 200, gy - 70], [mx + 200, gy + 70]]] });
await call('paint', { brush: 'flat', color: '#1f4fa3', size: 60, strokes: [[[mx + 320, gy - 70], [mx + 320, gy + 70]]] });

// Impasto: knife slabs of several colours.
const ky = 800;
const knife = ['#f4efe4', '#e3a72f', '#c2372e', '#2f7d4f', '#1f4fa3'];
for (let i = 0; i < knife.length; i++) {
  await call('paint', { brush: 'palette_knife', color: knife[i], size: 90, load: 1, strokes: [[[90 + i * 150, ky + 40, 0.9], [200 + i * 150, ky + 10, 0.8], [260 + i * 150, ky + 60, 0.6]]] });
}
// Watercolour washes overlapping.
await call('paint', { brush: 'wash', color: '#d9772b', size: 150, strokes: [[[950, ky + 20], [1200, ky + 60], [1400, ky + 20]]] });
await call('paint', { brush: 'wash', color: '#3b6fb5', size: 150, strokes: [[[980, ky + 150], [1200, ky + 110], [1420, ky + 160]]] });

const out = process.argv[2];
if (out) console.log(summarize(await call('view_canvas', { max_edge: 1536 })));
console.log('done');
