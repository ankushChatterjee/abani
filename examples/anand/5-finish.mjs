// Stage 5 — final corrections: chin, nose, wrist and cuff, a rim of light on the profile, brighter constellations.
import { call, paint, fillPoly, st, arc, view, HEAD } from './lib.mjs';

const MID = '#8c5c42', SHADOW = '#55322a', DEEP = '#33201c', HALF = '#734632', LIGHT = '#b5825e', HI = '#d9ad86';

await call('dry_canvas');

// chin (removes the stray line under the lip)
await paint('filbert', MID, 18, fillPoly([[178, 211], [218, 208], [226, 226], [208, 239], [186, 237]], 18, { angleDeg: 8 }), { load: 1, note: 'Correcting the chin' });
await paint('filbert', LIGHT, 11, [st([[186, 223], [198, 229], [210, 226]])], { load: 0.8 });
await paint('round', SHADOW, 7, [st([[189, 214], [197, 215.5], [205, 213.5]])], { opacity: 0.75 });
await paint('filbert', DEEP, 9, [st([[186, 240], [206, 243], [226, 236]])], { load: 1 });

// cheek and nose
await paint('filbert', MID, 20, fillPoly([[200, 144], [252, 148], [254, 186], [206, 186]], 20, { angleDeg: 80 }), { load: 1, note: 'Rebuilding the nose and cheek' });
await paint('filbert', HALF, 18, [st([[240, 160], [250, 180], [244, 200]]), st([[222, 176], [236, 190]])], { load: 0.8, opacity: 0.85 });
await paint('filbert', LIGHT, 14, [st([[206, 160], [222, 164], [234, 160]])], { load: 0.6, opacity: 0.7 });
await paint('filbert', SHADOW, 9, [st([[207, 131, 0.5], [204, 152, 0.8], [199, 171, 0.8]])], { load: 0.9 });
await paint('round', SHADOW, 8, [st([[199, 171], [205, 178], [200, 183]]), st([[176, 178], [188, 182], [199, 182]])], { load: 0.9 });
await paint('round', DEEP, 6, [st([[189, 177], [195, 178]])], { load: 1 });
await paint('round', HI, 5, [st([[199, 132, 0.5], [192, 148, 0.7], [185, 160, 0.6]])], { load: 0.8 });
await paint('round', HI, 8, [st([[179, 167]])], { load: 1 });
await paint('round', HALF, 6, [st([[205, 181], [213, 193], [217, 204]])], { opacity: 0.7 });
// the glasses' lower rims again, where the repaint crossed them
await paint('ink', '#e6c36e', 4, [st([[195, 141, 0.7], [190, 154, 0.7], [172, 157, 0.7], [156, 152, 0.7]]), st([[265, 140, 0.7], [259, 155, 0.7], [236, 158, 0.7], [214, 154, 0.7], [209, 140, 0.7]])]);

// wrist, cuff and collar (covers the stray lapel line)
await paint('filbert', MID, 20, fillPoly([[246, 236], [262, 252], [294, 278], [298, 298], [262, 300], [250, 270]], 20, { angleDeg: 45 }), { load: 1, note: 'Wrist and cuff' });
await paint('filbert', LIGHT, 12, [st([[254, 252], [272, 270], [288, 286]])], { load: 0.7 });
await paint('round', DEEP, 5, [st([[246, 240], [252, 247], [246, 253]]), st([[247, 254], [254, 262], [248, 270]]), st([[248, 271], [255, 281], [248, 291]])], { load: 1 });
await paint('filbert', '#ece8df', 20, fillPoly([[254, 298], [298, 288], [306, 322], [264, 334]], 20, { angleDeg: -15 }), { load: 1 });
await paint('filbert', '#ece8df', 16, [st([[290, 236], [306, 250], [322, 264]])], { load: 1 });
await paint('filbert', '#1f222b', 22, [st([[268, 344], [300, 336], [318, 330]]), st([[310, 286], [316, 318]])], { load: 1 });

// a rim of light along the profile, where the face meets the glowing board
await paint('round', '#f1e2ae', 7, [st([[157, 98, 0.4], [151, 120, 0.7], [150, 150, 0.7], [155, 176, 0.7], [165, 198, 0.6], [172, 212, 0.4]])], { load: 0.9, note: 'A rim of light along the profile' });

// constellations and halo, stronger this time
const [cx, cy] = HEAD;
const GOLD = '#ffe08a';
await paint('round', GOLD, 5, [arc(cx, cy, 124, -2.95, -0.2, 16, 0.6)], { load: 1, note: 'A ring of gold around the mind' });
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
    lines.push(st([[x, y, 0.6], [...corner, 0.6], [...end, 0.6]].flatMap((p, i, a) => (i ? [[(a[i - 1][0] + p[0]) / 2, (a[i - 1][1] + p[1]) / 2, 0.6], p] : [p]))));
    [x, y] = end; stars.push([x, y]);
  }
}
await paint('round', GOLD, 4, lines, { load: 1, note: 'Knight moves traced as constellations: calculation made visible' });
await paint('round', '#f4b942', 17, stars.map(([x, y]) => st([[x, y]])), { load: 1 });
await paint('round', '#fff8e0', 8, stars.map(([x, y]) => st([[x, y]])), { load: 1 });

await view(process.argv[2]);
console.log('stage 5 done');
