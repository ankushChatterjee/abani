/** engine-test.html: visual test bench for the paint engine. Not part of the app. */
import type { BrushId, PaintRequest, StrokePoint, SurfaceId } from '../../shared/protocol';
import { createEngine } from './index';
import * as P from './pigment';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = (m: string) => ($('log').textContent += m + '\n');

let engine: ReturnType<typeof createEngine>;
try {
  engine = createEngine({ spec: { width: 1536, height: 1152, surface: 'linen' }, speed: 4 });
} catch (e) {
  log(String(e));
  throw e;
}
(window as unknown as { engine: typeof engine }).engine = engine;
$('stage').prepend(engine.canvas);
($('speed') as unknown as HTMLSelectElement).value = '4';
window.addEventListener('error', (e) => log(String(e.message)));
window.addEventListener('unhandledrejection', (e) => log(String(e.reason)));

const labels = $('labels');
function label(text: string, x: number, y: number) {
  const s = document.createElement('span');
  s.textContent = text;
  s.style.left = (x / engine.info.width) * 100 + '%';
  s.style.top = (y / engine.info.height) * 100 + '%';
  labels.appendChild(s);
}
function resetLabels() {
  labels.textContent = '';
}

const paint = (r: PaintRequest) => engine.paint(r).catch((e) => log('paint: ' + e));

/** A gentle S-curve from (x0,y0) to (x1,y1) with optional pressure profile. */
function curve(x0: number, y0: number, x1: number, y1: number, bend = 30, n = 6, pr?: (t: number) => number): StrokePoint[] {
  const pts: StrokePoint[] = [];
  const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny) || 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = Math.sin(t * Math.PI * 2) * bend;
    const p: StrokePoint = [x0 + (x1 - x0) * t + (nx / l) * s, y0 + (y1 - y0) * t + (ny / l) * s];
    if (pr) p.push(pr(t));
    pts.push(p);
  }
  return pts;
}

const BRUSH_DEMO: { id: BrushId; color: string; size?: number; load?: number; opacity?: number }[] = [
  { id: 'round', color: '#b8322a' },
  { id: 'flat', color: '#1f4e9a' },
  { id: 'filbert', color: '#e0a23a' },
  { id: 'fan', color: '#3f7a3a' },
  { id: 'palette_knife', color: '#d8c9a8' },
  { id: 'dry_brush', color: '#5a3a24' },
  { id: 'wash', color: '#2a5fae', size: 90 },
  { id: 'watercolor_round', color: '#b03a6a' },
  { id: 'ink', color: '#151515' },
  { id: 'charcoal', color: '#222222' },
  { id: 'airbrush', color: '#d0602a' },
  { id: 'blender', color: '#000000' },
];

async function brushSwatches(y0 = 30) {
  const cw = 256;
  BRUSH_DEMO.forEach((b, i) => {
    const col = i % 6, row = Math.floor(i / 6);
    const x = col * cw + 20, y = y0 + row * 250;
    label(b.id, x, y + 14);
    if (b.id === 'blender') {
      // paint something wet first, then blend across it
      paint({ brush: 'round', color: '#2f6fb0', size: 30, strokes: [curve(x + 10, y + 60, x + 210, y + 60, 6, 4), curve(x + 10, y + 120, x + 210, y + 120, 6, 4)] });
      paint({ brush: 'round', color: '#f2e6c8', size: 30, strokes: [curve(x + 10, y + 90, x + 210, y + 90, 6, 4)] });
      paint({ brush: 'blender', color: '#000000', size: 40, strokes: [curve(x + 40, y + 40, x + 60, y + 200, 10, 4), curve(x + 120, y + 40, x + 140, y + 200, 10, 4)] });
      return;
    }
    paint({
      brush: b.id, color: b.color, size: b.size, load: b.load, opacity: b.opacity,
      strokes: [
        curve(x + 10, y + 50, x + 215, y + 70, 18, 6),
        curve(x + 10, y + 120, x + 215, y + 110, 12, 6, (t) => 0.25 + 0.75 * Math.sin(t * Math.PI)),
        [[x + 40, y + 190, 0.6]],
        [[x + 110, y + 190, 1.0]],
        curve(x + 150, y + 160, x + 215, y + 215, 4, 3),
      ],
    });
  });
}

