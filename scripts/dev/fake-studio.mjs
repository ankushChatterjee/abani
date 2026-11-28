// Throwaway fake renderer: connects to the server's WebSocket, says hello, answers commands with canned data.
// node scripts/dev/fake-studio.mjs   (env ABANI_PORT)
import { deflateSync } from 'node:zlib';
import WebSocket from 'ws';

const port = process.env.ABANI_PORT || 7337;

function crc32(buf) {
  let c, crc = ~0;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 255) / w; raw[o + 1] = (y * 255) / h; raw[o + 2] = 128;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const canvas = { width: 1536, height: 1152, surface: 'linen', ground: '#f4efe4', undoDepth: 0, strokeCount: 0 };
let pending = 0;
const brushes = ['round', 'flat'].map((id) => ({ id, name: id, medium: 'oil', description: `fake ${id} brush`, defaultSize: 40, minSize: 4, maxSize: 200 }));

const ws = new WebSocket(`ws://127.0.0.1:${port}/studio`);
ws.on('open', () => ws.send(JSON.stringify({ hello: 'studio' })));
ws.on('message', async (raw) => {
  const { id, cmd, params } = JSON.parse(raw.toString());
  const ok = (result) => ws.send(JSON.stringify({ id, ok: true, result }));
  const err = (error) => ws.send(JSON.stringify({ id, ok: false, error }));
  console.error('cmd', cmd, JSON.stringify(params).slice(0, 160));
  switch (cmd) {
    case 'info': return ok({ app: 'abani', canvas, brushes, surfaces: ['linen', 'cotton', 'cold_press', 'hot_press', 'smooth'], pendingStrokes: pending });
    case 'new_canvas': Object.assign(canvas, params, { strokeCount: 0, undoDepth: 0 }); return ok(canvas);
    case 'paint':
      if (params.note === 'FAIL') return err('Unknown brush "banana"');
      canvas.strokeCount += params.strokes.length; canvas.undoDepth++;
      return ok({ queuedStrokes: params.strokes.length, pendingStrokes: 3 });
    case 'mix': return ok({ color: '#3a8f4c' });
    case 'snapshot': { const w = 64, h = 48; return ok({ mime: 'image/png', data: png(w, h).toString('base64'), width: w, height: h }); }
    case 'dry': return ok({ ok: true });
    case 'undo': canvas.undoDepth = Math.max(0, canvas.undoDepth - (params.steps ?? 1)); return ok({ undone: params.steps ?? 1, undoDepth: canvas.undoDepth });
    case 'export': {
      const r = await fetch(`http://127.0.0.1:${port}/api/save?kind=image&name=${encodeURIComponent((params.title || 'fake') + '.png')}`, { method: 'POST', body: png(32, 32) });
      return r.ok ? ok(await r.json()) : err(`save failed ${r.status}`);
    }
    default: return err(`unknown cmd ${cmd}`);
  }
});
ws.on('close', () => { console.error('closed'); process.exit(0); });
ws.on('error', (e) => { console.error('ws error', e.message); process.exit(1); });
