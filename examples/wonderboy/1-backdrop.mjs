// Tribute to Stephen "Wonderboy" Thompson — stage 1: everything that is not a fighter.
// Outside the cage: a rising-sun halo behind the kicker, haloed sky in concentric strokes, ink-wash ridges.
// Inside: a bare canvas mat and a bare cage (no sponsor marks). Geometry is in reference-photo coords (1200x675).
import { callTool } from '../../scripts/mcp-client.mjs';

const S = 2048 / 1200;
const call = async (name, args = {}) => {
  for (;;) {
    const r = await callTool(name, args);
    const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
    if (r.isError && name !== 'paint' && /timed? ?out/i.test(text)) continue; // queue still draining
    if (r.isError) throw new Error(`${name}: ${text}`);
    return text;
  }
};
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const jit = (a) => (rnd() - 0.5) * 2 * a;
const lerp = (a, b, t) => a + (b - a) * t;
const hexLerp = (a, b, t) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(lerp(v, pb[i], t)).toString(16).padStart(2, '0')).join('');
};
const st = (pts) => pts.map(([x, y, p]) => (p === undefined ? [x * S, y * S] : [x * S, y * S, p]));
const paint = (brush, color, sizePx, strokes, extra = {}) =>
  strokes.length ? call('paint', { brush, color, size: sizePx, strokes: strokes.map(st), ...extra }) : null;

const horizon = (x) => (x < 480 ? lerp(322, 318, x / 480) : lerp(318, 350, (x - 480) / 720)); // far edge of the mat
const C = [415, 200], SUN = 150;

const stage = process.argv[2] || 'all';
const run = (name) => stage === 'all' || stage === name;

// ───────────── sky: concentric halo strokes around the sun ─────────────
if (run('sky')) {
  const ramp = [
    [150, '#f7cf5a'], [185, '#f2a93c'], [240, '#e2702f'], [320, '#b9383e'], [420, '#7a2c5c'], [540, '#40286a'], [700, '#1d1f52'], [1000, '#0f1233'],
  ];
  const colAt = (r) => {
    for (let i = 1; i < ramp.length; i++) if (r <= ramp[i][0]) return hexLerp(ramp[i - 1][1], ramp[i][1], (r - ramp[i - 1][0]) / (ramp[i][0] - ramp[i - 1][0]));
    return ramp[ramp.length - 1][1];
  };
  const bands = [];
  for (let r = 960; r >= 160; r -= 26) {
    const strokes = [];
    const arcLen = 150 + rnd() * 80; // photo px of arc per stroke
    const dA = arcLen / r;
    for (let a = -Math.PI + rnd() * dA; a < Math.PI; a += dA * 0.8) {
      const pts = [];
      const rr = r + jit(7);
      for (let k = 0; k <= 5; k++) {
        const t = a + (dA * k) / 5;
        const x = C[0] + rr * Math.cos(t), y = C[1] + rr * Math.sin(t);
        if (x < -40 || x > 1240 || y < -40 || y > horizon(Math.max(0, Math.min(1200, x))) + 14) { if (pts.length) break; else continue; }
        pts.push([x, y, 0.6 + 0.3 * Math.sin((Math.PI * (k + 0.5)) / 6)]);
      }
      if (pts.length >= 2) strokes.push(pts);
    }
    bands.push({ r, strokes });
  }
  let first = true;
  for (const b of bands) {
    await paint('flat', colAt(b.r + jit(14)), 96, b.strokes, { load: 0.9, ...(first ? { note: 'Beyond the cage: a sky that turns around him' } : {}) });
    first = false;
  }
  // broken second pass, smaller, colour shifted — lets the halos shimmer
  for (let r = 930; r >= 175; r -= 44) {
    const strokes = [];
    const dA = 90 / r;
    for (let a = -Math.PI + rnd() * dA; a < Math.PI; a += dA * (1.3 + rnd())) {
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const t = a + (dA * k) / 4;
        const x = C[0] + r * Math.cos(t), y = C[1] + r * Math.sin(t);
        if (x < -20 || x > 1220 || y < -20 || y > horizon(Math.max(0, Math.min(1200, x)))) { if (pts.length) break; else continue; }
        pts.push([x, y, 0.5 + 0.3 * Math.sin((Math.PI * (k + 0.5)) / 5)]);
      }
      if (pts.length >= 2) strokes.push(pts);
    }
    await paint('filbert', hexLerp(colAt(r - 40), '#ffe9a8', r < 330 ? 0.25 : 0.08), 40, strokes, { load: 0.6, opacity: 0.8 });
  }
}