async function glazeBlocks(x = 1000, y = 560) {
  label('glaze over dry', x, y);
  const blocks = ['#1f4e9a', '#b8322a', '#1c1c1c', '#f4f4f0'];
  blocks.forEach((c, i) =>
    paint({ brush: 'flat', color: c, size: 60, strokes: [[[x + 20 + i * 120, y + 30], [x + 20 + i * 120, y + 230]], [[x + 60 + i * 120, y + 30], [x + 60 + i * 120, y + 230]]] }),
  );
  await engine.whenIdle();
  engine.dry();
  for (let k = 0; k < 3; k++) {
    const yy = y + 60 + k * 70;
    paint({ brush: 'flat', color: ['#f2c200', '#c21a4a', '#2a8a4a'][k], size: 50, opacity: 0.25, load: 0.8, strokes: [[[x, yy], [x + 500, yy]]] });
  }
}

function mixing(x = 30, y = 560) {
  label('wet blue × yellow', x, y);
  paint({ brush: 'flat', color: '#1f3c9a', size: 50, strokes: [[[x, y + 80], [x + 360, y + 90]], [[x, y + 150], [x + 360, y + 160]]] });
  paint({ brush: 'flat', color: '#f6d10a', size: 50, strokes: [[[x + 80, y + 20], [x + 90, y + 240]], [[x + 230, y + 20], [x + 240, y + 240]]] });
  // tint ladders: mix() with white in steps (CPU) painted as swatches
  const lx = x + 420;
  label('tints via mix()', lx, y);
  ['#0d1b44', '#b8322a', '#e0a23a'].forEach((c, row) => {
    [0, 0.25, 0.5, 0.7, 0.85, 0.95].forEach((w, i) => {
      const m = w === 0 ? c : engine.mix({ colors: [{ color: c, parts: 1 - w }, { color: '#ffffff', parts: w }] });
      paint({ brush: 'filbert', color: m, size: 38, strokes: [[[lx + i * 48 + 10, y + 40 + row * 70], [lx + i * 48 + 30, y + 75 + row * 70]]] });
    });
  });
  // wet-in-wet: white dragged through red
  label('white dragged through wet red', lx, y + 240);
  paint({ brush: 'round', color: '#b8322a', size: 34, strokes: [[[lx, y + 270], [lx + 280, y + 270]]] });
  paint({ brush: 'round', color: '#ffffff', size: 34, strokes: [[[lx + 20, y + 300], [lx + 120, y + 268], [lx + 280, y + 300]]] });
  // complementary neutral mix
  paint({ brush: 'filbert', color: engine.mix({ colors: [{ color: '#c0281e', parts: 1 }, { color: '#1e7832', parts: 1 }] }), size: 40, strokes: [[[lx + 320, y + 40], [lx + 330, y + 200]]] });
  paint({ brush: 'filbert', color: engine.mix({ colors: [{ color: '#e8731a', parts: 1 }, { color: '#1f3c9a', parts: 1 }] }), size: 40, strokes: [[[lx + 380, y + 40], [lx + 390, y + 200]]] });
  paint({ brush: 'filbert', color: engine.mix({ colors: [{ color: '#002185', parts: 1 }, { color: '#fcd200', parts: 1 }] }), size: 40, strokes: [[[lx + 440, y + 40], [lx + 450, y + 200]]] });
}

function watercolour(x = 30, y = 860) {
  label('watercolour', x, y);
  paint({ brush: 'wash', color: '#3a6fb8', size: 120, strokes: [[[x + 20, y + 70], [x + 200, y + 60], [x + 330, y + 90]], [[x + 30, y + 150], [x + 300, y + 160]]] });
  paint({ brush: 'wash', color: '#c98a2a', size: 110, strokes: [[[x + 280, y + 120], [x + 520, y + 140]], [[x + 300, y + 200], [x + 520, y + 210]]] });
  paint({ brush: 'watercolor_round', color: '#7a1f4a', size: 16, strokes: [curve(x + 40, y + 250, x + 560, y + 250, 14, 8, (t) => 0.3 + 0.7 * Math.sin(t * Math.PI)), curve(x + 560, y + 40, x + 640, y + 260, 10, 4)] });
}

