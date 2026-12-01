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
const dbg = engine as unknown as { debugPump(n: number): void; debugRead(x: number, y: number): number[][]; stats: { wet: boolean } };
document.body.append(engine.canvas);

const p = (r: PaintRequest) => { void engine.paint(r); if (engine.pendingStrokes > 20) settle(); };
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
  /**
   * Repairs, each beside an undamaged control given the same repair stroke (left: damaged, right: control).
   * Top: knife trench, then covered. Middle: knife ridge, scraped back, then covered. Bottom: a glaze seam, covered.
   */
  repair: {
    surface: 'linen', ground: '#8a6c4f',
    run: () => {
      const BASE = '#a87536';
      const s: StrokePoint[][] = [];
      for (let y = 10; y < 600; y += 14) s.push([[-10, y, 0.8], [450, y + 2, 0.8], [910, y, 0.8]]);
      p({ brush: 'filbert', color: BASE, size: 32, load: 0.9, strokes: s }); dry();
      const L = (y: number, x0: number, x1: number): StrokePoint[] => [[x0, y, 0.8], [(x0 + x1) / 2, y, 0.8], [x1, y, 0.8]];
      p({ brush: 'palette_knife', color: '#6a4524', size: 14, load: 0.02, strokes: [L(100, 60, 400)] }); dry();
      p({ brush: 'palette_knife', color: BASE, size: 16, load: 1, strokes: [L(290, 60, 400)] }); dry();
      p({ brush: 'palette_knife', color: '#6a4524', size: 26, load: 0.02, strokes: [L(290, 60, 400)] }); dry();
      const seam: StrokePoint[][] = [];
      for (let y = 420; y <= 580; y += 9) seam.push([[230, y], [300, y], [400, y]], [[60, y], [150, y], [230, y]], [[500, y], [670, y], [840, y]]);
      p({ brush: 'filbert', color: '#2a160b', size: 22, load: 0.85, opacity: 0.55, strokes: seam }); dry();
      p({ brush: 'filbert', color: BASE, size: 36, load: 0.9, strokes: [L(100, 40, 420), L(100, 480, 860)] });
      p({ brush: 'filbert', color: BASE, size: 52, load: 0.9, strokes: [L(290, 40, 420), L(290, 480, 860)] });
      p({ brush: 'filbert', color: '#5b3f22', size: 64, load: 0.9, strokes: [[[230, 405, 0.8], [230, 500, 0.8], [230, 595, 0.8]], [[670, 405, 0.8], [670, 500, 0.8], [670, 595, 0.8]]] });
    },
  },
  /** Broad passages next to small forms: wall, table, sphere, jar. Flat areas here are where unevenness shows. */
  still: { surface: 'linen', ground: '#8a7a68', run: () => {
    // wall: adjacent big flat strokes, close tones, one lean
    const wall = ['#4a4c52','#53545a','#5d5c5f','#696563','#746e69'];
    for (let i=0;i<24;i++){ const x=i*38-60; const c=wall[Math.min(4,Math.floor(i/5.2))];
      p({brush:'flat',color:c,size:80,load:0.9,strokes:[[[x+60,-30,0.8],[x+35,120,0.8],[x,300,0.75]],[[x+40,160,0.8],[x,390,0.8]]]}); }
    for (let i=1;i<5;i++) p({brush:'blender',color:'#000000',size:110,strokes:[[[i*170+50,0],[i*170+20,200],[i*170,370]],[[i*170+30,360],[i*170+70,10]]]});
    // table
    const tb=['#c9bda8','#bfb29c','#d4c9b5'];
    for (let i=0;i<12;i++) p({brush:'flat',color:tb[i%3],size:64,load:0.9,strokes:[[[-20,385+i*20,0.8],[300,380+i*20,0.8],[620,388+i*20,0.8],[930,383+i*20,0.8]]]});
    dry();
    p({brush:'filbert',color:'#7d7683',size:40,opacity:0.8,strokes:[[[440,500],[560,505],[720,498]],[[460,520],[580,522],[690,512]]]});
    dry();
    // sphere (orange) : planes following form
    const cx=400,cy=400,R=125;
    const planes: [string,number,number][]=[['#7c2f14',0.92,0],['#a8441a',0.8,-8],['#cf641d',0.68,-18],['#e8862a',0.52,-30],['#f3a649',0.33,-42]];
    for (const [c,f,o] of planes){ const ss: StrokePoint[][]=[];
      for(let k=-4;k<=4;k++){ const a=k/4.6; const w=Math.sqrt(1-a*a)*R*f; const y=cy+o+a*R*f;
        ss.push([[cx+o-w*0.95,y+6,0.6],[cx+o-w*0.3,y+16*f*(1-Math.abs(a)),0.8],[cx+o+w*0.3,y+16*f*(1-Math.abs(a)),0.8],[cx+o+w*0.95,y+6,0.55]]); }
      p({brush:'filbert',color:c,size:34,load:0.85,strokes:ss}); }
    p({brush:'blender',color:'#000000',size:40,strokes:[[[cx+20,cy-80],[cx+75,cy-10],[cx+60,cy+80]],[[cx+50,cy+85],[cx-30,cy+95],[cx-85,cy+40]]]});
    dry();
    p({brush:'round',color:'#ffe9c4',size:22,load:1,strokes:[[[cx-58,cy-66,0.5],[cx-44,cy-74,0.9],[cx-28,cy-76,0.4]]]});
    // blue jar: vertical strokes
    const jc=['#12245c','#1b3a8c','#2b57b8','#4f7fd6','#2b57b8','#1b3a8c','#101d48'];
    jc.forEach((c,i)=>{ const x=600+i*22; p({brush:'flat',color:c,size:34,load:0.9,strokes:[[[x,250,0.7],[x+(i-3)*8,360,0.8],[x,500,0.7]]]}); });
    p({brush:'blender',color:'#000000',size:22,strokes:[[[612,260],[596,360],[612,490]],[[700,260],[716,360],[700,490]]]});
    dry();
    p({brush:'round',color:'#f4f7ff',size:10,load:1,strokes:[[[650,300,0.4],[648,340,0.9],[650,385,0.4]]]});
    p({brush:'round',color:'#3b5a2a',size:12,strokes:[[[395,278,0.9],[402,262,0.7],[416,248,0.4]]]});
  } },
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
  /** Engine invariants. Returns one line per check. */
  checks(): string[] {
    const gl = engine.canvas.getContext('webgl2')!, out: string[] = [];
    const film = () => {
      const { pp } = engine as unknown as { pp: { film: { single: WebGLFramebuffer[] }; W: number; H: number } };
      return pp.film.single.map((fb) => {
        const px = new Float32Array(pp.W * pp.H * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.readPixels(0, 0, pp.W, pp.H, gl.RGBA, gl.FLOAT, px);
        return px;
      });
    };
    const diff = (a: Float32Array[], b: Float32Array[]) => {
      let n = 0, max = 0, bad = 0;
      a.forEach((x, t) => x.forEach((v, i) => { const d = Math.abs(v - b[t][i]); if (!Number.isFinite(b[t][i])) bad++; if (d > 0) n++; if (d > max) max = d; }));
      return { n, max, bad };
    };
    const diag: StrokePoint[] = [[40, 40], [450, 300], [860, 560]];
    const base = () => {
      rs = 5;
      engine.newCanvas({ width: 900, height: 600, surface: 'linen' });
      p({ brush: 'flat', color: BLUE, size: 120, strokes: fill(0, 0, 900, 600, 120) });
      settle();
    };
    for (const brush of ['round', 'flat', 'filbert', 'fan', 'palette_knife', 'dry_brush', 'blender'] as const) {
      base();
      const before = film();
      p({ brush, color: YELLOW, size: 90, strokes: [diag, [[450, 300, 0.9]], [[-30, 300], [930, 310]]] });
      settle();
      const changed = diff(before, film());
      engine.undo(1);
      settle();
      const d = diff(before, film());
      out.push(`undo ${brush}: ${changed.n > 0 && changed.bad === 0 && d.n === 0 ? 'ok' : 'FAIL ' + JSON.stringify({ changed, d })}`);
    }
    const play = (speed: number | 'instant') => {
      engine.setSpeed(speed as never);
      base();
      rs = 77;
      p({ brush: 'filbert', color: YELLOW, size: 90, strokes: [diag, scrub(200, 700, 150, 450, 6)] });
      p({ brush: 'blender', color: YELLOW, size: 70, strokes: [diag] });
      settle(20000);
      const f = film();
      engine.setSpeed('instant');
      return f;
    };
    const d = diff(play('instant'), play(1));
    out.push(`animated = instant: max film difference ${d.max.toFixed(4)} (${d.n} values)`);
    return out;
  },
  /**
   * Repairs of a damaged patch must end up looking like the same repair stroke over undamaged paint.
   * The damage sits on the left half of a band and its control on the right half of the same rows, so
   * both lie on the same base strokes. Passes when the lit images differ by no more than the noise
   * between the two halves before any damage, plus 1% of full scale. Thickness is reported for information.
   */
  async repairs(): Promise<string[]> {
    const out: string[] = [];
    const d = (x: number, y: number) => dbg.debugRead(x, y)[3][0];
    const BASE = '#a87536';
    const base = () => {
      rs = 3;
      engine.newCanvas({ width: 900, height: 600, surface: 'linen', ground: '#8a6c4f' });
      const s: StrokePoint[][] = [];
      for (let y = 10; y < 600; y += 14) s.push([[-10, y, 0.8], [450, y + 2, 0.8], [910, y, 0.8]]);
      p({ brush: 'filbert', color: BASE, size: 32, load: 0.9, strokes: s });
      dry();
    };
    const lit = async () => {
      const b = await engine.snapshot({ maxEdge: 900, mime: 'image/png' });
      const c = new OffscreenCanvas(900, 600).getContext('2d')!;
      c.drawImage(await createImageBitmap(b), 0, 0);
      const px = c.getImageData(0, 0, 900, 600).data;
      return (x: number, y: number) => { const i = (y * 900 + x) * 4; return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; };
    };
    // profile across a horizontal band at y (row means over x0..x1), or a vertical band at x (column means)
    type F = (x: number, y: number) => number;
    const rows = (f: F, y: number, x0: number, x1: number) => { const o: number[] = []; for (let k = -24; k <= 24; k += 2) { let s = 0, n = 0; for (let x = x0; x <= x1; x += 3) { s += f(x, y + k); n++; } o.push(s / n); } return o; };
    const cols = (f: F, x: number, y0: number, y1: number) => { const o: number[] = []; for (let k = -24; k <= 24; k += 2) { let s = 0, n = 0; for (let y = y0; y <= y1; y += 3) { s += f(x + k, y); n++; } o.push(s / n); } return o; };
    const dev = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    type Cmp = (f: F) => [number[], number[]];
    const measure = async (cmp: Cmp) => { const L = await lit(); const [a, b] = cmp(L); return dev(a, b) / 255; };
    const verdict = async (name: string, cmp: Cmp, floor: number, damaged: number) => {
      const after = await measure(cmp);
      const [ta, tb] = cmp(d);
      const ok = after <= floor + 0.01;
      out.push(`repair ${name}: ${ok ? 'ok' : 'FAIL'} (lit difference ${(after * 100).toFixed(1)}% after; ${(damaged * 100).toFixed(1)}% damaged; noise floor ${(floor * 100).toFixed(1)}%; thickness difference ${dev(ta, tb).toFixed(2)})`);
    };
    const band = (y: number): Cmp => (f) => [rows(f, y, 170, 370), rows(f, y, 530, 730)];
    const L = (y: number, x0: number, x1: number): StrokePoint[] => [[x0, y, 0.8], [(x0 + x1) / 2, y, 0.8], [x1, y, 0.8]];
    const cover = (y: number, size: number, color = BASE) => { p({ brush: 'filbert', color, size, load: 0.9, strokes: [L(y, 100, 440), L(y, 460, 800)] }); dry(); };

    // 1. a scraped trench, covered with a stroke about twice its width
    base();
    let floor = await measure(band(200));
    p({ brush: 'palette_knife', color: '#6a4524', size: 14, load: 0.02, strokes: [L(200, 120, 420)] }); dry();
    let dmg = await measure(band(200));
    cover(200, 36);
    await verdict('scraped trench', band(200), floor, dmg);

    // 2. a knife ridge, scraped back, then covered twice the scrape's width
    base();
    floor = await measure(band(200));
    p({ brush: 'palette_knife', color: BASE, size: 16, load: 1, strokes: [L(200, 120, 420)] }); dry();
    dmg = await measure(band(200));
    p({ brush: 'palette_knife', color: '#6a4524', size: 26, load: 0.02, strokes: [L(200, 120, 420)] }); dry();
    cover(200, 52);
    await verdict('scraped ridge', band(200), floor, dmg);

    // 3. a glaze seam: on the left, rows of glaze butt together at x = 230; on the right they run unbroken
    base();
    const seamCmp: Cmp = (f) => [cols(f, 230, 260, 440), cols(f, 670, 260, 440)];
    floor = await measure(seamCmp);
    const g: StrokePoint[][] = [];
    for (let y = 240; y <= 460; y += 9) g.push([[230, y], [320, y], [410, y]], [[50, y], [140, y], [230, y]], [[490, y], [670, y], [850, y]]);
    p({ brush: 'filbert', color: '#2a160b', size: 22, load: 0.85, opacity: 0.55, strokes: g }); dry();
    dmg = await measure(seamCmp);
    // the surrounding colour, as a painter would take it: the glaze beside the seam
    const snap = await engine.snapshot({ maxEdge: 900, mime: 'image/png' });
    const cx = new OffscreenCanvas(900, 600).getContext('2d')!;
    cx.drawImage(await createImageBitmap(snap), 0, 0);
    const px = cx.getImageData(560, 300, 40, 100).data, m = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) m[k] += px[i + k];
    const sample = '#' + m.map((v) => Math.round(v / (px.length / 4)).toString(16).padStart(2, '0')).join('');
    p({ brush: 'filbert', color: sample, size: 64, load: 0.9, strokes: [[[230, 230, 0.8], [230, 350, 0.8], [230, 470, 0.8]], [[670, 230, 0.8], [670, 350, 0.8], [670, 470, 0.8]]] }); dry();
    await verdict('glaze seam', seamCmp, floor, dmg);

    // guards: what must not change
    base();
    const before = d(450, 300);
    p({ brush: 'palette_knife', color: BASE, size: 20, load: 1, strokes: [L(300, 120, 780)] }); dry();
    out.push(`guard loaded knife builds impasto (+0.72 before): ${d(450, 300) - before > 0.6 ? 'ok' : 'FAIL'} (thickness +${(d(450, 300) - before).toFixed(2)})`);
    base();
    const sum = () => { let s = 0; for (let x = 250; x <= 650; x += 5) for (let y = 140; y <= 160; y += 2) s += d(x, y); return s; };
    const b0 = sum();
    p({ brush: 'flat', color: '#1f3c9a', size: 40, opacity: 0.3, strokes: [L(150, 120, 780)] }); dry();
    const gl = sum() / b0 - 1;
    out.push(`guard glaze thickness change (8.7% before): ${Math.abs(gl) < 0.1 ? 'ok' : 'FAIL'} (${(gl * 100).toFixed(1)}%)`);
    base();
    const L0 = await lit(), c0 = L0(450, 300);
    p({ brush: 'palette_knife', color: '#6a4524', size: 26, load: 0.02, strokes: [L(300, 120, 780)] }); dry();
    const c1 = (await lit())(450, 300);
    out.push(`guard empty knife scrapes back toward the ground: ${Math.abs(c1 - c0) > 6 ? 'ok' : 'FAIL'} (lightness ${c0.toFixed(0)} -> ${c1.toFixed(0)})`);
    return out;
  },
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
