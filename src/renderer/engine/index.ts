/** Paint engine: implements PaintEngine (api.ts) on WebGL2. */
import type { BrushId, CanvasInfo, CanvasSpec, MixRequest, PaintRequest, SnapshotRequest, SurfaceId } from '../../shared/protocol';
import type { CreateEngine, CursorState, EngineEvents, PaintEngine, PlaybackSpeed } from './api';
import { BRUSH_BASE, BRUSH_INFO, registerBrush, type BrushParams } from './brushes';
import { type GL, type Rect, createContext, enableExtensions, quadVAO, rect, isEmpty, unionInto, clipRect, copyRect } from './gl';
import { PaintPass, VS_DAB, type StrokeUniforms } from './paintpass';
import { Watercolor } from './watercolor';
import { Display } from './display';
import { SurfaceBaker, SURFACES, SURFACE_LOOK } from './surface';
import { UndoStack } from './undo';
import { validatePaint, type ValidPaint } from './validate';
import { TileMask, TileDrawer, TILE } from './tiles';
import { DabList, DAB_STRIDE, D_R, D_U, D_X, D_Y, D_TX, D_TY, D_P, buildStroke } from './stroke';
import { paintFromSrgb, transparentFromSrgb, parseHex, srgbToReflectance, mixSrgb, toHex } from './pigment';

const DEFAULT_SPEC: CanvasSpec = { width: 1536, height: 1152, surface: 'linen', ground: '#f4efe4' };
const INSTANT_DABS_PER_FRAME = 60000;
/** How long to wait for requestAnimationFrame before running the frame from a timer instead. */
const FALLBACK_FRAME_MS = 100;
/** Longest step one frame may simulate. Frames from the fallback timer come ~100 ms apart, so a tight
 *  clamp would make an off-screen window paint at half speed (or slower under App Nap). */
const MAX_FRAME_DT = 0.25;
/** A whenIdle() waiter gets at most this long of animated painting; then the rest is painted at once,
 *  so a blocking tool call (view_canvas, undo, save...) never waits on a long queue. */
const IDLE_RUSH_AFTER_MS = 6000;
const lostError = () => new Error('The WebGL context was lost, so painting is paused. Reload the window (View > Reload) to recover.');

interface Job {
  req: PaintRequest;
  v: ValidPaint;
  resolve: () => void;
  su: StrokeUniforms;
  stroke: number;
}

type Phase = 'idle' | 'lift' | 'stroke';

export interface EngineStats {
  /** CPU time spent in the last frame's tick (ms). */
  cpuMs: number;
  /** With syncTiming on: CPU + GPU time of the last frame (blocks on the GPU, debug only). */
  syncMs: number;
  dabs: number;
  displayPx: number;
  wet: boolean;
}

/**
 * Brush-pack tips often sit small in the middle of a big black square and rarely reach full white.
 * Crop to the mark (square, so its proportions survive) and stretch it to full strength, so the
 * brush size the agent asks for is the size of the mark it gets.
 */
