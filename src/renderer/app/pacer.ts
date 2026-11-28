// "Flow" pacing. An agent paints in bursts and thinks in between, so at a fixed speed the canvas is
// frozen most of the time. The pacer stretches each burst to last about as long as the artist's usual
// pause, so there is nearly always a brush moving. It hurries when the artist is waiting on the canvas
// (view_canvas and friends block until the queue is painted), so it never slows the agent down much.
import type { PaintRequest, StrokePoint } from '../../shared/protocol';
import type { PaintEngine } from '../engine/api';

const MIN_SPEED = 0.6;
const MAX_SPEED = 8;
const TICK_MS = 200;

/** Seconds the engine takes to paint a stroke at 1x (mirrors the engine's own hand-speed rule). */
function strokeSeconds(s: StrokePoint[]): number {
  let L = 0;
  for (let i = 1; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  const paint = s.length < 2 ? 0.12 : Math.max(0.06, L / Math.min(1200, Math.max(600, 450 + 0.5 * L)));
  return paint + 0.14; // plus the lift to the next stroke
}

export class LivePacer {
  private active = false;
  /** Estimated 1x seconds of each queued paint request, oldest first. */
  private jobs: number[] = [];
  /** 1x seconds already spent on jobs[0]. */
  private progress = 0;
  private painting = false;
  private speed = 1;
  private lastQueuedAt = 0;
  /** Typical pause between bursts, seconds (learned). */
  private thinkGap = 10;
  private hurry = false;
  private timer = 0;
  private lastTick = 0;

  constructor(private engine: PaintEngine) {
    engine.on('paintStart', () => {
      this.painting = true;
      this.progress = 0;
    });
    engine.on('paintEnd', () => {
      this.jobs.shift();
      this.progress = 0;
      this.painting = false;
    });
    engine.on('idle', () => {
      this.jobs = [];
      this.painting = false;
    });
    engine.on('canvas', () => {
      this.jobs = [];
      this.painting = false;
    });
  }

  get on(): boolean {
    return this.active;
  }

  setActive(on: boolean): void {
    this.active = on;
    clearInterval(this.timer);
    if (on) {
      this.speed = 1;
      this.engine.setSpeed(1);
      this.lastTick = performance.now();
      this.timer = window.setInterval(() => this.tick(), TICK_MS);
    }
  }

  /** A paint request was accepted into the engine queue. */
  queued(req: PaintRequest): void {
    this.jobs.push(req.strokes.reduce((a, s) => a + strokeSeconds(s), 0));
    const now = performance.now();
    if (this.lastQueuedAt) {
      const gap = (now - this.lastQueuedAt) / 1000;
      // short gaps are calls within one burst; only real pauses teach us the artist's rhythm
      if (gap > 2.5) this.thinkGap = Math.min(40, Math.max(4, this.thinkGap * 0.6 + Math.min(gap, 60) * 0.4));
    }
    this.lastQueuedAt = now;
  }

  /** The artist is blocked until the queue is painted: finish soon. */
  setHurry(on: boolean): void {
    this.hurry = on;
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (!this.active) return;
    if (this.painting) this.progress = Math.min(this.jobs[0] ?? 0, this.progress + dt * this.speed);
    const remaining = Math.max(0, this.jobs.reduce((a, b) => a + b, 0) - this.progress);
    if (remaining <= 0) return;
    let target = remaining / this.thinkGap;
    if (this.hurry) target = Math.max(target, remaining / 2.5, 2);
    target = Math.min(MAX_SPEED, Math.max(MIN_SPEED, target));
    // ease towards the target so the hand never lurches
    this.speed += (target - this.speed) * 0.3;
    this.engine.setSpeed(Math.round(this.speed * 100) / 100);
  }
}
