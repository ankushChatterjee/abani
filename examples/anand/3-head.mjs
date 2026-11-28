// Stage 3 — rebuild the head and hands over the dry block-in: truer skin tones, firm planes, then features.
import { call, paint, fillPoly, st, view } from './lib.mjs';

const MID = '#8c5c42', SHADOW = '#55322a', DEEP = '#33201c', HALF = '#734632', LIGHT = '#b5825e', HI = '#d9ad86', TEAL = '#4f8f96';
const INK = '#1a1412';

await call('dry_canvas');

// ── Head: middle tone ──
const FACE = [[160, 88], [200, 80], [250, 82], [290, 98], [304, 128], [306, 166], [296, 200], [262, 230], [216, 240], [191, 236], [177, 216], [171, 196], [161, 178], [156, 150], [156, 116]];
await paint('filbert', MID, 34, fillPoly(FACE, 34, { angleDeg: 78 }), { load: 1, note: 'Repainting the head in a truer, earthier tone' });
const NECK = [[244, 232], [300, 198], [306, 214], [288, 238], [264, 262]];
await paint('filbert', SHADOW, 24, fillPoly(NECK, 24, { angleDeg: -35 }), { load: 1 });
await call('dry_canvas');

// ── Planes of shadow ──
await paint('filbert', HALF, 30, [
  st([[262, 104], [274, 140], [274, 180], [258, 214]]),
  st([[244, 176], [256, 196], [252, 220]]),
  st([[160, 128], [176, 124], [192, 128]]),
  st([[212, 127], [238, 122], [264, 128]]),
], { load: 0.9, note: 'Half-tones turning the form' });
await paint('filbert', SHADOW, 26, [
  st([[284, 104], [296, 138], [297, 176], [284, 206]]),
  st([[276, 190], [262, 218], [240, 232]]),
  st([[196, 238], [226, 240], [258, 230]]),
], { load: 0.9, note: 'The far side falls into shadow' });
await paint('filbert', TEAL, 12, [st([[300, 150], [300, 182], [288, 206]])], { opacity: 0.55, load: 0.5, note: 'Cool light from the water reflected into the shadow' });

// ── Planes of light ──
await paint('filbert', LIGHT, 28, [
  st([[166, 100], [200, 94], [246, 98]]),
  st([[164, 112], [200, 106], [240, 110]]),
  st([[162, 152], [178, 156], [200, 164], [222, 170]]),
  st([[166, 170], [180, 176]]),
  st([[172, 188], [190, 190], [210, 188]]),
  st([[186, 222], [202, 228], [216, 226]]),
], { load: 0.9, note: 'Light across the brow, cheekbone and chin' });
await paint('filbert', HI, 13, [
  st([[172, 98], [198, 93], [224, 96]]),
  st([[196, 130], [189, 150], [182, 165]]),
  st([[166, 156], [182, 160]]),
  st([[190, 224], [202, 227]]),
], { load: 0.8, note: 'Highest lights: forehead, nose, cheek' });
await call('dry_canvas');

// ── Hair, with a lower hairline ──
const HAIR = [[151, 102], [157, 62], [196, 36], [258, 30], [312, 52], [338, 98], [341, 152], [326, 184], [313, 172], [310, 128], [297, 105], [262, 92], [215, 87], [180, 90], [161, 104]];
await paint('filbert', '#131319', 36, fillPoly(HAIR, 36, { angleDeg: 22, overlap: 0.38 }), { load: 1, note: 'Hair, swept back' });
await call('dry_canvas');
await paint('fan', '#3b4868', 40, [
  st([[190, 58, 0.5], [236, 46, 0.7], [288, 58, 0.7], [322, 98, 0.4]]),
  st([[178, 74, 0.5], [230, 62, 0.7], [280, 78, 0.7], [316, 118, 0.4]]),
  st([[300, 76, 0.5], [328, 120, 0.6], [330, 160, 0.3]]),
], { load: 0.5, opacity: 0.75, note: 'Blue lights in the hair' });
await paint('round', '#131319', 12, [st([[296, 108], [301, 130], [299, 152]])], { load: 1 });

// ── Ear ──
await paint('filbert', HALF, 16, [st([[303, 134], [313, 148], [309, 170]])], { load: 1 });
await paint('round', LIGHT, 7, [st([[306, 136], [314, 148], [311, 164]])]);
await paint('round', DEEP, 6, [st([[304, 146], [308, 154], [305, 164]])]);

