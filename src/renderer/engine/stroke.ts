/**
 * Stroke geometry: centripetal Catmull–Rom through the control points, arc-length resampling into dabs.
 * Output goes into a growable Float32Array that is reused between strokes (no per-frame garbage).
 */
import type { StrokePoint } from '../../shared/protocol';
import type { BrushParams } from './brushes';

/** Floats per dab; also the per-instance vertex layout of the deposit pass. */
export const DAB_STRIDE = 16;
export const D_X = 0, D_Y = 1, D_TX = 2, D_TY = 3, D_R = 4, D_P = 5, D_U = 6, D_ROW = 7, D_ALPHA = 8, D_THICK = 9, D_LOAD = 10, D_FRAC = 11, D_END = 12, D_START = 13, D_ROT = 14;

export const DEFAULT_PRESSURE = 0.7;

export class DabList {
  data = new Float32Array(DAB_STRIDE * 4096);
  count = 0;
  /** Arc length of the whole stroke (px); dabs are sorted by D_U. */
  length = 0;
  bx0 = 0; by0 = 0; bx1 = 0; by1 = 0;
  maxRadius = 0;
  /** true when the stroke is a single press (dab). */
  press = false;

  reset() {
    this.count = 0;
    this.length = 0;
    this.bx0 = this.by0 = Infinity;
    this.bx1 = this.by1 = -Infinity;
    this.maxRadius = 0;
    this.press = false;
  }

  push(x: number, y: number, tx: number, ty: number, r: number, p: number, u: number, alpha: number, thick: number, load: number, frac: number, end = 0, start = 0, rot = 0) {
    if ((this.count + 1) * DAB_STRIDE > this.data.length) {
      const n = new Float32Array(this.data.length * 2);
      n.set(this.data);
      this.data = n;
    }
    const o = this.count * DAB_STRIDE, d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = tx; d[o + 3] = ty; d[o + 4] = r; d[o + 5] = p;
    d[o + 6] = u; d[o + 7] = 0; d[o + 8] = alpha; d[o + 9] = thick; d[o + 10] = load; d[o + 11] = frac; d[o + 12] = end; d[o + 13] = start; d[o + 14] = rot; d[o + 15] = 0;
    this.count++;
    if (x - r < this.bx0) this.bx0 = x - r;
    if (y - r < this.by0) this.by0 = y - r;
    if (x + r > this.bx1) this.bx1 = x + r;
    if (y + r > this.by1) this.by1 = y + r;
    if (r > this.maxRadius) this.maxRadius = r;
  }
}

// Dense polyline scratch (reused).
let dx = new Float64Array(1024), dy = new Float64Array(1024), dp = new Float64Array(1024), dl = new Float64Array(1024);
let dn = 0;

function densePush(x: number, y: number, p: number) {
  if (dn >= dx.length) {
    const g = (a: Float64Array) => { const n = new Float64Array(a.length * 2); n.set(a); return n; };
    dx = g(dx); dy = g(dy); dp = g(dp); dl = g(dl);
  }
  if (dn > 0) {
    const l = Math.hypot(x - dx[dn - 1], y - dy[dn - 1]);
    if (l < 1e-4) return;
    dl[dn] = dl[dn - 1] + l;
  } else dl[0] = 0;
  dx[dn] = x; dy[dn] = y; dp[dn] = p; dn++;
}

/** Centripetal Catmull–Rom (alpha 0.5), Barry–Goldman evaluation. */
function crSegment(pts: number[][], i: number) {
  const n = pts.length;
  const P = (k: number) => {
    if (k < 0) return [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1], pts[0][2]];
    if (k >= n) return [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1], pts[n - 1][2]];
    return pts[k];
  };
  const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
  const kd = (a: number[], b: number[]) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const t0 = 0, t1 = kd(p0, p1), t2 = t1 + kd(p1, p2), t3 = t2 + kd(p2, p3);
  const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const steps = Math.min(96, Math.max(3, Math.ceil(segLen / 2.5)));
  for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
    const t = t1 + ((t2 - t1) * s) / steps;
    const L = (a: number[], b: number[], ta: number, tb: number, k: number) => a[k] + ((b[k] - a[k]) * (t - ta)) / (tb - ta);
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const a1 = L(p0, p1, t0, t1, k), a2 = L(p1, p2, t1, t2, k), a3 = L(p2, p3, t2, t3, k);
      const b1 = a1 + ((a2 - a1) * (t - t0)) / (t2 - t0);
      const b2 = a2 + ((a3 - a2) * (t - t1)) / (t3 - t1);
      out[k] = b1 + ((b2 - b1) * (t - t1)) / (t2 - t1);
    }
    // pressure interpolates linearly per segment (CR can overshoot 0..1)
    out[2] = p1[2] + (p2[2] - p1[2]) * (s / steps);
    densePush(out[0], out[1], out[2]);
  }
}

