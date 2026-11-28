// Finishing passes for the Wonderboy tribute: examples/paint-from-reference.mjs with thinner, smaller layers.
// Paint a reference image the way a painter works from a sitter: tone the canvas, then repeatedly
// LOOK at the canvas, compare it with the subject, and lay strokes where they differ — big brushes
// first, small ones last, most care spent on the focal areas. Colours are observed from the subject,
// grouped into a mixed palette per pass, and strokes follow the forms (perpendicular to the tonal
// gradient). After Hertzmann, "Painterly Rendering with Curved Brush Strokes of Multiple Sizes" (1998),
// driven through the app's MCP tools with real canvas feedback.
//
//   node examples/paint-from-reference.mjs <image> [--title "..."] [--layers 1-6] [--new] [--out dir]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callTool } from '../../scripts/mcp-client.mjs';

// ───────────── args ─────────────
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);
const IMAGE = argv[0];
const TITLE = opt('title', 'Study from life');
const OUT = opt('out', fs.mkdtempSync(path.join(os.tmpdir(), 'abani-')));
const [L0, L1] = opt('layers', '1-7').split('-').map(Number);
const SCALE = Number(opt('scale', 2.4));
const GROUND = opt('ground', '#857c70');
fs.mkdirSync(OUT, { recursive: true });

// Focal areas in reference-image fractions: [cx, cy, rx, ry, weight]. Weight > 0 means "care more here".
const FOCUS = JSON.parse(opt('focus', '[[0.456,0.26,0.2,0.215,1],[0.38,0.5,0.25,0.13,0.7],[0.27,0.95,0.3,0.1,0.5]]'));

// ───────────── MCP helpers ─────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (name, args = {}, { retry = false } = {}) => {
  for (;;) {
    try {
      const r = await callTool(name, args);
      const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
      if (r.isError) {
        if (retry && /timed? ?out/i.test(text)) { await sleep(3000); continue; }
        throw new Error(`${name}: ${text}`);
      }
      return r;
    } catch (e) {
      if (!retry || /^\w+: /.test(e.message)) throw e;
      await sleep(3000); // long waits for the paint queue to drain can outlive one HTTP request
    }
  }
};