// ── Features ──
await paint('round', DEEP, 9, [st([[158, 121, 0.5], [172, 116, 0.9], [191, 119, 0.5]]), st([[211, 118, 0.5], [236, 112, 0.9], [263, 120, 0.4]])], { load: 1, note: 'Brows' });
await paint('round', SHADOW, 9, [st([[162, 131], [174, 128], [188, 132]]), st([[218, 130], [236, 126], [254, 131]])], { opacity: 0.8 });
// eyes — gaze off to the left, steady
await paint('round', '#cfc4b4', 6, [st([[165, 138], [183, 138]]), st([[223, 137], [249, 137]])], { load: 0.8, note: 'The eyes: looking far past the board' });
await paint('round', INK, 13, [st([[171, 137.5]]), st([[232, 136.5]])], { load: 1 });
await paint('ink', INK, 4, [st([[161, 138, 0.4], [172, 133, 0.9], [187, 137, 0.5]]), st([[219, 137, 0.4], [235, 131, 0.9], [253, 137, 0.5]])]);
await paint('ink', HALF, 3, [st([[164, 142], [176, 143], [186, 141]]), st([[222, 142], [236, 143], [250, 141]])]);
await paint('round', '#efe6d6', 3, [st([[173, 135.5]]), st([[234, 134.5]])], { load: 1 });
// nose
await paint('filbert', SHADOW, 11, [st([[206, 132], [203, 152], [199, 170]])], { opacity: 0.85, note: 'Nose and mouth' });
await paint('round', DEEP, 7, [st([[190, 177], [195, 178]])], { load: 1 });
await paint('round', SHADOW, 7, [st([[199, 170], [204, 177], [200, 182]]), st([[178, 182], [190, 184], [199, 183]])]);
await paint('round', HI, 7, [st([[181, 168]])], { load: 1 });
// mouth — closed, composed
await paint('round', '#7a4338', 8, [st([[178, 196, 0.5], [193, 195, 0.8], [211, 195, 0.5]])]);
await paint('round', '#a8665a', 9, [st([[182, 206, 0.5], [194, 207, 0.8], [206, 205, 0.5]])]);
await paint('ink', '#35201d', 4, [st([[175, 199, 0.4], [190, 201, 0.9], [205, 200, 0.9], [216, 197, 0.4]])]);
await paint('round', SHADOW, 9, [st([[187, 214], [196, 215], [205, 213]])], { opacity: 0.8 });
await paint('round', HALF, 6, [st([[204, 180], [212, 192], [217, 203]])], { opacity: 0.7 });
// under the chin
await paint('filbert', DEEP, 14, [st([[190, 238], [224, 242], [258, 233], [288, 208]])], { load: 1 });

// ── Hands ──
const HANDS = [[122, 250], [150, 224], [200, 213], [246, 226], [258, 250], [292, 276], [298, 300], [258, 300], [240, 318], [200, 304], [150, 322], [106, 344], [76, 344], [94, 300]];
await paint('filbert', MID, 30, fillPoly(HANDS, 30, { angleDeg: -22 }), { load: 1, note: 'Hands folded: the thinking pose' });
await call('dry_canvas');
// fingers: lit bands separated by dark creases
await paint('filbert', LIGHT, 17, [
  st([[150, 232], [190, 222], [238, 230]]),
  st([[132, 252], [180, 242], [236, 244]]),
  st([[126, 270], [180, 260], [240, 260]]),
  st([[128, 288], [185, 278], [244, 278]]),
  st([[100, 318], [140, 304], [180, 296]]),
  st([[256, 262], [276, 278], [290, 292]]),
], { load: 0.9, note: 'Each finger a band of light' });
await paint('round', HI, 7, [st([[160, 228], [190, 221]]), st([[140, 249], [170, 243]]), st([[134, 267], [165, 261]]), st([[136, 285], [170, 279]])], { load: 0.8 });
await paint('ink', DEEP, 4, [
  st([[140, 242, 0.5], [190, 232, 0.9], [244, 238, 0.5]]),
  st([[128, 261, 0.5], [185, 251, 0.9], [244, 252, 0.5]]),
  st([[126, 279, 0.5], [185, 269, 0.9], [246, 269, 0.5]]),
  st([[130, 297, 0.5], [190, 288, 0.9], [246, 290, 0.5]]),
  st([[246, 228, 0.5], [256, 250, 0.8], [270, 266, 0.5]]),
], { note: 'Creases between the fingers' });
await paint('filbert', SHADOW, 16, [st([[150, 318], [200, 302], [240, 314], [280, 300]]), st([[84, 340], [110, 340]])], { load: 0.9 });

await view(process.argv[2]);
console.log('stage 3 done');