function hash(v: number) {
  const s = Math.sin(v * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Index i such that dl[i] <= u < dl[i+1], walking from a hint. */
function seek(u: number, hint: number) {
  let i = hint;
  while (i < dn - 2 && dl[i + 1] <= u) i++;
  while (i > 0 && dl[i] > u) i--;
  return i;
}

/**
 * Builds the dab list for one stroke.
 * size = brush diameter px at pressure 0.7; load 0..1.
 */
export function buildStroke(
  out: DabList,
  pts: StrokePoint[],
  brush: BrushParams,
  size: number,
  load: number,
) {
  out.reset();
  const P: number[][] = [];
  for (const p of pts) {
    const pr = p.length > 2 ? (p[2] as number) : DEFAULT_PRESSURE;
    const last = P[P.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.05) { last[2] = Math.max(last[2], pr); continue; }
    P.push([p[0], p[1], pr]);
  }
  const fSize = (p: number) => {
    const f = (q: number) => brush.minSizeP + (1 - brush.minSizeP) * Math.pow(Math.max(q, 0), brush.sizeP);
    return Math.min(1.3, f(p) / f(DEFAULT_PRESSURE));
  };
  const fFlow = (p: number) => Math.min(1.25, Math.pow(Math.max(p, 0.02) / DEFAULT_PRESSURE, brush.flowP));
  const A = brush.coverage, Tk = brush.kind === 'water' ? 1 : brush.thick;
  const runPx = brush.run > 0 ? size / brush.run : Infinity;

  if (P.length === 1) {
    // A press: stack stamps in place so coverage builds like a stroke would.
    const [x, y, p] = P[0];
    const r = Math.max(0.35, (size * fSize(p)) / 2);
    const n = Math.min(40, Math.max(4, Math.round(1 / brush.spacing)));
    const a = (1 - Math.pow(1 - A, 1 / n)) * fFlow(p);
    for (let i = 0; i < n; i++) {
      // a press wiggles a little, so the blob is irregular rather than a stamped disc
      const ang = i * 2.4, j = r * 0.1 * Math.min(1, (i * 3) / n);
      out.push(x + Math.cos(ang) * j, y + Math.sin(ang) * j, Math.cos(0.12 * Math.sin(i * 1.7)), Math.sin(0.12 * Math.sin(i * 1.7)), r, p, i * 0.5 + 3, a, (Tk / n) * fFlow(p), load, 1 / n);
    }
    out.length = n * 0.5 + 3;
    out.press = true;
    return;
  }

  dn = 0;
  for (let i = 0; i < P.length - 1; i++) crSegment(P, i);
  if (dn < 2) return buildStroke(out, [[P[0][0], P[0][1], P[0][2]]], brush, size, load);
  const L = dl[dn - 1];
  out.length = L;
  // Tapers in px, never more than ~40% of the stroke each.
  const tin = Math.min(brush.taperIn * size, L * 0.35);
  const tout = Math.min(brush.taperOut * size, L * 0.45);
  const minPx = Math.max(0.4, size * 0.02);
  // Lift-off / touch-down zones: where bristles leave (or meet) the canvas one by one.
  const te = Math.min(L * 0.3, Math.max(tout * 0.5, 0.4 * size));
  const ts = Math.min(L * 0.25, 0.35 * size);

  let u = 0, hint = 0;
  // Smoothed tangent: chord over ~one radius, so flat brushes don't twist on jittery input.
  let ptx = 1, pty = 0;
  while (u <= L) {
    hint = seek(u, hint);
    const i = hint;
    const seg = dl[i + 1] - dl[i] || 1;
    const f = Math.min(1, Math.max(0, (u - dl[i]) / seg));
    const x = dx[i] + (dx[i + 1] - dx[i]) * f;
    const y = dy[i] + (dy[i + 1] - dy[i]) * f;
    const p = dp[i] + (dp[i + 1] - dp[i]) * f;
    const taper = (tin > 0 ? 0.25 + 0.75 * smoothstep(0, tin, u) : 1) * (tout > 0 ? 0.2 + 0.8 * smoothstep(L, L - tout, u) : 1);
    const diam = Math.max(0.7, size * fSize(p) * (1 - brush.taperW + brush.taperW * taper));
    const r = diam / 2;
    const h = Math.max(1, r * 0.8);
    const ia = seek(Math.max(0, u - h), i), ib = seek(Math.min(L, u + h), i);
    let tx = dx[Math.min(dn - 1, ib + 1)] - dx[ia], ty = dy[Math.min(dn - 1, ib + 1)] - dy[ia];
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-6) { tx /= tl; ty /= tl; ptx = tx; pty = ty; } else { tx = ptx; ty = pty; }
    const sp = Math.max(minPx, brush.spacing * diam);
    const frac = Math.min(1, sp / diam);
    // a pixel is crossed by (footprint length along the stroke / spacing) dabs
    const cov = Math.min(1, sp / Math.max(diam * brush.aspect, 1.2));
    const flow = fFlow(p) * (1 - brush.fade + brush.fade * taper);
    const alpha = (1 - Math.pow(1 - A, cov)) * flow;
    const thick = Tk * cov * flow;
    const ld = load * Math.exp(-u / runPx);
    const end = te > 0 ? Math.min(1, Math.max(0, (u - (L - te)) / te)) : 0;
    const start = ts > 0 ? Math.min(1, Math.max(0, 1 - u / ts)) : 0;
    let px = x, py = y, rot = 0;
    if (brush.scatter > 0 || brush.rotRandom > 0) {
      // deterministic per stroke position, so replays (undo/redo, re-render) match
      const h1 = hash(u * 0.731 + x * 0.013), h2 = hash(u * 1.913 + y * 0.017 + 7.0);
      const off = (h1 - 0.5) * 2 * brush.scatter * r;
      px -= ty * off; py += tx * off;
      rot = (h2 - 0.5) * 2 * Math.PI * brush.rotRandom;
    }
    out.push(px, py, tx, ty, r, p, u, alpha, thick, ld, frac, end, start, rot);
    if (u >= L) break;
    u = Math.min(L, u + sp);
  }
}
