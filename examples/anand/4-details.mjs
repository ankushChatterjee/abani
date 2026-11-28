// Stage 4 — corrections and detail: soften the planes, chin, hands, glasses, jacket, chess pieces, constellations.
import { call, paint, fillPoly, st, arc, view, HEAD } from './lib.mjs';

const MID = '#8c5c42', SHADOW = '#55322a', DEEP = '#33201c', HALF = '#734632', LIGHT = '#b5825e', HI = '#d9ad86';
const GOLD = '#f0cf78';

await call('dry_canvas');

// ── Face: turn the bars of light into soft planes (wet paint pulled out with the blender) ──
await paint('filbert', LIGHT, 24, [
  ...fillPoly([[164, 94], [248, 92], [252, 112], [164, 114]], 24, { angleDeg: 0 }),
  ...fillPoly([[160, 148], [200, 156], [226, 172], [200, 180], [164, 172]], 22, { angleDeg: 15 }),
], { load: 0.7, opacity: 0.9, note: 'Softening the light into planes' });
await paint('blender', '#000000', 30, [
  st([[166, 116], [205, 118], [252, 116]]), st([[254, 96], [262, 110]]),
  st([[196, 180], [226, 178], [240, 168]]), st([[160, 176], [185, 182]]),
  st([[228, 150], [236, 170]]),
], { load: 0.5 });
// chin, brought forward over the knuckles
await paint('filbert', MID, 20, fillPoly([[178, 210], [216, 208], [224, 228], [206, 240], [186, 236]], 20, { angleDeg: 10 }), { load: 1, note: 'The chin rests just above the hands' });
await paint('filbert', LIGHT, 12, [st([[186, 222], [198, 228], [210, 226]])], { load: 0.8 });
await paint('round', SHADOW, 8, [st([[188, 214], [197, 216], [206, 213]])], { opacity: 0.8 });
await paint('filbert', DEEP, 11, [st([[184, 240], [205, 244], [228, 236], [262, 230], [288, 208]])], { load: 1 });

// ── Hair meets the temple; ear ──
await paint('filbert', '#131319', 22, [st([[292, 94], [306, 112], [314, 140], [318, 172]]), st([[284, 92], [300, 104]])], { load: 1 });
await paint('filbert', HALF, 15, [st([[302, 138], [310, 150], [307, 170]])], { load: 1 });
await paint('round', LIGHT, 6, [st([[304, 138], [312, 150], [309, 166]])]);
await paint('round', DEEP, 5, [st([[303, 148], [306, 156], [304, 166]])]);

// ── Hands: separate the fingers ──
await paint('round', DEEP, 6, [
  st([[138, 243, 0.5], [190, 233, 0.9], [246, 239, 0.6]]),
  st([[127, 262, 0.5], [185, 252, 0.9], [246, 253, 0.6]]),
  st([[125, 280, 0.5], [185, 270, 0.9], [248, 270, 0.6]]),
  st([[129, 298, 0.5], [190, 289, 0.9], [248, 291, 0.6]]),
  // fingertips of the far hand curl round at the left
  st([[136, 244], [127, 252], [127, 261]]), st([[126, 263], [119, 271], [124, 280]]), st([[124, 281], [118, 290], [128, 298]]),
  // knuckles of the near hand on the right
  st([[246, 240], [252, 247], [246, 253]]), st([[247, 254], [254, 262], [248, 270]]), st([[248, 271], [255, 281], [248, 291]]),
  // thumb lying along the top
  st([[196, 216], [222, 213], [244, 224]]),
], { load: 1, note: 'Finding the fingers' });
await paint('round', HI, 6, [st([[248, 246]]), st([[250, 262]]), st([[251, 281]]), st([[214, 216], [232, 219]])], { load: 0.9 });
await paint('filbert', SHADOW, 14, [st([[132, 302], [190, 294], [246, 296]]), st([[96, 334], [120, 318], [150, 310]])], { load: 0.8, opacity: 0.8 });

// ── Glasses: thin gold wire ──
await paint('ink', '#e6c36e', 4, [
  st([[153, 127], [173, 122], [193, 127], [195, 141], [190, 154], [172, 157], [156, 152], [152, 140], [153, 127]].map(([x, y]) => [x, y, 0.7])),
  st([[210, 124], [236, 119], [262, 124], [265, 140], [259, 155], [236, 158], [214, 154], [209, 140], [210, 124]].map(([x, y]) => [x, y, 0.7])),
  st([[195, 133, 0.7], [202, 129, 0.7], [209, 132, 0.7]]),
  st([[264, 128, 0.7], [288, 130, 0.7], [306, 137, 0.6]]),
], { note: 'Gold-rimmed glasses' });
await paint('round', '#d7efe8', 5, [st([[216, 130], [228, 146]]), st([[157, 131], [165, 144]])], { opacity: 0.35, note: 'A glint on the lenses' });

