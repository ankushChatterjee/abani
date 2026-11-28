/** Synchronous validation of paint requests, with messages an AI client can act on. */
import type { PaintRequest, StrokePoint } from '../../shared/protocol';
import { BRUSHES, BRUSH_IDS, type BrushParams } from './brushes';
import { parseHex, type RGB } from './pigment';

export const MAX_STROKES = 500;
export const MAX_POINTS = 5000;

export interface ValidPaint {
  brush: BrushParams;
  rgb: RGB;
  size: number;
  load: number;
  opacity: number;
  cleanBrush: boolean;
  strokes: StrokePoint[][];
}

const fail = (msg: string): never => {
  throw new Error(msg);
};

function unit(name: string, v: unknown, def: number): number {
  if (v === undefined || v === null) return def;
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`'${name}' must be a number between 0 and 1 (got ${JSON.stringify(v)}).`);
  if ((v as number) < 0 || (v as number) > 1) fail(`'${name}' must be between 0 and 1 (got ${v}).`);
  return v as number;
}

export function validatePaint(req: PaintRequest, W: number, H: number): ValidPaint {
  if (!req || typeof req !== 'object') fail('paint request must be an object with brush, color and strokes.');
  const brush = BRUSHES[req.brush as keyof typeof BRUSHES];
  if (!brush) fail(`Unknown brush ${JSON.stringify(req.brush)}. Valid brushes: ${BRUSH_IDS.join(', ')}.`);
  const isBlender = brush.info.id === 'blender';
  let rgb: RGB = [0.5, 0.5, 0.5];
  if (!isBlender || req.color !== undefined) {
    const c = typeof req.color === 'string' ? parseHex(req.color) : null;
    if (!c) {
      if (!isBlender) fail(`Invalid color ${JSON.stringify(req.color)}: use a hex string like '#1f4e9a'.`);
    } else rgb = c;
  }
  const info = brush.info;
  let size = info.defaultSize;
  if (req.size !== undefined && req.size !== null) {
    if (typeof req.size !== 'number' || !Number.isFinite(req.size)) fail(`'size' must be a number of pixels (got ${JSON.stringify(req.size)}).`);
    size = Math.min(info.maxSize, Math.max(info.minSize, req.size));
  }
  const load = unit('load', req.load, 0.7);
  const opacity = unit('opacity', req.opacity, 1);
  if (req.cleanBrush !== undefined && typeof req.cleanBrush !== 'boolean') fail(`'cleanBrush' must be true or false.`);
  const strokes = req.strokes;
  if (!Array.isArray(strokes) || strokes.length === 0) {
    fail(`'strokes' must be a non-empty array of strokes; each stroke is an array of [x, y] or [x, y, pressure] points.`);
  }
  if (strokes.length > MAX_STROKES) fail(`Too many strokes in one call (${strokes.length}); send at most ${MAX_STROKES} per call.`);
  const pad = size;
  strokes.forEach((s, i) => {
    if (!Array.isArray(s) || s.length === 0) fail(`Stroke ${i} is empty; give it at least one [x, y] point.`);
    if (s.length > MAX_POINTS) fail(`Stroke ${i} has ${s.length} points; at most ${MAX_POINTS} are allowed (the engine smooths, so fewer points are fine).`);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    s.forEach((p, j) => {
      if (!Array.isArray(p) || (p.length !== 2 && p.length !== 3)) {
        fail(`Stroke ${i}, point ${j} must be [x, y] or [x, y, pressure] (got ${JSON.stringify(p)}).`);
      }
      for (let k = 0; k < p.length; k++) {
        if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) {
          fail(`Stroke ${i}, point ${j} has a non-finite value ${String(p[k])}; coordinates must be finite numbers.`);
        }
      }
      if (p.length === 3 && (p[2]! < 0 || p[2]! > 1)) fail(`Stroke ${i}, point ${j}: pressure must be between 0 and 1 (got ${p[2]}).`);
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    });
    if (x1 < -pad || y1 < -pad || x0 > W + pad || y0 > H + pad) {
      fail(`Stroke ${i} lies entirely outside the ${W}x${H} canvas (x ${x0}..${x1}, y ${y0}..${y1}); coordinates are canvas pixels with origin top-left.`);
    }
  });
  return { brush, rgb, size, load, opacity, cleanBrush: req.cleanBrush !== false, strokes };
}
