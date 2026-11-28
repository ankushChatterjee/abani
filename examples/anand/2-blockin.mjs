// Stage 2 — block in the figure over the dry background: jacket, shirt, hair, face and hands.
import { call, paint, fillPoly, st, view } from './lib.mjs';

await call('dry_canvas');

// ── Jacket: one dark mass ──
const JACKET = [[12, 545], [12, 440], [52, 372], [105, 386], [170, 332], [248, 300], [272, 252], [298, 214], [345, 204], [425, 238], [482, 300], [496, 545]];
await paint('flat', '#1f222b', 60, fillPoly(JACKET, 60, { angleDeg: 18 }), { load: 1, note: 'Blocking in the dark jacket' });
// folds: cooler light along the upper planes of the sleeves, deeper dark underneath
await paint('filbert', '#39404f', 34, [
  st([[310, 222], [380, 240], [440, 275], [470, 320]]),
  st([[330, 250], [400, 290], [440, 350]]),
  st([[60, 385], [40, 440], [30, 500]]),
  st([[120, 395], [95, 450], [80, 520]]),
  st([[300, 330], [380, 370], [450, 400]]),
], { load: 0.6, opacity: 0.8, note: 'Light on the sleeves' });
await paint('filbert', '#12141a', 40, [
  st([[262, 300], [300, 345], [360, 400], [440, 440]]),
  st([[175, 345], [160, 420], [150, 520]]),
  st([[255, 330], [250, 430], [250, 540]]),
  st([[470, 420], [420, 470], [380, 540]]),
], { load: 0.8, note: 'Deep folds' });

// ── Shirt: collar, front, cuffs ──
const COLLAR = [[282, 198], [300, 206], [340, 216], [352, 286], [318, 262], [292, 240], [270, 262], [262, 240]];
await paint('filbert', '#ece8df', 26, fillPoly(COLLAR, 26, { angleDeg: 60 }), { load: 1, note: 'White collar' });
const FRONT = [[212, 318], [248, 308], [246, 545], [204, 545]];
await paint('filbert', '#dcd8d2', 26, fillPoly(FRONT, 26, { angleDeg: 88 }), { load: 0.9 });
const CUFF_L = [[55, 350], [100, 338], [118, 372], [70, 392]];
const CUFF_R = [[252, 296], [296, 286], [304, 322], [262, 334]];
await paint('filbert', '#ece8df', 22, [...fillPoly(CUFF_L, 22, { angleDeg: -20 }), ...fillPoly(CUFF_R, 22, { angleDeg: -15 })], { load: 1, note: 'Cuffs' });
await paint('round', '#9aa3b4', 10, [st([[300, 240], [322, 262], [350, 284]]), st([[226, 320], [224, 420], [222, 540]]), st([[72, 388], [116, 370]]), st([[264, 330], [302, 320]])], { opacity: 0.8, note: 'Cool shadows in the white' });

// ── Neck (in shadow) ──
const NECK = [[248, 228], [300, 196], [304, 214], [286, 236], [266, 258]];
await paint('filbert', '#6b3f28', 26, fillPoly(NECK, 26, { angleDeg: -35 }), { load: 0.9 });

// ── Face: mid-tone mass, then planes of light and shadow, wet into wet ──
const FACE = [[162, 84], [200, 74], [250, 78], [288, 94], [303, 126], [305, 166], [295, 200], [262, 230], [216, 240], [191, 236], [177, 216], [171, 196], [161, 178], [156, 150], [157, 116]];
await paint('filbert', '#a9693d', 38, fillPoly(FACE, 38, { angleDeg: 75 }), { load: 1, note: 'The head: a warm middle tone first' });
await paint('filbert', '#71402a', 32, [
  st([[288, 100], [300, 140], [300, 180], [288, 204]]),
  st([[274, 110], [286, 150], [286, 190], [266, 222]]),
  st([[232, 186], [256, 204], [262, 222]]),
  st([[200, 236], [235, 236], [260, 226]]),
], { load: 0.8, note: 'Turning the far side of the face into shadow' });
await paint('filbert', '#cf9564', 30, [
  st([[172, 96], [205, 88], [245, 92]]),
  st([[168, 108], [200, 102], [240, 104]]),
  st([[168, 156], [185, 160], [205, 166]]),
  st([[172, 172], [190, 178]]),
  st([[188, 220], [205, 226]]),
], { load: 0.8, note: 'Light across the brow and cheek' });
await paint('filbert', '#e3b383', 16, [st([[176, 92], [200, 88], [222, 90]]), st([[196, 128], [188, 150], [180, 166]]), st([[178, 160], [192, 164]])], { load: 0.7, note: 'Highest lights' });

// ear
await paint('filbert', '#b47548', 18, [st([[300, 132], [312, 148], [308, 170]])], { load: 0.9 });
await paint('round', '#6a3a26', 8, [st([[302, 142], [307, 152], [304, 164]])]);

// ── Hair: one dark shape, swept back ──
const HAIR = [[156, 92], [164, 58], [198, 37], [258, 32], [308, 54], [334, 98], [336, 150], [322, 178], [312, 150], [306, 116], [288, 94], [244, 78], [198, 74], [166, 86]];
await paint('filbert', '#14141b', 40, fillPoly(HAIR, 40, { angleDeg: 20 }), { load: 1, note: 'The hair as one dark shape' });
await paint('fan', '#34405e', 44, [
  st([[205, 52], [250, 46], [295, 62], [322, 100]]),
  st([[190, 64], [240, 58], [285, 76], [312, 112]]),
  st([[300, 80], [326, 120], [328, 158]]),
], { load: 0.5, opacity: 0.7, note: 'Blue lights in the hair' });
await paint('round', '#14141b', 12, [st([[292, 112], [298, 132], [297, 150]])]);

// ── Hands: clasped, a warm mound under the chin ──
const HANDS = [[122, 250], [150, 222], [200, 211], [246, 224], [258, 250], [292, 276], [298, 300], [258, 300], [240, 318], [200, 304], [150, 322], [106, 344], [76, 344], [94, 300]];
await paint('filbert', '#a56538', 34, fillPoly(HANDS, 34, { angleDeg: -22 }), { load: 1, note: 'Clasped hands' });
await paint('filbert', '#ca905e', 22, [
  st([[140, 240], [170, 226], [205, 220], [240, 230]]),
  st([[128, 262], [160, 250], [200, 244]]),
  st([[110, 310], [140, 296], [170, 290]]),
], { load: 0.7, note: 'Light on the knuckles' });
await paint('filbert', '#6a3b25', 20, [
  st([[205, 300], [240, 310], [282, 296]]),
  st([[100, 338], [140, 322], [180, 310]]),
  st([[245, 244], [258, 262], [284, 282]]),
], { load: 0.7 });

await view(process.argv[2]);
console.log('stage 2 done');
