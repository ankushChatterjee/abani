// A scripted oil painting — "Dusk over the lake" — painted through the MCP tools, the same way an AI agent would.
//   node examples/dusk-lake.mjs        (the app must be running)
import { callTool } from '../scripts/mcp-client.mjs';

const call = async (name, args = {}) => {
  const r = await callTool(name, args);
  const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
  if (r.isError) throw new Error(`${name}: ${text}`);
  return text;
};

// deterministic jitter
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const jit = (a) => (rnd() - 0.5) * 2 * a;
const lerp = (a, b, t) => a + (b - a) * t;

const W = 1536, H = 1152, HORIZON = 640, SUN = [1010, 512];

/** Long, slightly wavy horizontal stroke. */
const hstroke = (y, x0 = -40, x1 = W + 40, wob = 8, p = 0.75) => {
  const pts = [], n = 6;
  for (let i = 0; i <= n; i++) pts.push([lerp(x0, x1, i / n) + jit(20), y + jit(wob), p + jit(0.12)]);
  return rnd() < 0.5 ? pts : pts.reverse();
};
const band = (y0, y1, step, opts = {}) => {
  const s = [];
  for (let y = y0; y <= y1; y += step) s.push(hstroke(y, opts.x0, opts.x1, opts.wob ?? 8, opts.p));
  return s;
};

await call('new_canvas', { width: W, height: H, surface: 'linen', ground: '#e9dcc3', title: 'Dusk over the lake' });

// ── Sky: wet-into-wet bands, dark at the zenith to gold at the horizon ──
const sky = [
  ['#27335f', 0, 110], ['#3d3f78', 110, 210], ['#6c4f86', 210, 310], ['#a8607f', 310, 400],
  ['#d97a62', 400, 480], ['#f09a55', 480, 550], ['#f7c46a', 550, 640],
];
for (const [color, y0, y1] of sky) {
  await call('paint', { brush: 'flat', color, size: 120, load: 1, strokes: band(y0 + 30, y1 + 20, 46), note: 'Blocking in the sky, wet into wet' });
}
// soften the joins
await call('paint', { brush: 'blender', color: '#000000', size: 130, strokes: [110, 210, 310, 400, 480, 550].map((y) => hstroke(y + 10, -40, W + 40, 14, 0.6)), note: 'Softening the transitions' });

// ── Water: the sky mirrored, deeper and greyer ──
const water = [
  ['#f2b866', 640, 700], ['#e08c5a', 700, 770], ['#b2637a', 770, 850], ['#6d4c7c', 850, 940],
  ['#3a3a6c', 940, 1040], ['#222b52', 1040, 1152],
];
for (const [color, y0, y1] of water) {
  await call('paint', { brush: 'flat', color, size: 110, load: 1, strokes: band(y0 + 26, y1 + 16, 42, { wob: 5 }), note: 'Laying in the water' });
}
await call('paint', { brush: 'blender', color: '#000000', size: 120, strokes: [700, 770, 850, 940, 1040].map((y) => hstroke(y + 8, -40, W + 40, 8, 0.6)) });

// ── Sun glow, painted into the wet sky ──
await call('paint', { brush: 'airbrush', color: '#ffd98a', size: 300, opacity: 0.5, strokes: [[SUN], [[SUN[0] - 30, SUN[1] + 10], [SUN[0] + 30, SUN[1] + 10]]], note: 'Sun glow' });
await call('paint', { brush: 'round', color: '#fff3cf', size: 58, load: 1, strokes: [[SUN], [[SUN[0] - 6, SUN[1] - 4], [SUN[0] + 6, SUN[1] + 4]]], note: 'The sun' });