function knife(x = 720, y = 860) {
  label('palette knife impasto', x, y);
  paint({ brush: 'palette_knife', color: '#e8dcc0', size: 70, load: 1, strokes: [[[x + 20, y + 60], [x + 300, y + 80]], [[x + 40, y + 130], [x + 320, y + 120]]] });
  paint({ brush: 'palette_knife', color: '#c23a2a', size: 60, load: 0.9, strokes: [[[x + 120, y + 40], [x + 170, y + 250]]] });
  paint({ brush: 'palette_knife', color: '#2a5fae', size: 80, load: 1, strokes: [[[x + 380, y + 60], [x + 600, y + 100], [x + 760, y + 70]], [[x + 400, y + 170], [x + 760, y + 190]]] });
  paint({ brush: 'palette_knife', color: '#f0d040', size: 50, load: 0.8, strokes: [[[x + 460, y + 30], [x + 520, y + 250]], [[x + 640, y + 30], [x + 690, y + 250]]] });
}

async function demo() {
  engine.newCanvas({ width: 1536, height: 1152, surface: ($('surface') as unknown as HTMLSelectElement).value as SurfaceId });
  resetLabels();
  brushSwatches();
  await glazeBlocks();
  mixing();
  watercolour();
  knife();
}

async function stress() {
  engine.newCanvas({ width: 2048, height: 1536, surface: 'linen' });
  resetLabels();
  const ids: BrushId[] = ['round', 'flat', 'filbert', 'fan', 'palette_knife', 'dry_brush', 'blender', 'charcoal', 'airbrush', 'wash', 'watercolor_round', 'ink'];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let c = 0; c < 40; c++) {
    const id = ids[c % ids.length];
    const strokes: StrokePoint[][] = [];
    for (let s = 0; s < 8; s++) {
      const x0 = rnd() * 2048, y0 = rnd() * 1536, a = rnd() * Math.PI * 2, L = 600 + rnd() * 1000;
      strokes.push(curve(x0, y0, Math.min(2040, Math.max(8, x0 + Math.cos(a) * L)), Math.min(1530, Math.max(8, y0 + Math.sin(a) * L)), 60, 8));
    }
    const color = P.toHex([rnd(), rnd(), rnd()]);
    paint({ brush: id, color, size: id === 'ink' ? 6 : id === 'wash' ? 160 : 40 + rnd() * 80, strokes });
  }
  frameTimes.length = 0;
  stressing = true;
  await engine.whenIdle();
  stressing = false;
  const s = [...frameTimes].sort((a, b) => a - b);
  const q = (p: number) => s[Math.floor(p * (s.length - 1))]?.toFixed(1);
  log(`stress: ${s.length} frames, frame interval p50 ${q(0.5)} ms, p95 ${q(0.95)} ms, max ${q(1)} ms`);
}

