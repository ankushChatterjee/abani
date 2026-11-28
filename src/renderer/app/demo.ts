/**
 * ?demo=1 — a small scripted painting run through the same command path the server uses, so the
 * whole UI (feed, palette, cursor, recording pauses) can be exercised without a server or an agent.
 */
import type { CommandMap, CommandName, PaintRequest, StrokePoint } from '../../shared/protocol';
import type { PaintEngine } from '../engine/api';
import type { Studio } from './studio';

let seed = 7;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const jit = (a: number) => (rnd() - 0.5) * 2 * a;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Horizontal sweeping strokes filling a band. */
function sweeps(x0: number, x1: number, y0: number, y1: number, rows: number, wobble = 10, p = 0.7): StrokePoint[][] {
  const out: StrokePoint[][] = [];
  for (let i = 0; i < rows; i++) {
    const y = y0 + ((y1 - y0) * (i + 0.5)) / rows;
    const pts: StrokePoint[] = [];
    const n = 5;
    const ltr = i % 2 === 0;
    for (let k = 0; k <= n; k++) {
      const t = ltr ? k / n : 1 - k / n;
      pts.push([x0 + (x1 - x0) * t + jit(12), y + jit(wobble), Math.max(0.15, Math.min(1, p + jit(0.2)))]);
    }
    out.push(pts);
  }
  return out;
}

function ridge(x0: number, x1: number, y: number, amp: number, n: number): StrokePoint[] {
  const pts: StrokePoint[] = [];
  for (let k = 0; k <= n; k++) pts.push([x0 + ((x1 - x0) * k) / n, y - Math.abs(Math.sin(k * 1.3 + 0.4)) * amp + jit(amp * 0.25), 0.8]);
  return pts;
}

function trees(cx: number, base: number, count: number, spread: number, height: number): StrokePoint[][] {
  const out: StrokePoint[][] = [];
  for (let i = 0; i < count; i++) {
    const x = cx + jit(spread);
    const hgt = height * (0.6 + rnd() * 0.6);
    out.push([
      [x + jit(6), base, 0.9],
      [x + jit(10), base - hgt * 0.5, 0.7],
      [x + jit(4), base - hgt, 0.25],
    ]);
  }
  return out;
}

type Step = { cmd: CommandName; params: unknown; think?: number };

function script(): Step[] {
  const W = 1536;
  const paint = (p: PaintRequest, think = 900): Step => ({ cmd: 'paint', params: p, think });
  return [
    { cmd: 'new_canvas', params: { width: W, height: 1152, surface: 'cold_press', ground: '#f3eee3', title: 'Evening over the estuary' }, think: 1600 },
    paint({ brush: 'wash', color: '#a9bccb', size: 150, opacity: 0.8, strokes: sweeps(-40, W + 40, 40, 420, 5, 16), note: 'Laying in the sky with a loose, wet wash' }, 400),
    paint({ brush: 'wash', color: '#e9bf93', size: 130, opacity: 0.75, strokes: sweeps(-40, W + 40, 420, 610, 3, 10) }, 1800),
    paint({ brush: 'watercolor_round', color: '#f3d27c', size: 54, strokes: [[[1050, 470]], [[1062, 462]], [[1040, 478]]], note: 'A low sun, just above the haze' }, 1500),
    paint({ brush: 'flat', color: '#7d8794', size: 46, opacity: 0.85, strokes: [ridge(-20, 820, 640, 60, 9), ridge(700, W + 20, 650, 38, 8)], note: 'Distant hills, cool and flat' }, 1200),
    paint({ brush: 'wash', color: '#8097a8', size: 140, opacity: 0.8, strokes: sweeps(-40, W + 40, 680, 1140, 5, 8), note: 'The water mirrors the sky, a shade deeper' }, 2200),
    paint({ brush: 'dry_brush', color: '#f6dfae', size: 40, strokes: Array.from({ length: 7 }, (_, i) => [[990 + jit(30), 700 + i * 34, 0.6], [1110 + jit(30), 702 + i * 34, 0.4]] as StrokePoint[]), note: 'Broken light on the water under the sun' }, 1400),
    paint({ brush: 'filbert', color: '#4c5b3f', size: 60, strokes: [[[-20, 760], [200, 720], [430, 742], [560, 790]], [[-20, 820], [240, 790], [520, 820]], [[-20, 880], [300, 850], [460, 880]]], note: 'A spit of land on the left' }, 1000),
    paint({ brush: 'fan', color: '#2f3b2b', size: 46, strokes: trees(220, 760, 9, 170, 210) }, 1600),
    { cmd: 'mix', params: { colors: [{ color: '#2f3b2b', parts: 2 }, { color: '#e9bf93', parts: 1 }] }, think: 600 },
    paint({ brush: 'round', color: '#6f6a52', size: 14, strokes: trees(120, 770, 6, 140, 120), note: 'Warmer greys between the trees' }, 1800),
    { cmd: 'snapshot', params: { maxEdge: 768 }, think: 2000 },
    { cmd: 'dry', params: {}, think: 900 },
    paint({ brush: 'ink', color: '#1f1d1b', size: 4, strokes: [[[870, 905], [930, 912], [990, 905]], [[928, 908], [930, 846, 0.4]], [[930, 850], [962, 892, 0.3]]], note: 'A small boat to give it scale' }, 1000),
    paint({ brush: 'blender', color: '#000000', size: 60, strokes: sweeps(600, 1300, 640, 700, 2, 4) }, 900),
    { cmd: 'undo', params: { steps: 1 }, think: 1400 },
    paint({ brush: 'palette_knife', color: '#f8f1e2', size: 30, strokes: [[[1010, 930], [1080, 932]], [[1040, 980], [1130, 978]], [[960, 1030], [1020, 1032]]], note: 'Knife highlights where the light catches the ripples' }, 1400),
    paint({ brush: 'charcoal', color: '#3a3532', size: 6, strokes: [[[1380, 1090, 0.5], [1395, 1070], [1410, 1092], [1426, 1072], [1440, 1094, 0.3]]] }, 400),
  ];
}

export async function runDemo(studio: Studio, engine: PaintEngine): Promise<void> {
  await sleep(1400);
  for (const step of script()) {
    const res = await studio.run(step.cmd, step.params as CommandMap[typeof step.cmd]['params']);
    if (!res.ok) console.warn('[demo]', step.cmd, res.error);
    if (step.cmd === 'paint') await engine.whenIdle();
    await sleep(step.think ?? 800);
  }
}