// ───────────── the sun ─────────────
if (run('sun')) {
  await call('dry_canvas');
  const ring = (r0, r1, step, col, size, note) => {
    const strokes = [];
    for (let r = r1; r >= r0; r -= step) {
      const dA = 110 / Math.max(30, r);
      for (let a = rnd() * dA; a < Math.PI * 2 + 0.01; a += dA * 0.8) {
        const pts = [];
        for (let k = 0; k <= 4; k++) { const t = a + (dA * k) / 4; pts.push([C[0] + r * Math.cos(t), C[1] + r * Math.sin(t), 0.75]); }
        strokes.push(pts);
      }
    }
    return paint('filbert', col, size, strokes, { load: 0.95, ...(note ? { note } : {}) });
  };
  await ring(4, SUN - 14, 20, '#c9281c', 60, 'A rising sun behind the kicker — the karate he brought to the cage');
  await ring(SUN - 12, SUN - 6, 10, '#d93a1e', 34);
  await ring(20, 90, 34, '#de4a22', 50); // warmer heart, blends wet
  // gold rim
  const rim = [];
  for (let a = 0; a < Math.PI * 2; a += 0.5) {
    const pts = [];
    for (let k = 0; k <= 5; k++) { const t = a + (0.55 * k) / 5; pts.push([C[0] + (SUN + 1) * Math.cos(t), C[1] + (SUN + 1) * Math.sin(t), 0.55 + jit(0.15)]); }
    rim.push(pts);
  }
  await paint('round', '#ffe08a', 12, rim, { load: 0.9 });
  // rays: knife-laid gold spokes, long and short alternating
  await call('dry_canvas');
  const rays = [];
  const N = 28;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.04;
    const r0 = SUN + 16, r1 = SUN + (i % 2 ? 110 : 250) + jit(20);
    const pts = [];
    for (let k = 0; k <= 3; k++) {
      const r = lerp(r0, r1, k / 3);
      const x = C[0] + r * Math.cos(a), y = C[1] + r * Math.sin(a);
      if (y > horizon(Math.max(0, Math.min(1200, x))) - 4) break;
      pts.push([x, y, lerp(0.85, 0.15, k / 3)]);
    }
    if (pts.length >= 2) rays.push(pts);
  }
  await paint('palette_knife', '#f6c64f', 26, rays, { load: 0.5, opacity: 0.55, note: 'Rays laid with the knife' });
}

// ───────────── ink-wash ridges ─────────────
if (run('ridges')) {
  await call('dry_canvas');
  const ridge = (pts, col, size, opacity, note) => {
    // pts: ridge line [x,y]; fill down to the horizon with strokes that follow the slope
    const strokes = [];
    const yAt = (x) => { for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0])); return pts[pts.length - 1][1]; };
    const step = (size / S) * 0.5;
    for (let d = 0; d < 110; d += step) {
      let cur = [];
      for (let x = pts[0][0]; x <= pts[pts.length - 1][0]; x += 26) {
        const y = yAt(x) + d + jit(1.5);
        if (y > horizon(Math.max(0, Math.min(1200, x))) + 4) { if (cur.length >= 2) strokes.push(cur); cur = []; continue; }
        cur.push([x, y, 0.75]);
        if (cur.length >= 7) { strokes.push(cur); cur = [[x, y, 0.75]]; }
      }
      if (cur.length >= 2) strokes.push(cur);
    }
    return paint('filbert', col, size, strokes, { load: 0.85, opacity, ...(note ? { note } : {}) });
  };
  await ridge([[-10, 268], [60, 250], [120, 262], [185, 240], [250, 268], [300, 285], [360, 300], [420, 322]], '#4b3566', 30, 0.9, 'Far ridges, in the manner of ink wash');
  await ridge([[610, 322], [680, 296], [740, 276], [800, 250], [850, 262], [905, 236], [960, 256], [1020, 244], [1090, 262], [1150, 250], [1210, 262]], '#3b2c5e', 30, 0.9);
  await ridge([[-10, 296], [70, 282], [130, 292], [200, 300], [260, 322]], '#1b1a33', 26, 1);
  await ridge([[760, 335], [830, 300], [890, 286], [950, 296], [1010, 280], [1080, 292], [1140, 282], [1210, 290]], '#17172e', 26, 1);
  // mist where the ridges meet the cage wall
  const mist = [];
  for (let x = -20; x < 1220; x += 150) mist.push([[x, horizon(Math.max(0, Math.min(1200, x))) - 14 + jit(4), 0.6], [x + 170, horizon(Math.max(0, Math.min(1200, x + 170))) - 14 + jit(4), 0.6]]);
  await paint('airbrush', '#e8a26a', 70, mist, { opacity: 0.22 });
}

