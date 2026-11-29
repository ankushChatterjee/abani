/**
 * engine-compare.html: fixed, seeded scenes for comparing engine changes.
 * Driven by scripts/dev/compare-mixing.mjs. Not part of the app.
 */
import type { PaintRequest, StrokePoint, SurfaceId } from '../../shared/protocol';
import { createEngine } from './index';

// Same random numbers on every run, so two builds differ only by what changed in the engine.
let rs = 1;
Math.random = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);

const engine = createEngine({ spec: { width: 900, height: 600 }, speed: 'instant' });
const dbg = engine as unknown as { debugPump(n: number): void; stats: { wet: boolean} };
document.body.append(engine.canvas);

const p = (r: PaintRequest) => void engine.paint(r);
function settle(max = 3000) {
  for (let n = 0; n < max && (engine.pendingStrokes > 0 || dbg.stats.wet || n < 2); n++) dbg.debugPump(1);
}
const dry = () => { settle(); engine.dry(); };
/** n vertical passes filling a box, alternating direction. */
function fill(x: number, y: number, w: number, h: number, size: number): StrokePoint[][] {
  const out: StrokePoint[][] = [];
  for (let yy = y + size / 2; yy < y + h; yy += size * 0.55) out.push([[x, yy, 0.8], [x + w / 2, yy + 3, 0.8], [x + w, yy, 0.8]]);
  return out;
}
/** A back-and-forth scrub, the way a hand mixes two colours. */
function scrub(x0: number, x1: number, y0: number, y1: number, n: number): StrokePoint[] {
  const o: StrokePoint[] = [];
  for (let i = 0; i <= n; i++) o.push([i % 2 ? x1 : x0, y0 + ((y1 - y0) * i) / n, 0.75]);
  return o;
}

const BLUE = '#1f3c9a', YELLOW = '#f6d10a', RED = '#c0281e', WHITE = '#fbfaf6', MAGENTA = '#8a1040', GREEN = '#1e7832';

