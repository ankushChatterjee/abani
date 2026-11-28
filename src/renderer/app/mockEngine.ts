/**
 * Mock PaintEngine: a plain 2D-canvas stand-in for the WebGL engine so the observer UI can be
 * developed and exercised without it. Strokes are animated polylines (Catmull-Rom smoothed) with a
 * few cheap per-brush looks. Implements the full PaintEngine contract.
 */
import type { CursorState, EngineEvents, PaintEngine, PlaybackSpeed } from '../engine/api';
import type {
  BrushId,
  BrushInfo,
  CanvasInfo,
  CanvasSpec,
  MixRequest,
  PaintRequest,
  SnapshotRequest,
  StrokePoint,
  SurfaceId,
} from '../../shared/protocol';

export const MOCK_BRUSHES: BrushInfo[] = [
  { id: 'round', name: 'Round', medium: 'oil', description: 'General purpose round bristle brush.', defaultSize: 18, minSize: 2, maxSize: 80 },
  { id: 'flat', name: 'Flat', medium: 'oil', description: 'Broad blocky strokes with a chisel edge.', defaultSize: 28, minSize: 4, maxSize: 120 },
  { id: 'filbert', name: 'Filbert', medium: 'oil', description: 'Soft-edged organic strokes.', defaultSize: 24, minSize: 4, maxSize: 100 },
  { id: 'fan', name: 'Fan', medium: 'oil', description: 'Sparse bristles for foliage and texture.', defaultSize: 40, minSize: 10, maxSize: 140 },
  { id: 'palette_knife', name: 'Palette knife', medium: 'oil', description: 'Thick impasto slabs with hard edges.', defaultSize: 36, minSize: 8, maxSize: 160 },
  { id: 'dry_brush', name: 'Dry brush', medium: 'oil', description: 'Little paint; catches only the tooth.', defaultSize: 30, minSize: 6, maxSize: 120 },
  { id: 'wash', name: 'Wash', medium: 'watercolor', description: 'Large transparent watercolour wash.', defaultSize: 90, minSize: 20, maxSize: 300 },
  { id: 'watercolor_round', name: 'Watercolour round', medium: 'watercolor', description: 'Watercolour detail brush.', defaultSize: 16, minSize: 2, maxSize: 60 },
  { id: 'ink', name: 'Ink pen', medium: 'ink', description: 'Crisp opaque pressure-tapered line.', defaultSize: 4, minSize: 1, maxSize: 20 },
  { id: 'charcoal', name: 'Charcoal', medium: 'dry', description: 'Grainy dry medium.', defaultSize: 10, minSize: 2, maxSize: 40 },
  { id: 'airbrush', name: 'Airbrush', medium: 'oil', description: 'Soft sprayed gradient.', defaultSize: 60, minSize: 8, maxSize: 300 },
  { id: 'blender', name: 'Blender', medium: 'none', description: 'Smears and softens wet paint.', defaultSize: 30, minSize: 6, maxSize: 120 },
];

const SURFACES: SurfaceId[] = ['linen', 'cotton', 'cold_press', 'hot_press', 'smooth'];
const DEFAULT_SPEC: CanvasSpec = { width: 1536, height: 1152, surface: 'linen', ground: '#f4efe4' };
const HEX = /^#[0-9a-fA-F]{6}$/;
/** Natural hand speed, canvas px per second at speed 1. */
const HAND_SPEED = 900;

type Listener = (payload: never) => void;