// ── Clouds: violet bodies, lit orange underneath ──
const cloud = (cx, cy, w, h) => {
  const s = [];
  for (let i = 0; i < 5; i++) {
    const y = cy + jit(h), x0 = cx - w / 2 + jit(w * 0.2), x1 = cx + w / 2 + jit(w * 0.2);
    s.push([[x0, y + jit(6), 0.4], [lerp(x0, x1, 0.35), y - 8 + jit(6), 0.8], [lerp(x0, x1, 0.7), y + jit(6), 0.7], [x1, y + 4, 0.3]]);
  }
  return s;
};
const clouds = [[330, 250, 520, 16], [820, 180, 420, 12], [1250, 300, 440, 14], [560, 400, 380, 10], [1180, 445, 300, 8]];
await call('paint', { brush: 'filbert', color: '#5a4672', size: 46, strokes: clouds.flatMap((c) => cloud(...c)), note: 'Cloud bodies' });
await call('paint', {
  brush: 'filbert', color: '#f6a35e', size: 22, load: 0.6,
  strokes: clouds.flatMap(([cx, cy, w, h]) => cloud(cx + 20, cy + h + 16, w * 0.8, 3).slice(0, 3)), note: 'Underlighting the clouds',
});

await call('dry_canvas');

// ── Far mountains, then nearer hills ──
const ridge = (yBase, amp, x0, x1, step, phase) => {
  const pts = [];
  for (let x = x0; x <= x1; x += step) {
    pts.push([x, yBase - amp * (0.55 + 0.45 * Math.sin(x * 0.006 + phase)) * (0.6 + 0.4 * Math.sin(x * 0.017 + phase * 2)) + jit(5)]);
  }
  return pts;
};
const fillUnder = (ridgePts, yBottom, size) => {
  const s = [];
  for (let k = 0; k < 6; k++) {
    const t = k / 5;
    s.push(ridgePts.map(([x, y]) => [x, lerp(y + size * 0.4, yBottom - size * 0.3, t) + jit(3), 0.8]));
  }
  return s;
};
const far = ridge(HORIZON - 14, 72, -30, W + 30, 70, 0.8);
await call('paint', { brush: 'filbert', color: '#7a5a80', size: 44, strokes: fillUnder(far, HORIZON + 4, 44), note: 'Distant mountains, hazy violet' });
const near = ridge(HORIZON - 4, 80, -30, 620, 60, 2.6);
await call('paint', { brush: 'filbert', color: '#3c3558', size: 40, strokes: fillUnder(near, HORIZON + 6, 40), note: 'Nearer hills' });
const near2 = ridge(HORIZON - 2, 60, 1180, W + 30, 60, 4.4);
await call('paint', { brush: 'filbert', color: '#443a5c', size: 40, strokes: fillUnder(near2, HORIZON + 6, 40) });
// their reflections, dragged down softly
await call('paint', {
  brush: 'flat', color: '#4a3d63', size: 60, opacity: 0.55, load: 0.5,
  strokes: [...band(HORIZON + 22, HORIZON + 60, 20, { x0: -30, x1: 600, wob: 3 }), ...band(HORIZON + 22, HORIZON + 50, 20, { x0: 1200, x1: W + 30, wob: 3 })],
  note: 'Reflections of the hills',
});

// ── The sun's path on the water: knife dabs, thick ──
const glitter = (color, n, spread, size, yMax) => {
  const s = [];
  for (let i = 0; i < n; i++) {
    const t = Math.pow(rnd(), 0.8);
    const y = lerp(HORIZON + 14, yMax, t);
    const half = lerp(14, spread, t) * (0.4 + rnd() * 0.6);
    const x = SUN[0] + jit(lerp(10, spread * 0.7, t));
    s.push([[x - half, y, 0.5], [x, y + jit(2), 0.9], [x + half, y, 0.5]]);
  }
  return s;
};
await call('paint', { brush: 'palette_knife', color: '#f3a352', size: 20, load: 0.8, strokes: glitter('', 20, 90, 20, 1040), note: "The sun's path on the water" });
await call('paint', { brush: 'palette_knife', color: '#ffd98a', size: 14, load: 1, strokes: glitter('', 18, 60, 14, 960) });
await call('paint', { brush: 'palette_knife', color: '#fff6dc', size: 9, load: 1, strokes: glitter('', 12, 30, 9, 820), note: 'Brightest glints' });

