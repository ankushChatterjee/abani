/** Paint-daub swatches: a small organic blob of paint, unique per colour (seeded by its hex). */
import { hashString, luminance } from './util';

function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function blobPath(cx: number, cy: number, r: number, rand: () => number, n = 9, wobble = 0.14): string {
  const pts: [number, number][] = [];
  const rot = rand() * Math.PI * 2;
  const stretch = 1 + (rand() - 0.3) * 0.22;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const rr = r * (1 + (rand() - 0.5) * 2 * wobble);
    pts.push([cx + Math.cos(a) * rr * stretch, cy + Math.sin(a) * rr]);
  }
  // closed Catmull-Rom → cubic Bézier
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d + 'Z';
}

/** SVG markup for a daub of `hex`, drawn in a 40×40 box. */
export function daubSvg(hex: string, cls = 'daub'): string {
  const rand = rng(hashString(hex.toLowerCase()));
  const body = blobPath(20, 20.5, 14.5, rand);
  const ridge = blobPath(18.5 + rand() * 2, 19 + rand() * 2, 8.5, rand, 7, 0.2);
  const lum = luminance(hex);
  const rimOpacity = lum < 0.08 ? 0.35 : 0.22;
  const rim = lum < 0.08 ? '#ffffff' : '#000000';
  const hl = 0.28 + (1 - lum) * 0.18;
  return `<svg class="${cls}" viewBox="0 0 40 40" aria-hidden="true">
    <path d="${body}" fill="${hex}" stroke="${rim}" stroke-opacity="${rimOpacity}" stroke-width=".8"/>
    <path d="${ridge}" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="1.2"/>
    <path d="M12.5 14.5c1.6-2.6 4.4-4 7.3-4" fill="none" stroke="#fff" stroke-opacity="${hl.toFixed(2)}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="24.5" cy="13.8" r="1" fill="#fff" fill-opacity="${(hl * 0.7).toFixed(2)}"/>
  </svg>`;
}