// ── Jacket: lapel, narrower shirt front, windowpane check ──
await paint('flat', '#1f222b', 30, [st([[206, 322], [202, 430], [198, 545]]), st([[250, 312], [252, 430], [254, 545]])], { load: 1, note: 'Closing the jacket' });
await paint('filbert', '#0f1116', 14, [st([[300, 244], [282, 276], [258, 304]]), st([[258, 304], [276, 322], [262, 345]]), st([[244, 320], [242, 430], [240, 545]])], { load: 1, note: 'Lapel' });
const JACKET = [[20, 545], [20, 445], [56, 384], [104, 396], [172, 344], [205, 330], [205, 545]];
const JACKET_R = [[262, 350], [300, 262], [312, 226], [345, 212], [420, 244], [476, 304], [490, 545], [258, 545]];
const check = [];
const inside = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const run = (poly, pts) => { // split a polyline into runs that lie inside the polygon
  let cur = [];
  for (const p of pts) { if (inside(poly, p[0], p[1])) cur.push(p); else { if (cur.length > 1) check.push(st(cur)); cur = []; } }
  if (cur.length > 1) check.push(st(cur));
};
for (const [poly, ang] of [[JACKET, 0.5], [JACKET_R, -0.42]]) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  for (let u = -700; u <= 700; u += 30) {
    const a = [], b = [];
    for (let v = -700; v <= 700; v += 12) { a.push([250 + u * ca - v * sa, 400 + u * sa + v * ca, 0.5]); b.push([250 + v * ca - u * sa, 400 + v * sa + u * ca, 0.5]); }
    run(poly, a); run(poly, b);
  }
}
await paint('ink', '#6a7388', 3, check, { opacity: 0.6, note: 'A fine windowpane check in the cloth' });

// ── Chess pieces in the foreground, warm wood against the dark ──
const pieces = [[36, 508, 'pawn'], [84, 482, 'bishop'], [132, 466, 'king'], [184, 500, 'rook'], [238, 512, 'pawn']];
const body = [], heads = [], lights = [], bases = [];
for (const [x, top] of pieces) {
  body.push(st([[x, 542, 1], [x, (top + 542) / 2, 0.55], [x, top + 14, 0.35]]));
  bases.push(st([[x - 13, 538], [x + 13, 538]]));
  heads.push(st([[x, top + 8]]));
  lights.push(st([[x - 5, 532, 0.5], [x - 4, (top + 542) / 2, 0.4], [x - 3, top + 10, 0.5]]));
}
await paint('round', '#5c2f1a', 44, body, { load: 1, note: 'Chess pieces wait in the foreground' });
await paint('flat', '#5c2f1a', 24, bases, { load: 1 });
await paint('round', '#6b3a20', 30, heads, { load: 1 });
await paint('round', '#5c2f1a', 16, [st([[176, 502], [192, 502]]), st([[84, 474], [84, 482]])], { load: 1 });
await paint('ink', '#6b3a20', 5, [st([[132, 452], [132, 468]]), st([[126, 458], [138, 458]])]);
await paint('round', '#c98f55', 7, lights, { load: 0.8, opacity: 0.9, note: 'Light on the turned wood' });
await paint('round', '#e9c48a', 5, pieces.map(([x, top]) => st([[x - 4, top + 5]])), { load: 1 });

// ── The mind at work: knight moves traced as constellations, and a fine halo ──
const [cx, cy] = HEAD;
await paint('ink', GOLD, 3, [arc(cx, cy, 124, -2.95, -0.2, 14, 0.5), arc(cx, cy, 131, -2.6, -0.9, 10, 0.35)], { opacity: 0.8, note: 'A thin ring of gold: calm' });
const U = 26;
const paths = [
  [[34, 46], [1, 2], [2, 1], [-1, 2], [-2, 1], [1, 2]],
  [[376, 30], [2, 1], [1, 2], [-2, 1], [1, 2], [2, -1]],
  [[104, 16], [2, 1], [2, -1]],
];
const lines = [], stars = [];
for (const [start, ...moves] of paths) {
  let [x, y] = start; stars.push([x, y]);
  for (const [dx, dy] of moves) {
    const corner = Math.abs(dx) === 2 ? [x + dx * U, y] : [x, y + dy * U];
    const end = [x + dx * U, y + dy * U];
    lines.push(st([[x, y, 0.5], [...corner, 0.5]]), st([[...corner, 0.5], [...end, 0.5]]));
    [x, y] = end; stars.push([x, y]);
  }
}
await paint('ink', GOLD, 2, lines, { opacity: 0.75, note: 'Knight moves, traced like constellations: calculation made visible' });
await paint('round', GOLD, 10, stars.map(([x, y]) => st([[x, y]])), { load: 1 });
await paint('round', '#fff7dc', 4, stars.map(([x, y]) => st([[x, y]])), { load: 1 });

await view(process.argv[2]);
console.log('stage 4 done');