function mixTable() {
  const h = (c: string) => P.parseHex(c)!;
  const one = () => 1;
  const rows: [string, string, string][] = [
    ['#002185 + #FCD200 (T=1)', P.toHex(P.mixSrgb([{ rgb: h('#002185'), parts: 1 }, { rgb: h('#FCD200'), parts: 1 }], one)), '#36903F'],
    ['#0D1B44 : white 1:9 (T=1)', P.toHex(P.mixSrgb([{ rgb: h('#0D1B44'), parts: 1 }, { rgb: h('#ffffff'), parts: 9 }], one)), '#C7DBF0'],
    ['#FF0000 + white 1:1', P.toHex(P.mixSrgb([{ rgb: h('#FF0000'), parts: 1 }, { rgb: h('#ffffff'), parts: 1 }], one)), '#FF3F49'],
    ['engine.mix blue+yellow', engine.mix({ colors: [{ color: '#002185', parts: 1 }, { color: '#FCD200', parts: 1 }] }), 'green'],
    ['engine.mix yellow:black 9:1', engine.mix({ colors: [{ color: '#FCD200', parts: 9 }, { color: '#111111', parts: 1 }] }), 'olive'],
    ['engine.mix red+green', engine.mix({ colors: [{ color: '#c0281e', parts: 1 }, { color: '#1e7832', parts: 1 }] }), 'neutral'],
  ];
  const blue = P.srgbToReflectance(h('#2050C0'));
  const y1 = P.paintFromSrgb(h('#FCD200'), 1, 1), y40 = P.paintFromSrgb(h('#FCD200'), 40, 1);
  const film = (p: P.Paint, d: number) => P.toHex(P.reflectanceToSrgb(P.filmOver(p.K.map((k) => k * d), p.S * d, blue)));
  rows.push(['yellow glaze H1 over blue d .05/.2/1/10', [0.05, 0.2, 1, 10].map((d) => film(y1, d)).join(' '), '#2E6586 #5C7E4D #A9AE2E #F3D205']);
  rows.push(['opaque yellow H40 over blue d .05/.2/.5', [0.05, 0.2, 0.5].map((d) => film(y40, d)).join(' '), '#C8C222 #EFD208 #F9D202']);
  const sw = (s: string) => s.split(' ').filter((c) => c.startsWith('#')).map((c) => `<span class="sw" style="background:${c}"></span>`).join('');
  $('mixtable').innerHTML = rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${sw(b)} ${b}</td><td>${sw(c)} ${c}</td></tr>`).join('');
}

// ───── stats ─────
const frameTimes: number[] = [];
let stressing = false;
let lastT = performance.now(), acc = 0, frames = 0, fps = 0, worst = 0;
function statsLoop(t: number) {
  const dt = t - lastT;
  lastT = t;
  acc += dt; frames++; worst = Math.max(worst, dt);
  if (stressing) frameTimes.push(dt);
  if (acc > 500) {
    fps = (frames * 1000) / acc;
    const s = (engine as unknown as { stats: { cpuMs: number; syncMs: number; dabs: number; displayPx: number; wet: boolean } }).stats;
    $('stats').textContent = `${fps.toFixed(0)} fps  worst ${worst.toFixed(1)}ms  cpu ${s.cpuMs.toFixed(2)}ms  sync ${s.syncMs.toFixed(2)}ms  dabs ${s.dabs}  disp ${(s.displayPx / 1e6).toFixed(2)}Mpx  wet ${s.wet ? 'y' : 'n'}  pending ${engine.pendingStrokes}`;
    acc = 0; frames = 0; worst = 0;
  }
  requestAnimationFrame(statsLoop);
}
requestAnimationFrame(statsLoop);

$('demo').onclick = () => demo();
$('brushes').onclick = () => { engine.newCanvas({ width: 1536, height: 1152 }); resetLabels(); brushSwatches(); };
$('mixing').onclick = async () => { engine.newCanvas({ width: 1536, height: 1152 }); resetLabels(); await glazeBlocks(); mixing(); };
$('water').onclick = () => { engine.newCanvas({ width: 1536, height: 1152, surface: 'cold_press' }); resetLabels(); watercolour(); };
$('knife').onclick = () => { engine.newCanvas({ width: 1536, height: 1152 }); resetLabels(); knife(); };
$('stress').onclick = () => stress();
$('speed').onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  engine.setSpeed(v === 'instant' ? 'instant' : Number(v));
};
$('new').onclick = () => { engine.newCanvas({ surface: ($('surface') as unknown as HTMLSelectElement).value as SurfaceId }); resetLabels(); };
$('dry').onclick = () => engine.dry();
$('undo').onclick = () => log('undone ' + engine.undo());
$('snapshot').onclick = async () => {
  const b = await engine.snapshot({ maxEdge: 1024 });
  const img = new Image();
  img.src = URL.createObjectURL(b);
  $('snap').replaceChildren(img);
};
mixTable();

/** Debug: drive frames synchronously until idle and dry (the hidden test pane throttles rAF). */
(window as unknown as { pump: unknown }).pump = (maxFrames = 3000) => {
  const e = engine as unknown as { debugPump(n: number): void; stats: { wet: boolean } };
  let n = 0;
  while (n < maxFrames && (engine.pendingStrokes > 0 || e.stats.wet || n < 2)) { e.debugPump(1); n++; }
  return n;
};

/** Debug: run a scenario instantly, pumping frames synchronously. */
(window as unknown as { run: unknown }).run = async (name: string) => {
  engine.setSpeed('instant');
  ($(name) as HTMLButtonElement).click();
  const pump = (window as unknown as { pump: () => number }).pump;
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    pump();
    await new Promise((r) => setTimeout(r, 0));
  }
  return engine.pendingStrokes;
};

/** Debug: show a canvas region at full resolution (scaled up) in an overlay; call inspect() to close. */
(window as unknown as { inspect: unknown }).inspect = async (x?: number, y?: number, w = 400, h = 300) => {
  document.getElementById('inspect')?.remove();
  if (x === undefined) return;
  const b = await engine.snapshot({ region: { x, y: y!, width: w, height: h }, maxEdge: 4096, mime: 'image/png' });
  const img = new Image();
  img.id = 'inspect';
  img.src = URL.createObjectURL(b);
  img.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;object-fit:contain;image-rendering:pixelated;z-index:9;background:#000';
  document.body.appendChild(img);
};