// ───────────── mat ─────────────
if (run('mat')) {
  await call('dry_canvas');
  const rows = [];
  for (let y = 322; y < 700; y += 26) rows.push(y);
  const cols = ['#a6c6ce', '#b3d1d7', '#9cbec8', '#aecdd3', '#a2c3cc', '#bad6db'];
  const groups = cols.map(() => []);
  for (const y0 of rows) {
    for (let x = -30 + jit(40); x < 1230; x += 170 + jit(40)) {
      const depth = (y0 - 322) / 353; // 0 far → 1 near
      const tilt = lerp(0.03, -0.05, x / 1200) + jit(0.02);
      const pts = [];
      for (let k = 0; k <= 3; k++) {
        const xx = x + k * 70, yy = y0 + (xx - x) * tilt + jit(3);
        if (yy < horizon(Math.max(0, Math.min(1200, xx))) + 6) continue;
        pts.push([xx, yy, 0.8]);
      }
      if (pts.length >= 2) groups[Math.floor(rnd() * cols.length * (0.6 + 0.4 * depth)) % cols.length].push(pts);
    }
  }
  let first = true;
  for (let i = 0; i < cols.length; i++) { await paint('flat', cols[i], 110, groups[i], { load: 0.95, ...(first ? { note: 'The canvas, bare — no sponsors here' } : {}) }); first = false; }
  // far strip a little greyer and darker (falls away from the lights), warm bounce from the sun near the kicker
  await paint('airbrush', '#7d9aa8', 90, [[[0, 336, 0.6], [480, 332, 0.6], [1200, 364, 0.6]]], { opacity: 0.35 });
  await paint('airbrush', '#f0c890', 220, [[[300, 400, 0.5], [520, 395, 0.5]]], { opacity: 0.12 });
  await paint('blender', '#000000', 120, [[[0, 420], [600, 430], [1200, 440]], [[0, 520], [600, 510], [1200, 540]], [[0, 620], [600, 610], [1200, 640]]]);
  await call('dry_canvas');
  // octagon line
  await paint('round', '#1d2229', 11, [[[-10, 419, 0.8], [240, 398, 0.8], [470, 378, 0.8]], [[470, 378, 0.8], [740, 391, 0.8], [1010, 405, 0.8]], [[1010, 405, 0.8], [1110, 438, 0.8], [1210, 473, 0.8]]], { load: 1, note: 'The octagon line' });
  // apron: the near edge of the cage, plain and dark
  const apron = [];
  for (let d = 0; d < 135; d += 9) {
    // lines parallel to the near edge  (430,552)→(1090,675) and (0,590)→(430,552)
    const a = [[-10, 592 + d], [210, 557 + d], [430, 552 + d]];
    const b = [[430, 552 + d], [760, 613 + d], [1100, 677 + d]];
    apron.push(a.map(([x, y]) => [x, y + jit(1.5), 0.85]), b.map(([x, y]) => [x, y + jit(1.5), 0.85]));
  }
  await paint('flat', '#15171d', 30, apron, { load: 1, note: 'The near edge of the cage' });
  await paint('round', '#55626e', 5, [[[-10, 589, 0.5], [210, 554, 0.6], [430, 549, 0.6], [760, 610, 0.6], [1100, 674, 0.5]]], { opacity: 0.8 });
}

