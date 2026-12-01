/**
 * Spots strokes in one paint call that meet end to end. Two stroke ends at the same spot, running off
 * on opposite sides of it, are a butt joint: both ends taper and thin, so the joint stays as a light seam.
 * Painters overlap or stagger stroke ends instead. Returns a hint for the reply, or null.
 */
import type { StrokePoint } from '../shared/protocol';

const MIN_JOINTS = 3;

export function seamHint(strokes: StrokePoint[][], size: number): string | null {
  const tol = Math.max(3, size * 0.35);
  const cos35 = Math.cos((35 * Math.PI) / 180);
  // each end: position and unit direction pointing into the stroke, away from the end
  const ends: { x: number; y: number; dx: number; dy: number; s: number }[] = [];
  strokes.forEach((st, s) => {
    if (st.length < 2) return;
    const into = (a: StrokePoint, b: StrokePoint) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return { dx: dx / l, dy: dy / l };
    };
    const n = st.length;
    ends.push({ x: st[0][0], y: st[0][1], ...into(st[0], st[1]), s });
    ends.push({ x: st[n - 1][0], y: st[n - 1][1], ...into(st[n - 1], st[n - 2]), s });
  });
  // bucket ends on a grid of the tolerance so the pair search stays near-linear
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / tol)},${Math.floor(y / tol)}`;
  ends.forEach((e, i) => {
    const k = key(e.x, e.y);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  const joints: { x: number; y: number }[] = [];
  const used = new Uint8Array(ends.length);
  ends.forEach((e, i) => {
    if (used[i]) return;
    const gx = Math.floor(e.x / tol), gy = Math.floor(e.y / tol);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      for (const j of grid.get(`${gx + ox},${gy + oy}`) ?? []) {
        if (j <= i || used[j] || ends[j].s === e.s) continue;
        const f = ends[j];
        if (Math.hypot(f.x - e.x, f.y - e.y) > tol) continue;
        if (e.dx * f.dx + e.dy * f.dy > -cos35) continue; // must run off on opposite sides
        used[i] = used[j] = 1;
        joints.push({ x: (e.x + f.x) / 2, y: (e.y + f.y) / 2 });
        return;
      }
    }
  });
  if (joints.length < MIN_JOINTS) return null;
  const at = joints.slice(0, 3).map((j) => `(${Math.round(j.x)}, ${Math.round(j.y)})`).join(', ');
  return `Note: ${joints.length} strokes meet end to end, e.g. at ${at}. Butt-joined ends taper and leave a light seam; overlap the ends, stagger them, or make one continuous stroke.`;
}
