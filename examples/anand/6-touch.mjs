// Stage 6 — last touches: calm the line under the chin, restate the near lens.
import { call, paint, st, view } from './lib.mjs';
await call('dry_canvas');
await paint('filbert', '#8c5c42', 15, [st([[178, 238], [204, 241], [232, 236], [256, 230]])], { load: 1, note: 'Quieting the line under the chin' });
await paint('filbert', '#b5825e', 10, [st([[160, 232], [190, 236], [226, 233]])], { load: 0.7, opacity: 0.8 });
await paint('round', '#55322a', 7, [st([[184, 236.5, 0.5], [206, 238.5, 0.7], [230, 233, 0.5], [262, 226, 0.5]])], { opacity: 0.7 });
await paint('ink', '#e6c36e', 4, [
  st([[153, 127], [173, 122], [193, 127], [195, 141], [190, 154], [172, 157], [156, 152], [152, 140], [153, 127]].map(([x, y]) => [x, y, 0.75])),
  st([[195, 133, 0.7], [202, 129, 0.7], [209, 132, 0.7]]),
], { note: 'Restating the glasses' });
await view(process.argv[2]);