type Scene = { surface?: SurfaceId; ground?: string; run: () => void };
export const SCENES: Record<string, Scene> = {
  /** The user's test: a pale blue patch, dark blue over it, then yellow brushed into the wet blue. */
  sweep: {
    surface: 'smooth', ground: '#ffffff',
    run: () => {
      p({ brush: 'filbert', color: '#63a5e6', size: 110, strokes: [[[90, 190], [120, 330], [110, 470]], [[170, 170], [190, 330], [200, 480]], [[230, 330], [270, 420], [330, 500]]] });
      p({ brush: 'filbert', color: '#0d3a86', size: 120, strokes: [[[200, 260], [300, 220], [400, 190]], [[190, 330], [320, 300], [430, 260]], [[270, 400], [400, 420], [520, 400]]] });
      p({ brush: 'filbert', color: '#fbe71e', size: 120, strokes: [[[540, 90], [560, 220], [590, 330]], [[650, 200], [640, 300], [580, 400]], [[700, 250], [640, 340], [560, 410]]] });
      p({ brush: 'filbert', color: '#fbe71e', size: 110, load: 0.5, strokes: [[[300, 300], [430, 270], [580, 170]], [[330, 390], [470, 330], [610, 230]], [[360, 440], [500, 400], [620, 290]]] });
      p({ brush: 'round', color: '#14107e', size: 70, strokes: [[[640, 590], [760, 500], [890, 400]]] });
    },
  },
  /** Six pairs scrubbed together wet: the standard palette mixes. */
  pairs: {
    surface: 'smooth', ground: '#ffffff',
    run: () => {
      const pairs = [[BLUE, YELLOW], [RED, YELLOW], [RED, BLUE], [BLUE, WHITE], [RED, GREEN], [MAGENTA, '#0a6a8a']];
      pairs.forEach(([a, b], i) => {
        const x = 20 + (i % 2) * 450, y = 15 + Math.floor(i / 2) * 198;
        p({ brush: 'filbert', color: a, size: 60, strokes: fill(x, y, 190, 165, 60) });
        p({ brush: 'filbert', color: b, size: 60, strokes: fill(x + 215, y, 190, 165, 60) });
        p({ brush: 'filbert', color: b, size: 64, load: 0.5, strokes: [scrub(x + 100, x + 330, y + 35, y + 140, 7)] });
      });
    },
  },
  /** Blender dragged across hard edges: how smooth can a transition get? */
  blend: {
    surface: 'smooth', ground: '#ffffff',
    run: () => {
      [[BLUE, YELLOW], [RED, WHITE], ['#141414', '#f0c8a0']].forEach(([a, b], i) => {
        const y = 15 + i * 198;
        p({ brush: 'flat', color: a, size: 70, strokes: fill(20, y, 420, 165, 70) });
        p({ brush: 'flat', color: b, size: 70, strokes: fill(450, y, 420, 165, 70) });
        p({ brush: 'blender', size: 90, color: '#000000', strokes: [40, 85, 130].flatMap((dy) => [[[340, y + dy], [560, y + dy]], [[560, y + dy], [340, y + dy]]] as StrokePoint[][]) });
      });
    },
  },
  /** One loaded brush drawn a long way through another wet colour. */
  drag: {
    surface: 'linen', ground: '#f4efe4',
    run: () => {
      p({ brush: 'flat', color: BLUE, size: 90, strokes: fill(150, 10, 600, 170, 90) });
      p({ brush: 'flat', color: RED, size: 90, strokes: fill(150, 210, 600, 170, 90) });
      p({ brush: 'flat', color: '#3a2416', size: 90, strokes: fill(150, 410, 600, 170, 90) });
      [YELLOW, WHITE, YELLOW].forEach((c, i) => {
        const y = 95 + i * 200;
        p({ brush: 'filbert', color: c, size: 90, load: 0.9, strokes: [[[30, y], [300, y - 10], [600, y + 10], [870, y]]] });
      });
    },
  },
  /** Mixing ladders from mix_colors: nine steps A → B. */
  ladder: {
    surface: 'smooth', ground: '#ffffff',
    run: () => {
      const rows = [[BLUE, YELLOW], ['#002185', WHITE], [RED, WHITE], [RED, YELLOW], [RED, BLUE], [YELLOW, '#141414'], [RED, GREEN]];
      rows.forEach(([a, b], r) => {
        for (let i = 0; i < 9; i++) {
          const t = i / 8;
          const c = engine.mix({ colors: [{ color: a, parts: 1 - t }, { color: b, parts: t }] });
          const x = 25 + i * 96;
          p({ brush: 'flat', color: c, size: 62, strokes: [[[x, 45 + r * 84], [x + 74, 45 + r * 84]]] });
        }
      });
    },
  },
  /** Airbrush gradients and opacity steps over dry paint. */
  glaze: {
    surface: 'smooth', ground: '#ffffff',
    run: () => {
      p({ brush: 'flat', color: BLUE, size: 80, strokes: fill(20, 10, 270, 270, 80) });
      p({ brush: 'flat', color: YELLOW, size: 80, strokes: fill(315, 10, 270, 270, 80) });
      p({ brush: 'flat', color: '#1c1c1c', size: 80, strokes: fill(610, 10, 270, 270, 80) });
      dry();
      [0.15, 0.35, 0.6, 1].forEach((o, i) => {
        p({ brush: 'flat', color: RED, size: 44, opacity: o, strokes: [[[10, 45 + i * 62], [890, 45 + i * 62]]] });
      });
      p({ brush: 'airbrush', color: BLUE, size: 200, strokes: [[[40, 380], [860, 380]]] });
      p({ brush: 'airbrush', color: YELLOW, size: 200, strokes: [[[40, 520], [860, 520]]] });
      p({ brush: 'airbrush', color: RED, size: 120, strokes: [[[300, 450], [600, 450]]] });
    },
  },
  watercolour: {
    surface: 'cold_press', ground: '#fbf8f0',
    run: () => {
      p({ brush: 'wash', color: '#3a6fb8', size: 130, strokes: [[[60, 90], [250, 80], [400, 110]], [[60, 190], [380, 200]]] });
      p({ brush: 'wash', color: '#f2c81a', size: 130, strokes: [[[360, 110], [600, 130]], [[360, 210], [600, 220]]] });
      p({ brush: 'wash', color: '#b03a6a', size: 130, strokes: [[[620, 110], [840, 130]], [[620, 210], [840, 220]]] });
      dry();
      p({ brush: 'wash', color: '#3a6fb8', size: 90, strokes: [[[40, 360], [860, 360]]] });
      dry();
      p({ brush: 'wash', color: '#f2c81a', size: 90, strokes: [[[120, 310], [120, 570]], [[320, 310], [320, 570]]] });
      p({ brush: 'watercolor_round', color: '#7a1f4a', size: 40, strokes: [[[450, 300], [470, 560]], [[560, 300], [580, 560]]] });
      dry();
      for (let k = 0; k < 3; k++) { p({ brush: 'wash', color: '#3a6fb8', size: 80, strokes: [[[640 + k * 70, 520], [860, 520]]] }); dry(); }
    },
  },
  knife: {
    surface: 'linen', ground: '#f4efe4',
    run: () => {
      p({ brush: 'palette_knife', color: BLUE, size: 110, load: 1, strokes: [[[30, 100], [420, 120]], [[40, 220], [420, 230]]] });
      p({ brush: 'palette_knife', color: YELLOW, size: 90, load: 1, strokes: [[[120, 40], [160, 290]], [[300, 40], [330, 290]]] });
      p({ brush: 'palette_knife', color: RED, size: 110, load: 1, strokes: [[[480, 100], [870, 120]], [[490, 220], [870, 230]]] });
      p({ brush: 'palette_knife', color: WHITE, size: 90, load: 1, strokes: [[[560, 40], [620, 290]], [[740, 40], [800, 290]]] });
      p({ brush: 'round', color: RED, size: 60, strokes: [[[30, 370], [430, 370]]] });
      p({ brush: 'round', color: WHITE, size: 60, strokes: [[[60, 410], [200, 365], [430, 420]]] });
      p({ brush: 'fan', color: GREEN, size: 90, strokes: [[[40, 520], [430, 520]]] });
      p({ brush: 'fan', color: YELLOW, size: 90, strokes: [[[60, 560], [430, 490]]] });
      p({ brush: 'flat', color: '#3a2416', size: 80, strokes: fill(480, 330, 390, 250, 80) });
      dry();
      p({ brush: 'dry_brush', color: '#e8c070', size: 70, strokes: [[[490, 380], [860, 390]], [[490, 470], [860, 460]]] });
      p({ brush: 'charcoal', color: '#111111', size: 18, strokes: [[[40, 340], [430, 345]]] });
      p({ brush: 'ink', color: WHITE, size: 8, strokes: [[[500, 540], [680, 520], [860, 550]]] });
    },
  },
};