// ───────────── images ─────────────
const parseBmp = (b) => {
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), hRaw = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const h = Math.abs(hRaw), topDown = hRaw < 0, bytes = bpp / 8, row = Math.floor((bpp * w + 31) / 32) * 4;
  const r = new Float32Array(w * h), g = new Float32Array(w * h), bl = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = topDown ? y : h - 1 - y;
    for (let x = 0; x < w; x++) {
      const o = off + sy * row + x * bytes, i = y * w + x;
      bl[i] = b[o]; g[i] = b[o + 1]; r[i] = b[o + 2];
    }
  }
  return { w, h, r, g, b: bl };
};
const loadImage = (file) => {
  const bmp = path.join(OUT, `_${path.basename(file)}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', file, '--out', bmp], { stdio: 'ignore' });
  return parseBmp(fs.readFileSync(bmp));
};
const resize = (img, W, H) => {
  const out = { w: W, h: H, r: new Float32Array(W * H), g: new Float32Array(W * H), b: new Float32Array(W * H) };
  for (let y = 0; y < H; y++) {
    const fy = Math.min(img.h - 1.001, Math.max(0, ((y + 0.5) * img.h) / H - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(img.w - 1.001, Math.max(0, ((x + 0.5) * img.w) / W - 0.5)), x0 = Math.floor(fx), tx = fx - x0;
      const i00 = y0 * img.w + x0, i01 = i00 + 1, i10 = i00 + img.w, i11 = i10 + 1, o = y * W + x;
      for (const c of ['r', 'g', 'b']) {
        const a = img[c];
        out[c][o] = (a[i00] * (1 - tx) + a[i01] * tx) * (1 - ty) + (a[i10] * (1 - tx) + a[i11] * tx) * ty;
      }
    }
  }
  return out;
};
const boxBlur1 = (src, w, h, rad) => {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h), n = rad * 2 + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0; const o = y * w;
    for (let x = -rad; x <= rad; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / n;
      acc += src[o + Math.min(w - 1, x + rad + 1)] - src[o + Math.max(0, x - rad)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -rad; y <= rad; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + rad + 1) * w + x] - tmp[Math.max(0, y - rad) * w + x];
    }
  }
  return dst;
};
const blur = (img, sigma) => {
  const rad = Math.max(1, Math.round(sigma * 0.9));
  const out = { w: img.w, h: img.h };
  for (const c of ['r', 'g', 'b']) out[c] = boxBlur1(boxBlur1(boxBlur1(img[c], img.w, img.h, rad), img.w, img.h, rad), img.w, img.h, rad);
  return out;
};
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

// ───────────── setup ─────────────
const src = loadImage(IMAGE);
const W = Math.round(src.w * SCALE), H = Math.round(src.h * SCALE);
const ref = resize(src, W, H);
// Optional silhouette mask (white = paint here): strokes start and stay inside it.
const MASKF = opt('mask', null);
const maskImg = MASKF ? resize(loadImage(MASKF), W, H).r : null;
const mAt = (x, y) => maskImg[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))] > 127;
const inMask = (x, y, R) => {
  if (!maskImg) return true;
  if (!mAt(x, y)) return false;
  const o = Math.min(R * 0.5, 14);
  if (o < 2) return true;
  return mAt(x + o, y) && mAt(x - o, y) && mAt(x, y + o) && mAt(x, y - o);
};

const focusAt = (x, y) => {
  let f = 0;
  for (const [cx, cy, rx, ry, wgt] of FOCUS) {
    const d = ((x / W - cx) / rx) ** 2 + ((y / H - cy) / ry) ** 2;
    if (d < 1) f = Math.max(f, wgt * Math.min(1, (1 - d) * 3));
  }
  return f;
};

const grabCanvas = async (tag) => {
  const r = await call('view_canvas', { max_edge: Math.min(1568, Math.max(W, H)) }, { retry: true });
  const img = r.content.find((c) => c.type === 'image');
  const file = path.join(OUT, `canvas-${tag}.jpg`);
  fs.writeFileSync(file, Buffer.from(img.data, 'base64'));
  const c = loadImage(file);
  return c.w === W && c.h === H ? c : resize(c, W, H);
};

// d: brush diameter px · T: error threshold (0..441) · tBg: threshold away from focal areas ·
// minFocus: only paint where focus ≥ this · k: palette size · cap: max strokes
const LAYERS = [
  { d: 62, brush: 'filbert', T: 14, k: 30, cap: 1500, maxLen: 6, minLen: 2, load: 0.5, what: 'Blocking in the two fighters, thinly' },
  { d: 32, brush: 'filbert', T: 12, k: 40, cap: 2500, maxLen: 7, minLen: 2, load: 0.45, what: 'Finding the masses: torso, thigh, shoulder' },
  { d: 16, brush: 'round', T: 11, k: 48, cap: 4000, maxLen: 7, minLen: 2, load: 0.4, what: 'Drawing with the brush: limbs, gloves, shorts' },
  { d: 18, brush: 'airbrush', T: 7, k: 56, cap: 6000, maxLen: 4, minLen: 2, load: 0.7, what: 'Soft thin colour: turning the muscle smoothly' },
  { d: 9, brush: 'round', T: 9, k: 56, cap: 6000, maxLen: 6, minLen: 2, load: 0.3, what: 'Thin small strokes: redrawing muscle, glove, cloth over the soft colour' },
  { d: 5, brush: 'round', T: 9, k: 56, cap: 8000, maxLen: 6, minLen: 2, load: 0.3, what: 'Crisp accents and edges' },
  { d: 3, brush: 'round', T: 8, k: 56, cap: 8000, maxLen: 5, minLen: 2, load: 0.3, what: 'The last touches: eyes, knuckles, tattoo, the point of impact' },
].map((L) => ({ tBg: L.T, minFocus: 0, ...L }));

let seed = 5;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

const kmeans = (cols, k) => {
  k = Math.min(k, cols.length);
  let cent = Array.from({ length: k }, (_, i) => cols[Math.floor(((i + 0.5) * cols.length) / k)].slice());
  const asg = new Int32Array(cols.length);
  for (let it = 0; it < 10; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    cols.forEach((c, i) => {
      let best = 0, bd = 1e18;
      for (let j = 0; j < k; j++) { const d = (c[0] - cent[j][0]) ** 2 + (c[1] - cent[j][1]) ** 2 + (c[2] - cent[j][2]) ** 2; if (d < bd) { bd = d; best = j; } }
      asg[i] = best; const s = sum[best]; s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++;
    });
    cent = cent.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  return { cent, asg };
};

// Colour calibration: what we asked for last pass vs. what actually appeared on the canvas.
let prevStrokes = [];
let pairs = [];
const correct = (t) => {
  if (pairs.length < 30) return t;
  const near = pairs.map((p) => [(p.m[0] - t[0]) ** 2 + (p.m[1] - t[1]) ** 2 + (p.m[2] - t[2]) ** 2, p]).sort((a, b) => a[0] - b[0]).slice(0, 15);
  const med = (c) => { const v = near.map(([, p]) => p.q[c] - p.m[c]).sort((a, b) => a - b); return Math.max(-40, Math.min(40, v[7])); };
  return [t[0] + med(0), t[1] + med(1), t[2] + med(2)].map((v) => Math.max(0, Math.min(255, v)));
};

const planLayer = (L, canvas) => {
  const R = L.d / 2, sigma = Math.max(1, L.d / 4);
  const rb = blur(ref, sigma), cb = blur(canvas, Math.max(1.5, sigma * 0.7));
  const flow = blur(ref, Math.max(4, sigma * 1.6)); // steadier direction field for flat areas
  const lum = (im, i) => 0.3 * im.r[i] + 0.59 * im.g[i] + 0.11 * im.b[i];
  const at = (x, y) => Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
  const grad = (im, x, y) => {
    const s = Math.max(1, Math.round(R * 0.5));
    return [lum(im, at(x + s, y)) - lum(im, at(x - s, y)), lum(im, at(x, y + s)) - lum(im, at(x, y - s))];
  };
  const dist = (i, c) => Math.hypot(rb.r[i] - c[0], rb.g[i] - c[1], rb.b[i] - c[2]);
  // measure how last pass's colours really came out
  const cm = blur(canvas, 2);
  pairs = prevStrokes.map((s) => { const i = at(s.x, s.y); return { q: s.q, m: [cm.r[i], cm.g[i], cm.b[i]] }; })
    .filter((p) => Math.hypot(p.q[0] - p.m[0], p.q[1] - p.m[1], p.q[2] - p.m[2]) < 70);
  if (pairs.length) console.log(`  calibration from ${pairs.length} observed strokes`);

  const step = Math.max(3, Math.round(R * (L.d > 100 ? 0.9 : 1)));
  const cands = [];
  for (let gy = 0; gy < H; gy += step) {
    for (let gx = 0; gx < W; gx += step) {
      let sum = 0, n = 0, best = -1, bi = 0;
      const sub = Math.max(1, Math.floor(step / 6));
      for (let y = gy; y < Math.min(H, gy + step); y += sub) for (let x = gx; x < Math.min(W, gx + step); x += sub) {
        const i = y * W + x, e = Math.hypot(rb.r[i] - cb.r[i], rb.g[i] - cb.g[i], rb.b[i] - cb.b[i]);
        if (!inMask(x, y, R)) continue; sum += e; n++; if (e > best) { best = e; bi = i; }
      }
      if (!n) continue;
      const x0 = bi % W, y0 = Math.floor(bi / W), f = focusAt(x0, y0);
      if (f < L.minFocus) continue;
      const T = L.tBg + (L.T - L.tBg) * Math.min(1, f * 1.5);
      const err = sum / n;
      if (err > T) cands.push({ x0, y0, err: err * (1 + f) });
    }
  }
  cands.sort((a, b) => b.err - a.err);
  const picked = cands.slice(0, L.cap);

  const strokes = [];
  for (const { x0, y0 } of picked) {
    const i0 = at(x0, y0), col = [rb.r[i0], rb.g[i0], rb.b[i0]];
    const pts = [[x0, y0]];
    let x = x0, y = y0, ldx = 0, ldy = 0;
    for (let i = 1; i <= L.maxLen; i++) {
      const idx = at(x, y);
      if (i > L.minLen && Math.hypot(rb.r[idx] - cb.r[idx], rb.g[idx] - cb.g[idx], rb.b[idx] - cb.b[idx]) < dist(idx, col)) break;
      let [gx, gy] = grad(rb, x, y);
      if (Math.hypot(gx, gy) < 2.5) [gx, gy] = grad(flow, x, y);
      let dx, dy;
      if (Math.hypot(gx, gy) < 0.6) {
        if (i > L.minLen) break;
        const a = ldx || ldy ? Math.atan2(ldy, ldx) : -0.5 + (rnd() - 0.5) * 0.9; // a relaxed diagonal hand
        dx = Math.cos(a); dy = Math.sin(a);
      } else {
        const m = Math.hypot(gx, gy); dx = -gy / m; dy = gx / m;
      }
      if (ldx * dx + ldy * dy < 0) { dx = -dx; dy = -dy; }
      dx = 0.65 * dx + 0.35 * ldx; dy = 0.65 * dy + 0.35 * ldy;
      const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      x += R * dx; y += R * dy;
      if (x < 0 || y < 0 || x > W - 1 || y > H - 1 || !inMask(x, y, R)) break;
      if (i > L.minLen && dist(at(x, y), col) > 60) break; // don't drag a colour across an edge
      ldx = dx; ldy = dy; pts.push([x, y]);
    }
    const n = pts.length;
    strokes.push({ col: correct(col), pts: pts.map(([px, py], j) => [Math.round(px * 10) / 10, Math.round(py * 10) / 10, n === 1 ? 0.75 : 0.55 + 0.3 * Math.sin((Math.PI * (j + 0.5)) / n)]) });
  }
  return strokes;
};

const paintLayer = async (L, idx, strokes) => {
  if (!strokes.length) return;
  const { cent, asg } = kmeans(strokes.map((s) => s.col), L.k);
  const groups = cent.map(() => []);
  strokes.forEach((s, i) => groups[asg[i]].push(s.pts));
  prevStrokes = strokes.map((s, i) => { const m = s.pts[Math.floor(s.pts.length / 2)]; return { x: m[0], y: m[1], q: cent[asg[i]] }; });
  const order = cent.map((c, j) => j).filter((j) => groups[j].length).sort((a, b) => (0.3 * cent[a][0] + 0.59 * cent[a][1] + 0.11 * cent[a][2]) - (0.3 * cent[b][0] + 0.59 * cent[b][1] + 0.11 * cent[b][2]));
  let first = true;
  for (const j of order) { // dark to light, as oil painters do
    const g = groups[j].sort((a, b) => (Math.floor(a[0][1] / 160) - Math.floor(b[0][1] / 160)) || a[0][0] - b[0][0]);
    for (let i = 0; i < g.length; i += 300) {
      await call('paint', {
        brush: L.brush, color: hex(...cent[j]), size: L.d, load: L.load, strokes: g.slice(i, i + 300),
        ...(first ? { note: `${L.what} — ${order.length} colours mixed for this pass` } : {}),
      }, { retry: true });
      first = false;
    }
  }
};

// ───────────── run ─────────────
if (flag('new')) {
  await call('new_canvas', { width: W, height: H, surface: 'linen', ground: GROUND, title: TITLE }, { retry: true });
}
for (let n = L0; n <= L1; n++) {
  const L = LAYERS[n - 1];
  await call('dry_canvas', {}, { retry: true });
  const canvas = await grabCanvas(`before-${n}`);
  const strokes = planLayer(L, canvas);
  console.log(`layer ${n}: ${L.brush} ${L.d}px — ${strokes.length} strokes`);
  await paintLayer(L, n, strokes);
}
await grabCanvas('final');
console.log(`done. views in ${OUT}`);
