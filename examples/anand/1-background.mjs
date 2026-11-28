// Stage 1 — a chessboard bent into still-water ripples radiating from the sitter's mind.
import { call, paint, arc, hexLerp, HEAD, W, H, S, view } from './lib.mjs';

await call('new_canvas', { width: W, height: H, surface: 'linen', ground: '#18223f', title: 'The Still Mind — Viswanathan Anand' });

const [cx, cy] = HEAD;
const radii = [62, 96, 132, 172, 216, 264, 318, 378, 446, 524, 612];
const SECTORS = 24, dA = (Math.PI * 2) / SECTORS;
const BRUSH = 54; // canvas px

for (let k = 0; k < radii.length - 1; k++) {
  const r0 = radii[k], r1 = radii[k + 1], t = k / (radii.length - 2);
  // near the head: luminous sea-green and pale gold; far away: deep indigo
  const light = hexLerp(hexLerp('#e6d49a', '#5fa3a6', Math.min(1, t * 2.2)), '#27407a', Math.max(0, t * 1.5 - 0.5));
  const dark = hexLerp(hexLerp('#8dbfae', '#2f6f86', Math.min(1, t * 2.2)), '#121a40', Math.max(0, t * 1.5 - 0.5));
  const groups = { [light]: [], [dark]: [] };
  const nArcs = Math.max(2, Math.round(((r1 - r0) * S) / (BRUSH * 0.55)));
  for (let s = 0; s < SECTORS; s++) {
    const a0 = s * dA + k * 0.04, a1 = a0 + dA; // slight twist ring to ring
    const am = (a0 + a1) / 2, rm = (r0 + r1) / 2;
    const mx = (cx + Math.cos(am) * rm) * S, my = (cy + Math.sin(am) * rm) * S;
    if (mx < -90 || mx > W + 90 || my < -90 || my > H + 90) continue;
    const color = (s + k) % 2 ? light : dark;
    for (let i = 0; i < nArcs; i++) {
      const r = r0 + ((i + 0.5) / nArcs) * (r1 - r0);
      const pad = (BRUSH * 0.32) / S / r; // keep cell edges legible
      groups[color].push(arc(cx, cy, r, a0 + pad, a1 - pad, 4, 0.8));
    }
  }
  for (const [color, strokes] of Object.entries(groups)) {
    if (strokes.length) await paint('flat', color, BRUSH, strokes, { load: 0.9, note: k === 0 ? 'A chessboard, bent into ripples around a quiet mind' : undefined });
  }
}

// the glow at the centre of the ripples (mostly hidden by the head later; it rims the silhouette)
const glow = [];
for (let r = 12; r < 62; r += 11) glow.push(arc(cx, cy, r, 0, Math.PI * 2, 12, 0.8));
await paint('filbert', '#f3e3ae', 60, glow, { load: 0.9, note: 'Light at the centre' });

// soften the board a touch so it sits back like water
const soft = [];
for (const r of radii.slice(1, -2)) for (let q = 0; q < 4; q++) soft.push(arc(cx, cy, r, q * 1.57 + 0.2, q * 1.57 + 1.5, 6, 0.45));
await paint('blender', '#000000', 40, soft, { note: 'Letting the ripples soften' });

await view(process.argv[2]);
console.log('stage 1 done');