// ───────────── cage ─────────────
if (run('cage')) {
  await call('dry_canvas');
  // padded base rail
  const rail = [];
  for (let d = 0; d < 26; d += 7) rail.push([[-10, horizon(0) - 24 + d, 0.85], [480, horizon(480) - 24 + d, 0.85]], [[480, horizon(480) - 24 + d, 0.85], [1210, horizon(1200) - 24 + d, 0.85]]);
  await paint('flat', '#14151b', 16, rail, { load: 1, note: 'The cage, stripped of its banners' });
  await paint('round', '#4a5360', 4, [[[-10, horizon(0) - 27, 0.5], [480, horizon(480) - 27, 0.6], [1210, horizon(1200) - 27, 0.5]]], { opacity: 0.8 });
  // chain link: two families of diagonals
  const mesh = [];
  const sp = 17, top = -6;
  for (let x0 = -360; x0 < 1220; x0 += sp) {
    for (const dir of [1, -1]) {
      const xs = dir === 1 ? x0 : x0 + 360;
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const y = top + (k / 4) * 340, x = xs + dir * (y - top) * 0.95;
        if (x < -12 || x > 1212) continue;
        if (y > horizon(Math.max(0, Math.min(1200, x))) - 24) { const yy = horizon(Math.max(0, Math.min(1200, x))) - 24; pts.push([xs + dir * (yy - top) * 0.95, yy, 0.5]); break; }
        pts.push([x, y, 0.5 + jit(0.08)]);
      }
      if (pts.length >= 2) mesh.push(pts);
    }
  }
  for (let i = 0; i < mesh.length; i += 200) await paint('ink', '#0b0c12', 2.4, mesh.slice(i, i + 200), { opacity: 0.5 });
  // post
  const post = [];
  for (let x = 470; x <= 498; x += 7) post.push([[x, -8, 0.85], [x, 150, 0.85], [x, horizon(480) - 2, 0.85]]);
  await paint('flat', '#121318', 16, post, { load: 1 });
  await paint('round', '#596372', 4, [[[473, -8, 0.5], [473, 160, 0.6], [473, horizon(480) - 26, 0.5]]], { opacity: 0.7 });
}
if (stage === 'fix') {
  await call('dry_canvas');
  const arcs = (r0, r1, step, a0, a1) => {
    const out = [];
    for (let r = r1; r >= r0; r -= step) {
      const dA = 90 / Math.max(30, r);
      for (let a = a0; a < a1; a += dA * 0.8) {
        const pts = [];
        for (let k = 0; k <= 4; k++) { const t = a + (dA * k) / 4; pts.push([C[0] + r * Math.cos(t), C[1] + r * Math.sin(t), 0.75]); }
        out.push(pts);
      }
    }
    return out;
  };
  await paint('filbert', '#cc2b1c', 44, arcs(3, SUN - 16, 13, 0, Math.PI * 2), { load: 1, note: 'Closing the sun' });
  await paint('filbert', '#dc4521', 44, arcs(30, 80, 25, 0, Math.PI * 2), { load: 0.8 });
  await paint('filbert', '#f3b040', 36, arcs(168, 212, 12, Math.PI * 0.95, Math.PI * 1.55), { load: 1 });
  await call('dry_canvas');
  const rays = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + 0.04;
    if (a < Math.PI * 0.93 || a > Math.PI * 1.57) continue;
    const r1 = SUN + (i % 2 ? 110 : 250);
    rays.push([0, 1, 2, 3].map((k) => { const r = lerp(SUN + 16, r1, k / 3); return [C[0] + r * Math.cos(a), C[1] + r * Math.sin(a), lerp(0.85, 0.15, k / 3)]; }));
  }
  await paint('palette_knife', '#f6c64f', 26, rays, { load: 0.5, opacity: 0.55 });
  // mat: cover the spill under the rail, then a solid octagon line in ink
  const strip = [];
  for (let d = 8; d < 40; d += 14) strip.push([[-10, horizon(0) + d, 0.8], [480, horizon(480) + d, 0.8], [1210, horizon(1200) + d, 0.8]]);
  await paint('flat', '#9dbcc6', 40, strip, { load: 1 });
  await call('dry_canvas');
  await paint('ink', '#1a1e25', 9, [[[-10, 419, 0.8], [240, 398, 0.8], [470, 378, 0.8]], [[470, 378, 0.8], [740, 391, 0.8], [1010, 405, 0.8]], [[1010, 405, 0.8], [1110, 438, 0.8], [1210, 473, 0.8]]]);
  // rail again, clean and continuous
  const rail = [];
  for (let d = 0; d < 28; d += 6) rail.push([[-10, horizon(0) - 24 + d, 0.85], [480, horizon(480) - 24 + d, 0.85], [1210, horizon(1200) - 24 + d, 0.85]]);
  await paint('ink', '#121319', 14, rail);
  await paint('ink', '#566070', 2.5, [[[-10, horizon(0) - 28, 0.5], [480, horizon(480) - 28, 0.6], [1210, horizon(1200) - 28, 0.5]]], { opacity: 0.8 });
  // a second, slightly heavier pass of chain link so the cage reads
  const mesh = [];
  for (let x0 = -360; x0 < 1220; x0 += 17) for (const dir of [1, -1]) {
    const xs = dir === 1 ? x0 : x0 + 360, pts = [];
    for (let k = 0; k <= 4; k++) {
      const y = -6 + (k / 4) * 340, x = xs + dir * (y + 6) * 0.95;
      if (x < -12 || x > 1212) continue;
      const lim = horizon(Math.max(0, Math.min(1200, x))) - 28;
      if (y > lim) { pts.push([xs + dir * (lim + 6) * 0.95, lim, 0.5]); break; }
      pts.push([x, y, 0.55]);
    }
    if (pts.length >= 2) mesh.push(pts);
  }
  for (let i = 0; i < mesh.length; i += 200) await paint('ink', '#0b0c12', 2.6, mesh.slice(i, i + 200), { opacity: 0.45 });
  const post = [];
  for (let x = 470; x <= 498; x += 5) post.push([[x, -8, 0.85], [x, 150, 0.85], [x, horizon(480) - 2, 0.85]]);
  await paint('ink', '#121318', 12, post);
  await paint('ink', '#596372', 2.5, [[[472, -8, 0.5], [472, 160, 0.6], [472, horizon(480) - 28, 0.5]]], { opacity: 0.7 });
}
if (stage === 'fix2') {
  await call('dry_canvas');
  // split a polyline into short overlapping strokes so the brush never runs dry
  const seg = (pl, len = 90, pr = 0.8) => {
    const out = [];
    for (let i = 1; i < pl.length; i++) {
      const [x0, y0] = pl[i - 1], [x1, y1] = pl[i], L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / len));
      for (let k = 0; k < n; k++) {
        const t0 = Math.max(0, k / n - 0.04), t1 = Math.min(1, (k + 1) / n + 0.04), tm = (t0 + t1) / 2;
        out.push([[lerp(x0, x1, t0), lerp(y0, y1, t0), pr], [lerp(x0, x1, tm), lerp(y0, y1, tm), pr], [lerp(x0, x1, t1), lerp(y0, y1, t1), pr]]);
      }
    }
    return out;
  };
  const hz = (d) => [[-10, horizon(0) + d], [480, horizon(480) + d], [1210, horizon(1200) + d]];
  // sun gap
  await paint('filbert', '#f3b040', 40, [[[262, 118, 0.8], [270, 140, 0.8]], [[272, 110, 0.8], [282, 135, 0.8]], [[258, 128, 0.8], [266, 150, 0.8]]], { load: 1 });
  // mat under the rail
  let strip = [];
  for (const d of [6, 18, 30]) strip = strip.concat(seg(hz(d), 80));
  await paint('flat', '#9dbcc6', 44, strip, { load: 1 });
  await paint('flat', '#a6c6ce', 44, seg(hz(44), 80), { load: 0.9 });
  await call('dry_canvas');
  await paint('ink', '#1a1e25', 9, seg([[-10, 419], [470, 378], [1010, 405], [1210, 473]], 70), { note: 'The octagon line' });
  let rail = [];
  for (let d = -26; d <= 2; d += 5) rail = rail.concat(seg(hz(d), 70, 0.85));
  await paint('ink', '#121319', 13, rail);
  await paint('ink', '#566070', 2.5, seg(hz(-30), 70, 0.55), { opacity: 0.8 });
  let post = [];
  for (let x = 469; x <= 499; x += 5) post = post.concat(seg([[x, -8], [x, horizon(480) - 2]], 60, 0.85));
  await paint('ink', '#121318', 12, post);
  await paint('ink', '#596372', 2.5, seg([[471, -8], [471, horizon(480) - 30]], 60, 0.55), { opacity: 0.7 });
}
console.log('backdrop done');