const api = {
  names: Object.keys(SCENES),
  async shoot(name: string): Promise<string> {
    const s = SCENES[name];
    rs = 12345;
    engine.newCanvas({ width: 900, height: 600, surface: s.surface ?? 'linen', ground: s.ground ?? '#f4efe4' });
    s.run();
    settle();
    const b = await engine.snapshot({ maxEdge: 4096, mime: 'image/png' });
    const u = new Uint8Array(await b.arrayBuffer());
    let str = '';
    for (let i = 0; i < u.length; i += 8192) str += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(str);
  },
  mix: (colors: { color: string; parts: number }[]) => engine.mix({ colors }),
  /** Milliseconds per frame (CPU + GPU, synchronous) for a big wet scrub at 2048x1536. */
  bench(): { p50: number; p95: number; max: number } {
    rs = 99;
    engine.newCanvas({ width: 2048, height: 1536, surface: 'linen' });
    engine.setSpeed(4);
    for (let i = 0; i < 6; i++) p({ brush: i % 2 ? 'filbert' : 'round', color: i % 2 ? YELLOW : BLUE, size: 180, strokes: [scrub(150, 1900, 150, 1400, 6)] });
    p({ brush: 'wash', color: RED, size: 300, strokes: [scrub(150, 1900, 200, 1300, 5)] });
    const gl = engine.canvas.getContext('webgl2')!, px = new Uint8Array(4);
    const t: number[] = [];
    for (let i = 0; i < 600 && engine.pendingStrokes > 0; i++) { const t0 = performance.now(); dbg.debugPump(1); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); }
    engine.setSpeed('instant');
    t.sort((a, b) => a - b);
    const q = (f: number) => +t[Math.floor(f * (t.length - 1))].toFixed(2);
    return { p50: q(0.5), p95: q(0.95), max: q(1) };
  },
};
(window as unknown as { compare: typeof api }).compare = api;