async function fitTip(src: ImageBitmap): Promise<ImageBitmap> {
  const N = 512;
  const c = new OffscreenCanvas(N, N);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(src, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N);
  const px = d.data;
  let max = 0;
  for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i]);
  if (max < 8) return src;
  const thr = max * 0.06;
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (px[(y * N + x) * 4] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const side = Math.min(N, Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.08) + 4);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const sx = Math.round(Math.min(N - side, Math.max(0, cx - side / 2))), sy = Math.round(Math.min(N - side, Math.max(0, cy - side / 2)));
  const k = 255 / max;
  for (let i = 0; i < px.length; i += 4) { const v = Math.min(255, px[i] * k); px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return createImageBitmap(c, sx, sy, side, side, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' });
}

export const createEngine: CreateEngine = (opts = {}) => new Engine(opts.spec ?? {}, opts.speed ?? 1);

class Engine implements PaintEngine {
  readonly canvas: HTMLCanvasElement;
  readonly brushes = BRUSH_INFO;
  readonly surfaces: SurfaceId[] = SURFACES.slice();
  /** Debug: block on the GPU each frame to measure real frame cost. */
  syncTiming = false;
  readonly stats: EngineStats = { cpuMs: 0, syncMs: 0, dabs: 0, displayPx: 0, wet: false };

  private gl!: GL;
  private quad!: WebGLVertexArrayObject;
  private pp!: PaintPass;
  private wc!: Watercolor;
  private disp!: Display;
  private baker!: SurfaceBaker;
  private undoStack!: UndoStack;
  private surf: WebGLTexture | null = null;
  private ground = new Float32Array(8);
  private look = SURFACE_LOOK.linen;

  private spec: CanvasSpec = { ...DEFAULT_SPEC };
  private strokeCount = 0;
  private _speed: PlaybackSpeed;
  private queue: Job[] = [];
  private job: Job | null = null;
  private phase: Phase = 'idle';
  private dabs = new DabList();
  private emitted = 0;
  private t = 0;
  private dur = 0;
  private liftFrom = [0, 0];
  private liftTo = [0, 0];
  private firstChunk = true;
  /** Display tiles to redraw; Ω tiles copied for the current stroke; scratch list of fresh tiles. */
  private dirty!: TileMask;
  private omegaTiles!: TileMask;
  private undoTouched!: TileMask;
  private fresh!: TileMask;
  private drawer!: TileDrawer;
  private frameRect = rect();
  private tileRect = rect();
  private busy = false;
  private simTime = 0;
  private raf = 0;
  /** Timer that runs the frame if requestAnimationFrame does not fire (hidden or occluded window). */
  private fallback = 0;
  private last = 0;
  private lost = false;
  private idleWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];
  /** Paint the rest of the queue instantly: a caller has waited long enough. Cleared when idle. */
  private rush = false;
  private rushTimer = 0;
  private listeners = new Map<keyof EngineEvents, ((p: never) => void)[]>();
  private cursor: CursorState = { x: 0, y: 0, pressure: 0, size: 0, angle: 0, brush: 'round', color: '#000000', down: false };
  private syncPx = new Uint8Array(4);

  constructor(spec: Partial<CanvasSpec>, speed: PlaybackSpeed) {
    this._speed = speed;
    this.canvas = document.createElement('canvas');
    this.canvas.addEventListener('webglcontextlost', this.onLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    this.gl = createContext(this.canvas);
    this.initGL();
    this.warmUp();
    this.newCanvas(spec);
    void this.loadImportedBrushes();
  }

  /** Tip/grain images of imported brushes, kept so they can be re-uploaded after a context loss. */
  private brushImages = new Map<string, { shape: ImageBitmap | null; grain: ImageBitmap | null }>();

  /**
   * Brushes imported from brush packs (scripts/import-brushset.mjs) live outside the app bundle; the
   * server lists them at /api/brushes. Missing server or no brushes: nothing to do.
   */
  private async loadImportedBrushes() {
    let list: { params: Partial<BrushParams> & { info: BrushParams['info'] }; shape?: string; grain?: string }[];
    try {
      const r = await fetch(new URL('/api/brushes', location.origin));
      if (!r.ok) return;
      list = (await r.json()).brushes ?? [];
    } catch {
      return;
    }
    const img = async (url?: string) => {
      if (!url) return null;
      try {
        const r = await fetch(new URL(url, location.origin));
        return r.ok ? await createImageBitmap(await r.blob()) : null;
      } catch {
        return null;
      }
    };
    for (const b of list) {
      const [rawShape, grain] = await Promise.all([img(b.shape), img(b.grain)]);
      const shape = rawShape ? await fitTip(rawShape) : null;
      const params: BrushParams = { ...BRUSH_BASE, ...b.params, info: b.params.info };
      this.brushImages.set(params.info.id, { shape, grain });
      if (!this.lost) this.pp.setBrushTextures(params.info.id as BrushId, shape, grain);
      registerBrush(params);
    }
  }

  /** Exercise every pipeline once so GPU shader/pipeline compilation does not hitch the first strokes. */
  private warmUp() {
    const speed = this._speed;
    this.newCanvas({ width: 256, height: 256 });
    this._speed = 'instant';
    for (const brush of ['round', 'wash', 'ink'] as BrushId[]) this.paint({ brush, color: '#808080', strokes: [[[20, 20], [60, 40]]] });
    this.debugPump(6);
    this.dry();
    this.undo(3);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.syncPx);
    this._speed = speed;
  }

  // ───────────────────────── setup ─────────────────────────

  private initGL() {
    const gl = this.gl;
    this.quad = quadVAO(gl);
    this.pp = new PaintPass(gl, this.quad);
    for (const [id, t] of this.brushImages ?? []) this.pp.setBrushTextures(id as BrushId, t.shape, t.grain);
    this.drawer = new TileDrawer(gl, 4096);
    this.wc = new Watercolor(gl, this.drawer, VS_DAB);
    this.disp = new Display(gl, this.quad, this.drawer);
    this.baker = new SurfaceBaker(gl, this.quad);
    this.undoStack = new UndoStack(gl);
    this.surf = null;
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    this.cancelFrame();
    console.warn('[engine] WebGL context lost; painting is paused until it is restored.');
    const w = this.idleWaiters;
    this.idleWaiters = [];
    w.forEach((x) => x.reject(lostError()));
  };

  private onRestored = () => {
    this.lost = false;
    try {
      enableExtensions(this.gl);
      this.initGL();
      this.newCanvas(this.spec);
      console.warn('[engine] WebGL context restored; the canvas was reset.');
    } catch (err) {
      this.lost = true;
      console.error('[engine] could not restore WebGL context', err);
    }
  };

  get info(): CanvasInfo {
    return { ...this.spec, undoDepth: this.undoStack.depth, strokeCount: this.strokeCount };
  }

  get speed() {
    return this._speed;
  }

  setSpeed(speed: PlaybackSpeed) {
    if (speed !== 'instant' && (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0)) {
      throw new Error(`speed must be a positive number or 'instant' (got ${JSON.stringify(speed)}).`);
    }
    this._speed = speed;
  }

  get pendingStrokes() {
    let n = 0;
    for (const j of this.queue) n += j.v.strokes.length;
    if (this.job) n += this.job.v.strokes.length - this.job.stroke;
    return n;
  }

  newCanvas(partial: Partial<CanvasSpec>): CanvasInfo {
    const spec: CanvasSpec = { ...DEFAULT_SPEC, ...stripUndefined(partial) };
    const dim = (n: unknown, name: string) => {
      if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${name} must be a number of pixels (256..2048).`);
      return Math.round(Math.min(2048, Math.max(256, n)));
    };
    spec.width = dim(spec.width, 'width');
    spec.height = dim(spec.height, 'height');
    if (!SURFACES.includes(spec.surface)) throw new Error(`Unknown surface ${JSON.stringify(spec.surface)}. Valid surfaces: ${SURFACES.join(', ')}.`);
    const g = parseHex(spec.ground);
    if (!g) throw new Error(`Invalid ground ${JSON.stringify(spec.ground)}: use a hex colour like '#f4efe4'.`);

    // drop queued work
    const pending = this.queue;
    this.queue = [];
    if (this.job) pending.unshift(this.job);
    this.job = null;
    this.phase = 'idle';
    pending.forEach((j) => j.resolve());

    this.spec = spec;
    this.strokeCount = 0;
    const gl = this.gl;
    const { width: W, height: H } = spec;
    this.canvas.width = W;
    this.canvas.height = H;
    const cols = Math.ceil(W / TILE), rows = Math.ceil(H / TILE);
    this.dirty = new TileMask(cols, rows);
    this.omegaTiles = new TileMask(cols, rows);
    this.undoTouched = new TileMask(cols, rows);
    this.fresh = new TileMask(cols, rows);
    if (!this.lost) {
      this.pp.resize(W, H);
      this.wc.resize(W, H, cols, rows);
      if (this.surf) gl.deleteTexture(this.surf);
      this.surf = this.baker.bake(spec.surface, W, H, Math.random() * 100);
      this.undoStack.reset(W, H);
      this.pp.reservoirs.forEach((_, id) => this.pp.cleanReservoir(id));
    }
    this.look = SURFACE_LOOK[spec.surface];
    const rho = srgbToReflectance(g);
    for (let i = 0; i < 8; i++) this.ground[i] = rho[i];
    this.dirty.addRect(rect(0, 0, W, H));
    this.flushDisplay();
    this.resolveIdle();
    const info = this.info;
    this.emit('canvas', info);
    return info;
  }

  // ───────────────────────── painting API ─────────────────────────

  paint(req: PaintRequest): Promise<void> {
    const v = validatePaint(req, this.spec.width, this.spec.height);
    const b = v.brush;
    const opacity = v.opacity;
    const conc = b.kind === 'water' ? 1 : 0.015 + 0.985 * Math.pow(opacity, 2.5);
    const p = b.kind === 'water' || b.info.id === 'ink' ? transparentFromSrgb(v.rgb) : paintFromSrgb(v.rgb, b.hiding);
    const K = new Float32Array(8);
    const isBlender = b.info.id === 'blender';
    for (let i = 0; i < 8; i++) K[i] = isBlender ? 0 : p.K[i] * conc;
    const su: StrokeUniforms = {
      brush: b,
      own: { K, S: isBlender ? 0 : p.S * conc },
      cover: opacity,
      seed: Math.random(),
      keep: 0,
      dip: 0,
    };
    const wasIdle = !this.job && this.queue.length === 0;
    return new Promise<void>((resolve) => {
      this.queue.push({ req, v, resolve, su, stroke: 0 });
      if (wasIdle && !this.busy) {
        this.busy = true;
        this.emit('busy', undefined);
      }
      this.schedule();
    });
  }

  whenIdle(opts: { rushAfterMs?: number } = {}): Promise<void> {
    if (!this.job && this.queue.length === 0) return Promise.resolve();
    if (this.lost) return Promise.reject(lostError());
    // a hidden window has no audience to animate for: finish right away
    const after = document.hidden ? 0 : Math.max(0, opts.rushAfterMs ?? IDLE_RUSH_AFTER_MS);
    if (!this.rush && !this.rushTimer && Number.isFinite(after)) {
      // nobody may be watching (hidden window) and the queue may be long: cap the wait
      this.rushTimer = window.setTimeout(() => {
        this.rushTimer = 0;
        if (this.job || this.queue.length) {
          this.rush = true;
          this.schedule();
        }
      }, after);
    }
    return new Promise((resolve, reject) => this.idleWaiters.push({ resolve, reject }));
  }

  dry() {
    if (this.lost) return;
    this.wc.flush(this.pp, this.surf!);
    this.pp.dryAll();
    this.dirty.addRect(rect(0, 0, this.spec.width, this.spec.height));
    this.flushDisplay();
  }

  undo(steps = 1): number {
    if (this.lost) return 0;
    let n = 0;
    for (let i = 0; i < Math.max(1, Math.floor(steps)); i++) {
      const ok = this.undoStack.pop(this.pp.film, this.wc.current, (t, hadWet) => {
        this.wc.restoredTile(t, hadWet, this.simTime);
        this.dirty.push(t);
      });
      if (!ok) break;
      n++;
    }
    if (n) {
      this.flushDisplay();
      this.schedule();
    }
    return n;
  }

  mix(req: MixRequest): string {
    if (!req || !Array.isArray(req.colors) || req.colors.length < 1) throw new Error(`'colors' must be a list of { color, parts }.`);
    const list = req.colors.map((c, i) => {
      const rgb = typeof c?.color === 'string' ? parseHex(c.color) : null;
      if (!rgb) throw new Error(`colors[${i}].color must be a hex string like '#1f4e9a' (got ${JSON.stringify(c?.color)}).`);
      const parts = c.parts ?? 1;
      if (typeof parts !== 'number' || !Number.isFinite(parts) || parts < 0) throw new Error(`colors[${i}].parts must be a non-negative number.`);
      return { rgb, parts };
    });
    if (list.every((c) => c.parts === 0)) throw new Error('At least one colour needs parts > 0.');
    return toHex(mixSrgb(list.filter((c) => c.parts > 0)));
  }

  async snapshot(req: SnapshotRequest = {}): Promise<Blob> {
    const { width: W, height: H } = this.spec;
    const r = req.region ? rect(req.region.x, req.region.y, req.region.width, req.region.height) : rect(0, 0, W, H);
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) throw new Error('snapshot region must have finite x, y, width, height.');
    clipRect(r, W, H);
    if (isEmpty(r)) throw new Error(`snapshot region lies outside the ${W}x${H} canvas.`);
    const maxEdge = Math.max(16, Math.round(req.maxEdge ?? 1024));
    const s = Math.min(1, maxEdge / Math.max(r.w, r.h));
    const ow = Math.max(1, Math.round(r.w * s)), oh = Math.max(1, Math.round(r.h * s));
    const mime = req.mime ?? 'image/jpeg';
    if (mime !== 'image/jpeg' && mime !== 'image/png') throw new Error(`mime must be 'image/jpeg' or 'image/png'.`);
    if (this.lost) throw new Error('The WebGL context is lost; cannot take a snapshot right now.');
    this.flushDisplay();
    const px = this.disp.readRegion(r, ow, oh, H);
    // OffscreenCanvas, not <canvas>.toBlob(): Chromium encodes toBlob() in idle time between frames,
    // so it never calls back in a hidden or fully covered window, where no frames are produced.
    const c = new OffscreenCanvas(ow, oh);
    const ctx = c.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer), ow, oh), 0, 0);
    return c.convertToBlob({ type: mime, quality: req.quality ?? 0.9 });
  }

  on<K extends keyof EngineEvents>(event: K, cb: (payload: EngineEvents[K]) => void): () => void {
    let list = this.listeners.get(event);
    if (!list) this.listeners.set(event, (list = []));
    const f = cb as (p: never) => void;
    list.push(f);
    return () => {
      const l = this.listeners.get(event);
      if (l) this.listeners.set(event, l.filter((x) => x !== f));
    };
  }

  destroy() {
    this.cancelFrame();
    if (this.rushTimer) clearTimeout(this.rushTimer);
    this.rushTimer = 0;
    this.queue.forEach((j) => j.resolve());
    this.queue = [];
    this.job?.resolve();
    this.job = null;
    this.listeners.clear();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  // ───────────────────────── frame loop ─────────────────────────

  /** Test hook: run n frames of dtMs synchronously (for headless / hidden-page testing). */
  debugPump(n: number, dtMs = 1000 / 60) {
    for (let i = 0; i < n; i++) {
      this.cancelFrame();
      this.tick(this.last + dtMs);
    }
    if (this.job || this.queue.length || this.wc.isWet) this.schedule();
  }

  /** Test hook: film values at a pixel [F0, F1, F2, F3] (and wet [W0..W2]). */
  debugRead(x: number, y: number) {
    const gl = this.gl, out: number[][] = [];
    const sets = [...this.pp.film.single, ...this.wc.current.single];
    for (const fb of sets) {
      const px = new Float32Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, px);
      out.push(Array.from(px, (v) => +v.toFixed(3)));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  private emit<K extends keyof EngineEvents>(event: K, payload: EngineEvents[K]) {
    const list = this.listeners.get(event);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      try {
        (list[i] as (p: EngineEvents[K]) => void)(payload);
      } catch (e) {
        console.error(`[engine] '${event}' listener threw`, e);
      }
    }
  }

  /**
   * Request the next frame. macOS stops requestAnimationFrame for a hidden or fully covered window
   * (even with backgroundThrottling off), which would leave queued strokes undrawn and every
   * whenIdle() waiter hanging. A timer races each rAF so painting keeps going when no frames come.
   */
  private schedule() {
    if (this.raf || this.fallback || this.lost) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    // When rushing (or 'instant'), do not idle between frames waiting for rAF: run them back to back.
    const fast = this.rush || this._speed === 'instant';
    this.fallback = window.setTimeout(this.frame, fast ? 0 : FALLBACK_FRAME_MS);
  }

  private cancelFrame() {
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.fallback) clearTimeout(this.fallback);
    this.raf = 0;
    this.fallback = 0;
  }

  private frame = () => {
    this.cancelFrame();
    try {
      this.tick(performance.now());
    } catch (err) {
      // Never let one bad frame stop the loop: that would leave every whenIdle() waiter hanging.
      console.error('[engine] frame failed; dropping the current paint request', err);
      this.abandonJob();
    }
    if (this.job || this.queue.length || this.wc.isWet) this.schedule();
  };

  /** Give up on the request being painted (after an error) so the queue keeps moving. */
  private abandonJob() {
    const j = this.job;
    this.job = null;
    this.phase = 'idle';
    this.cursor.down = false;
    if (j) {
      this.emit('cursor', this.cursor);
      this.emit('paintEnd', j.req);
      j.resolve();
    }
    if (!this.queue.length) this.resolveIdle();
  }

  private tick(now: number) {
    if (this.lost) return;
    const t0 = performance.now();
    const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const instant = this._speed === 'instant' || this.rush;
    const spd = instant ? 1 : (this._speed as number);
    this.simTime += dt * (instant ? 4 : spd);
    this.stats.dabs = 0;

    if (this.job || this.queue.length) {
      if (instant) this.paintInstant();
      else this.paintAnimated(dt * spd);
    }
    let wet = false;
    if (this.wc.isWet) {
      this.dirty.addAll(this.wc.tiles);
      wet = this.wc.step(dt * (instant ? 4 : spd), this.simTime, this.pp, this.surf!);
    }
    this.stats.wet = wet;
    this.stats.displayPx = this.dirty.n * TILE * TILE;
    this.flushDisplay();
    this.stats.cpuMs = performance.now() - t0;
    if (this.syncTiming) {
      const gl = this.gl;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.syncPx);
      this.stats.syncMs = performance.now() - t0;
    }
  }

  private flushDisplay() {
    if (this.lost || !this.dirty.n || !this.surf) return;
    {
      this.disp.render(
        this.dirty,
        { film: this.pp.film.tex, wet: this.wc.current.tex, surf: this.surf, ground: this.ground, tooth: this.look.tooth, fill: this.look.fill },
        this.spec.width,
        this.spec.height,
      );
    }
    this.dirty.clear();
  }

  /** Start the next job if needed. Returns false when there is nothing to paint. */
  private ensureJob(): boolean {
    if (this.job) return true;
    const j = this.queue.shift();
    if (!j) return false;
    this.job = j;
    this.undoStack.begin();
    this.undoTouched.clear();
    if (j.v.cleanBrush) this.pp.cleanReservoir(j.v.brush.info.id);
    this.emit('paintStart', j.req);
    this.beginLift();
    return true;
  }

  private beginLift() {
    const j = this.job!;
    const p = j.v.strokes[j.stroke][0];
    this.liftFrom[0] = this.cursor.x;
    this.liftFrom[1] = this.cursor.y;
    this.liftTo[0] = p[0];
    this.liftTo[1] = p[1];
    const dist = Math.hypot(p[0] - this.cursor.x, p[1] - this.cursor.y);
    this.phase = 'lift';
    this.t = 0;
    this.dur = this.strokeCount === 0 && j.stroke === 0 ? 0.05 : 0.09 + Math.min(0.25, dist / 5000);
  }

  private beginStroke() {
    const j = this.job!, v = j.v, b = v.brush;
    const first = j.stroke === 0;
    const isBlender = b.info.id === 'blender';
    if (first) {
      j.su.keep = v.cleanBrush ? 0 : 1;
      j.su.dip = isBlender ? 0 : v.cleanBrush ? v.load : v.load * 0.5;
    } else {
      j.su.keep = isBlender ? 0.4 : 0.3;
      j.su.dip = isBlender ? 0 : v.load * 0.8;
    }
    j.su.seed = (j.su.seed + 0.618034) % 1;
    buildStroke(this.dabs, v.strokes[j.stroke], b, v.size, v.load);
    const d = this.dabs;
    this.omegaTiles.clear();
    this.emitted = 0;
    this.firstChunk = true;
    this.phase = 'stroke';
    this.t = 0;
    const L = d.length;
    this.dur = d.press ? 0.12 : Math.max(0.06, L / Math.min(1200, Math.max(600, 450 + 0.5 * L)));
    const c = this.cursor;
    c.brush = b.info.id as BrushId;
    c.color = j.req.color ?? '#000000';
  }

  private endStroke() {
    const j = this.job!;
    this.strokeCount++;
    j.stroke++;
    if (j.stroke < j.v.strokes.length) {
      this.cursor.down = false;
      this.emit('cursor', this.cursor);
      this.beginLift();
      return;
    }
    this.job = null;
    this.phase = 'idle';
    this.cursor.down = false;
    this.emit('cursor', this.cursor);
    this.emit('paintEnd', j.req);
    j.resolve();
    if (!this.queue.length) this.resolveIdle();
  }

  private resolveIdle() {
    if (this.job || this.queue.length) return;
    this.rush = false;
    if (this.rushTimer) clearTimeout(this.rushTimer);
    this.rushTimer = 0;
    const w = this.idleWaiters;
    this.idleWaiters = [];
    w.forEach((x) => x.resolve());
    if (this.busy) {
      this.busy = false;
      this.emit('idle', undefined);
    }
  }

  private paintAnimated(dt: number) {
    let budget = this.pp.maxFrameDabs;
    let guard = 0;
    while (dt > 0 && budget > 0 && guard++ < 8) {
      if (!this.ensureJob()) return;
      if (this.phase === 'lift') {
        this.t += dt;
        const f = Math.min(1, this.t / this.dur);
        const e = f * f * (3 - 2 * f);
        const c = this.cursor;
        c.x = this.liftFrom[0] + (this.liftTo[0] - this.liftFrom[0]) * e;
        c.y = this.liftFrom[1] + (this.liftTo[1] - this.liftFrom[1]) * e;
        c.down = false;
        if (f < 1) {
          this.emit('cursor', c);
          return;
        }
        dt = this.t - this.dur;
        this.beginStroke();
        continue;
      }
      this.t += dt;
      const f = Math.min(1, this.t / this.dur);
      const ease = 0.35 * f + 0.65 * f * f * f * (f * (f * 6 - 15) + 10);
      const d = this.dabs;
      const target = f >= 1 ? Infinity : d.length * ease;
      let k1 = this.emitted;
      const max = Math.min(d.count, this.emitted + budget);
      while (k1 < max && d.data[k1 * DAB_STRIDE + D_U] <= target) k1++;
      budget -= k1 - this.emitted;
      this.drawRange(this.emitted, k1);
      if (k1 >= d.count) {
        dt = Math.max(0, this.t - this.dur);
        this.endStroke();
        if (!this.job) dt = 0;
        continue;
      }
      return;
    }
  }

  private paintInstant() {
    let budget = INSTANT_DABS_PER_FRAME;
    const t0 = performance.now();
    while (budget > 0 && performance.now() - t0 < 14) {
      if (!this.ensureJob()) return;
      if (this.phase === 'lift') this.beginStroke();
      const d = this.dabs;
      while (this.emitted < d.count) {
        const k1 = Math.min(d.count, this.emitted + this.pp.maxFrameDabs);
        budget -= k1 - this.emitted;
        this.drawRange(this.emitted, k1);
      }
      this.endStroke();
    }
  }

  /**
   * Before dabs touch a tile for the first time: save it for undo (this request) and copy it into Ω
   * (this stroke). Water spreads, so watercolour saves a margin around the dabs.
   */
  private prepareTiles(fr: Rect, water: boolean) {
    const f = this.fresh, tr = this.tileRect;
    f.clear();
    copyRect(tr, fr);
    if (water) clipRect(tr, this.spec.width, this.spec.height, 32);
    // undo: every tile the request may change
    this.undoTouched.addRect(tr, f);
    for (let k = 0; k < f.n; k++) {
      const i = f.list[k];
      this.undoStack.save(i, this.pp.film, this.wc.tiles.bits[i] ? this.wc.current : null);
    }
    f.clear();
    if (water) return;
    this.omegaTiles.addRect(fr, f);
    for (let k = 0; k < f.n; k++) this.pp.snapshotOmega(f.rectOf(f.list[k], this.spec.width, this.spec.height, tr));
    f.clear();
  }

  /** Deposit dabs [k0,k1) of the current stroke and update the cursor. */
  private drawRange(k0: number, k1: number) {
    if (k1 <= k0) return;
    const d = this.dabs.data, j = this.job!;
    const fr = this.frameRect;
    fr.w = fr.h = 0;
    for (let k = k0; k < k1; k++) {
      const o = k * DAB_STRIDE, r = d[o + D_R] * Math.max(1, j.v.brush.aspect) + 2;
      unionInto(fr, d[o + D_X] - r, d[o + D_Y] - r, d[o + D_X] + r, d[o + D_Y] + r);
    }
    clipRect(fr, this.spec.width, this.spec.height, 2);
    if (!isEmpty(fr)) {
      this.prepareTiles(fr, j.v.brush.kind === 'water');
      this.pp.draw(this.dabs, k0, k1, j.su, this.firstChunk, this.surf!, this.look.fill, fr, this.wc, this.simTime);
      this.firstChunk = false;
      this.dirty.addRect(fr);
    }
    this.emitted = k1;
    this.stats.dabs += k1 - k0;
    const o = (k1 - 1) * DAB_STRIDE, c = this.cursor;
    c.x = d[o + D_X];
    c.y = d[o + D_Y];
    c.pressure = d[o + D_P];
    c.size = d[o + D_R] * 2;
    c.angle = Math.atan2(d[o + D_TY], d[o + D_TX]);
    c.down = true;
    this.emit('cursor', c);
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const r: Partial<T> = {};
  for (const k of Object.keys(o ?? {}) as (keyof T)[]) if (o[k] !== undefined) r[k] = o[k];
  return r;
}