interface Job {
  req: PaintRequest;
  info: BrushInfo;
  size: number;
  paths: { x: number; y: number; p: number }[][];
  stroke: number;
  /** Distance travelled along current stroke path (index in samples, fractional). */
  pos: number;
  resolve: () => void;
  started: boolean;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

/** Dense Catmull-Rom sampling (~every 2 px). */
function sample(points: StrokePoint[]): { x: number; y: number; p: number }[] {
  const pts = points.map((q) => ({ x: q[0], y: q[1], p: q[2] ?? 0.7 }));
  if (pts.length === 1) return [pts[0]];
  const out: { x: number; y: number; p: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const n = Math.max(2, Math.ceil(len / 2));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y), p: p1.p + (p2.p - p1.p) * t });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export class MockEngine implements PaintEngine {
  readonly canvas: HTMLCanvasElement;
  readonly brushes = MOCK_BRUSHES;
  readonly surfaces = SURFACES;
  private ctx: CanvasRenderingContext2D;
  private spec: CanvasSpec = { ...DEFAULT_SPEC };
  private strokeCount = 0;
  private undoStack: ImageData[] = [];
  private queue: Job[] = [];
  private listeners = new Map<string, Set<Listener>>();
  private idleWaiters: (() => void)[] = [];
  private raf = 0;
  private last = 0;
  private _speed: PlaybackSpeed = 1;
  private wasBusy = false;
  private seed = 1;

  constructor(opts?: { spec?: Partial<CanvasSpec>; speed?: PlaybackSpeed }) {
    this.canvas = document.createElement('canvas');
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    if (opts?.speed !== undefined) this._speed = opts.speed;
    this.newCanvas(opts?.spec ?? {});
  }

  get info(): CanvasInfo {
    return { ...this.spec, undoDepth: this.undoStack.length, strokeCount: this.strokeCount };
  }
  get speed(): PlaybackSpeed {
    return this._speed;
  }
  get pendingStrokes(): number {
    return this.queue.reduce((n, j) => n + (j.paths.length - j.stroke), 0);
  }

  newCanvas(spec: Partial<CanvasSpec>): CanvasInfo {
    const w = Math.round(spec.width ?? DEFAULT_SPEC.width);
    const h = Math.round(spec.height ?? DEFAULT_SPEC.height);
    if (!(w >= 256 && w <= 2048 && h >= 256 && h <= 2048)) throw new Error('width and height must be 256..2048');
    if (spec.ground && !HEX.test(spec.ground)) throw new Error('ground must be #rrggbb');
    if (spec.surface && !SURFACES.includes(spec.surface)) throw new Error(`surface must be one of ${SURFACES.join(', ')}`);
    for (const j of this.queue) j.resolve();
    this.queue = [];
    this.spec = {
      width: w,
      height: h,
      surface: spec.surface ?? DEFAULT_SPEC.surface,
      ground: spec.ground ?? DEFAULT_SPEC.ground,
      ...(spec.title ? { title: spec.title } : {}),
    };
    this.canvas.width = w;
    this.canvas.height = h;
    this.strokeCount = 0;
    this.undoStack = [];
    this.paintGround();
    this.emit('canvas', this.info);
    this.checkIdle();
    return this.info;
  }

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  private paintGround(): void {
    const { ctx } = this;
    const { width: w, height: h } = this.spec;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.spec.ground;
    ctx.fillRect(0, 0, w, h);
    // faint weave so it reads as a surface
    ctx.globalAlpha = 0.018;
    ctx.fillStyle = '#000';
    const step = this.spec.surface === 'smooth' ? 0 : this.spec.surface === 'linen' ? 3 : 5;
    if (step) {
      for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += step) ctx.fillRect(x, 0, 1, h);
    }
    ctx.globalAlpha = 1;
  }

  paint(req: PaintRequest): Promise<void> {
    const info = MOCK_BRUSHES.find((b) => b.id === req.brush);
    if (!info) throw new Error(`Unknown brush '${req.brush}'. Use one of: ${MOCK_BRUSHES.map((b) => b.id).join(', ')}`);
    if (req.brush !== 'blender' && !HEX.test(req.color)) throw new Error(`color must be '#rrggbb', got '${req.color}'`);
    if (!Array.isArray(req.strokes) || req.strokes.length === 0) throw new Error('strokes must be a non-empty array');
    for (const s of req.strokes) {
      if (!Array.isArray(s) || s.length === 0) throw new Error('each stroke needs at least one point');
      for (const p of s) if (!Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite)) throw new Error('points are [x, y] or [x, y, pressure]');
    }
    const size = Math.max(info.minSize, Math.min(info.maxSize, req.size ?? info.defaultSize));
    return new Promise<void>((resolve) => {
      this.queue.push({ req, info, size, paths: req.strokes.map(sample), stroke: 0, pos: 0, resolve, started: false });
      if (!this.wasBusy) {
        this.wasBusy = true;
        this.emit('busy', undefined);
      }
      this.kick();
    });
  }

  whenIdle(): Promise<void> {
    if (this.queue.length === 0) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  dry(): void {}

  undo(steps = 1): number {
    let n = 0;
    while (n < steps && this.undoStack.length) {
      const img = this.undoStack.pop()!;
      this.ctx.putImageData(img, 0, 0);
      n++;
    }
    return n;
  }

  mix(req: MixRequest): string {
    if (!req.colors?.length) throw new Error('colors required');
    let r = 0, g = 0, b = 0, t = 0;
    for (const c of req.colors) {
      if (!HEX.test(c.color)) throw new Error(`bad color ${c.color}`);
      const [cr, cg, cb] = hexToRgb(c.color);
      // multiply-ish blend in linear-ish space to fake subtractive mixing
      r += Math.sqrt(cr / 255) * c.parts;
      g += Math.sqrt(cg / 255) * c.parts;
      b += Math.sqrt(cb / 255) * c.parts;
      t += c.parts;
    }
    return rgbToHex((r / t) ** 2 * 255, (g / t) ** 2 * 255, (b / t) ** 2 * 255);
  }

  async snapshot(req: SnapshotRequest = {}): Promise<Blob> {
    const reg = req.region ?? { x: 0, y: 0, width: this.spec.width, height: this.spec.height };
    const maxEdge = req.maxEdge ?? 1024;
    const k = Math.min(1, maxEdge / Math.max(reg.width, reg.height));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(reg.width * k));
    out.height = Math.max(1, Math.round(reg.height * k));
    const c = out.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(this.canvas, reg.x, reg.y, reg.width, reg.height, 0, 0, out.width, out.height);
    const mime = req.mime ?? 'image/jpeg';
    return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), mime, req.quality ?? 0.9));
  }

  setSpeed(speed: PlaybackSpeed): void {
    this._speed = speed;
  }

  on<K extends keyof EngineEvents>(event: K, cb: (payload: EngineEvents[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb as Listener);
    return () => set!.delete(cb as Listener);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.listeners.clear();
  }

  private emit<K extends keyof EngineEvents>(event: K, payload: EngineEvents[K]): void {
    const set = this.listeners.get(event);
    if (set) for (const cb of set) (cb as (p: EngineEvents[K]) => void)(payload);
  }

  private kick(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.schedule();
  }

  /** rAF, with a timer fallback so the mock keeps painting in throttled/background views. */
  private schedule(): void {
    let fired = false;
    const run = () => {
      if (fired) return;
      fired = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timer);
      this.frame(performance.now());
    };
    const rafId = requestAnimationFrame(run);
    const timer = setTimeout(run, 50);
    this.raf = rafId || 1;
  }

  private frame = (now: number): void => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const instant = this._speed === 'instant';
    // samples are ~2px apart
    let budget = instant ? Infinity : (HAND_SPEED * (this._speed as number) * dt) / 2;
    let cursor: CursorState | null = null;

    while (this.queue.length && budget > 0) {
      const job = this.queue[0];
      if (!job.started) {
        job.started = true;
        this.undoStack.push(this.ctx.getImageData(0, 0, this.spec.width, this.spec.height));
        if (this.undoStack.length > 12) this.undoStack.shift();
        this.emit('paintStart', job.req);
      }
      const path = job.paths[job.stroke];
      const from = Math.floor(job.pos);
      const to = Math.min(path.length - 1, Math.floor(job.pos + budget));
      budget -= to - from + 1;
      this.drawSegment(job, path, from, to);
      job.pos = to;
      const pt = path[to];
      const prev = path[Math.max(0, to - 1)];
      cursor = {
        x: pt.x, y: pt.y, pressure: pt.p, size: job.size * (0.5 + pt.p * 0.6),
        angle: Math.atan2(pt.y - prev.y, pt.x - prev.x), brush: job.req.brush, color: job.req.color, down: true,
      };
      if (to >= path.length - 1) {
        job.stroke++;
        job.pos = 0;
        this.strokeCount++;
        this.emit('cursor', { ...cursor, down: false });
        cursor = null;
        if (job.stroke >= job.paths.length) {
          this.queue.shift();
          this.emit('paintEnd', job.req);
          job.resolve();
        } else if (!instant) {
          // brush lifts between strokes: small pause
          budget = Math.min(budget, 0);
        }
      }
    }
    if (cursor) this.emit('cursor', cursor);
    if (this.queue.length) this.schedule();
    else this.checkIdle();
  };

  private checkIdle(): void {
    if (this.queue.length) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const w of waiters) w();
    if (this.wasBusy) {
      this.wasBusy = false;
      this.emit('idle', undefined);
    }
  }

  private drawSegment(job: Job, path: { x: number; y: number; p: number }[], from: number, to: number): void {
    const { ctx } = this;
    const { req, info, size } = job;
    const opacity = req.opacity ?? 1;
    const load = req.load ?? 0.7;
    const color = req.brush === 'blender' ? '#888888' : req.color;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    const medium = info.medium;
    let alpha = opacity * (0.55 + load * 0.45);
    if (medium === 'watercolor') alpha *= 0.22;
    if (req.brush === 'blender') alpha = 0.04;
    if (req.brush === 'airbrush') alpha *= 0.06;
    ctx.globalAlpha = alpha;
    if (path.length === 1) {
      ctx.beginPath();
      ctx.arc(path[0].x, path[0].y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    const start = Math.max(1, from);
    for (let i = start; i <= to; i++) {
      const a = path[i - 1];
      const b = path[i];
      const w = size * (0.45 + b.p * 0.65);
      if (req.brush === 'charcoal' || req.brush === 'dry_brush') {
        const n = req.brush === 'charcoal' ? 5 : 9;
        for (let k = 0; k < n; k++) {
          const r = (this.rand() - 0.5) * w;
          const r2 = (this.rand() - 0.5) * w;
          ctx.fillRect(b.x + r, b.y + r2, 1.6, 1.6);
        }
      } else if (req.brush === 'fan') {
        const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
        ctx.lineWidth = 1.4;
        for (let k = -3; k <= 3; k++) {
          const ox = Math.cos(ang) * k * (w / 7);
          const oy = Math.sin(ang) * k * (w / 7);
          ctx.beginPath();
          ctx.moveTo(a.x + ox, a.y + oy);
          ctx.lineTo(b.x + ox, b.y + oy);
          ctx.stroke();
        }
      } else if (req.brush === 'flat' || req.brush === 'palette_knife') {
        ctx.lineCap = 'butt';
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else {
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

export function createMockEngine(opts?: { spec?: Partial<CanvasSpec>; speed?: PlaybackSpeed }): PaintEngine {
  return new MockEngine(opts);
}

export type { BrushId };
