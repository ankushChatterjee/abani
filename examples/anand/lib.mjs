// Helpers for the Anand portrait. Geometry is authored in the reference photo's coordinates
// (500 x 540) and scaled to the canvas.
import { callTool } from '../../scripts/mcp-client.mjs';

export const S = 2.4;
export const W = 1200, H = 1296;

export const call = async (name, args = {}) => {
  const r = await callTool(name, args);
  const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
  if (r.isError) throw new Error(`${name}: ${text}`);
  return text;
};

let seed = 11;
export const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
export const jit = (a) => (rnd() - 0.5) * 2 * a;
export const lerp = (a, b, t) => a + (b - a) * t;

/** image coords → canvas stroke point */
export const P = (x, y, p) => (p === undefined ? [x * S, y * S] : [x * S, y * S, p]);
/** stroke from image-coordinate points [[x,y,p?],...] */
export const st = (pts) => pts.map(([x, y, p]) => P(x, y, p));

export const hexLerp = (a, b, t) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(lerp(v, pb[i], t)).toString(16).padStart(2, '0')).join('');
};

export const inPoly = (poly, x, y) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** Scanline fill of a polygon (image coords) with strokes at `angleDeg`; sizePx is the canvas brush size. */
export const fillPoly = (poly, sizePx, { angleDeg = 0, overlap = 0.45, wob = 1.2, pressure = 0.8 } = {}) => {
  const a = (angleDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const rot = ([x, y]) => [x * ca + y * sa, -x * sa + y * ca];
  const unrot = ([x, y]) => [x * ca - y * sa, x * sa + y * ca];
  const rp = poly.map(rot);
  const ys = rp.map((p) => p[1]);
  const step = (sizePx * overlap) / S, inset = (sizePx * 0.3) / S;
  const strokes = [];
  for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step) {
    const xs = [];
    for (let i = 0, j = rp.length - 1; i < rp.length; j = i++) {
      const [xi, yi] = rp[i], [xj, yj] = rp[j];
      if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let x0 = xs[k] + inset, x1 = xs[k + 1] - inset;
      if (x1 <= x0) { x0 = x1 = (xs[k] + xs[k + 1]) / 2; }
      const pts = x1 - x0 < 2
        ? [[x0, y]]
        : [[x0, y + jit(wob)], [lerp(x0, x1, 0.5), y + jit(wob)], [x1, y + jit(wob)]];
      const s = pts.map((p) => { const [ux, uy] = unrot(p); return P(ux, uy, pressure + jit(0.1)); });
      strokes.push(rnd() < 0.5 ? s : s.reverse());
    }
  }
  return strokes;
};

export const arc = (cx, cy, r, a0, a1, n = 5, p = 0.8) => {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = lerp(a0, a1, i / n);
    pts.push(P(cx + Math.cos(a) * r + jit(0.6), cy + Math.sin(a) * r + jit(0.6), p + jit(0.08)));
  }
  return pts;
};

export const paint = async (brush, color, size, strokes, extra = {}) => {
  // the app rejects strokes that never touch the canvas
  strokes = strokes.filter((s) => s.some(([x, y]) => x >= 0 && x <= W && y >= 0 && y <= H));
  if (!strokes.length) return;
  for (let i = 0; i < strokes.length; i += 300) {
    await call('paint', { brush, color, size, strokes: strokes.slice(i, i + 300), ...extra });
  }
};

export const view = async (file, region) => {
  const r = await callTool('view_canvas', { max_edge: 1400, ...(region ? { region } : {}) });
  const img = (r.content || []).find((c) => c.type === 'image');
  if (img && file) (await import('node:fs')).writeFileSync(file, Buffer.from(img.data, 'base64'));
};

// Shared anatomy (photo coordinates)
export const HEAD = [232, 140]; // centre of the mind: ripples radiate from here