// a few cool ripples
await call('paint', {
  brush: 'round', color: '#8b86b8', size: 9, opacity: 0.8,
  strokes: Array.from({ length: 36 }, () => { const y = lerp(720, 1120, rnd()); const x = rnd() * W; const l = lerp(40, 160, (y - 700) / 420); return [[x - l, y, 0.3], [x, y + jit(2), 0.7], [x + l, y, 0.3]]; }),
  note: 'Ripples',
});

await call('dry_canvas');

// ── Foreground: dark bank and a pine on the left ──
const bank = [];
for (let k = 0; k < 9; k++) {
  const y = 1030 + k * 16;
  bank.push([[-30, y - 30 + jit(6)], [160, y - 10 + jit(6)], [360, y + 26 + jit(6)], [560, y + 70 + jit(6)], [700, y + 130]]);
}
await call('paint', { brush: 'flat', color: '#1a1c24', size: 70, load: 1, strokes: bank, note: 'Foreground bank in shadow' });

const TX = 250, TTOP = 300, TBASE = 1050;
await call('paint', { brush: 'round', color: '#17171c', size: 20, load: 1, strokes: [[[TX + 6, TBASE, 0.9], [TX + 2, 800, 0.8], [TX - 2, 520, 0.6], [TX, TTOP, 0.3]]], note: 'Trunk of the pine' });
const boughs = (color, n, len, size, load) => {
  const s = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = lerp(TTOP + 30, TBASE - 140, t) + jit(10);
    const reach = lerp(40, 210, Math.pow(t, 0.8)) * len * (0.75 + rnd() * 0.5);
    const dir = i % 2 ? 1 : -1;
    s.push([[TX, y, 0.8], [TX + dir * reach * 0.5, y + reach * 0.12 + jit(6), 0.7], [TX + dir * reach, y + reach * 0.3 + jit(8), 0.3]]);
    if (rnd() < 0.6) s.push([[TX, y + 14, 0.7], [TX - dir * reach * 0.4, y + 14 + reach * 0.14, 0.6], [TX - dir * reach * 0.8, y + 14 + reach * 0.3, 0.3]]);
  }
  return s;
};
await call('paint', { brush: 'fan', color: '#151d1b', size: 70, load: 1, strokes: boughs('', 30, 1, 70, 1), note: 'Pine boughs with the fan brush' });
await call('paint', { brush: 'fan', color: '#1d2a24', size: 50, load: 0.8, strokes: boughs('', 22, 0.8, 50, 0.8) });
await call('paint', { brush: 'dry_brush', color: '#c9824f', size: 26, load: 0.4, strokes: boughs('', 12, 0.7, 26, 0.4).filter((s) => s[2][0] > TX), note: 'Last light catching the boughs' });

// grasses
const grasses = Array.from({ length: 70 }, () => {
  const x = rnd() * 640, y = 1060 + (x / 640) * 70 + jit(18), h = 40 + rnd() * 80, lean = jit(30);
  return [[x, y, 0.8], [x + lean * 0.4, y - h * 0.6, 0.6], [x + lean, y - h, 0.2]];
});
await call('paint', { brush: 'ink', color: '#14151a', size: 5, strokes: grasses, note: 'Grasses' });
await call('paint', { brush: 'ink', color: '#d08a55', size: 3, strokes: grasses.filter((_, i) => i % 5 === 0).map((g) => g.map(([x, y, p]) => [x + 4, y, p])), note: 'A few lit blades' });

// birds
await call('paint', {
  brush: 'ink', color: '#2a2338', size: 4,
  strokes: [[700, 330], [760, 300], [650, 360], [1320, 180]].flatMap(([x, y]) => [[[x - 16, y - 2, 0.3], [x - 6, y - 8, 0.7], [x, y, 0.5]], [[x, y, 0.5], [x + 7, y - 8, 0.7], [x + 17, y - 3, 0.3]]]),
  note: 'Birds heading home',
});

console.log('painted');
