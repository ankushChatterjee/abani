/**
 * ENGINE CONTRACT — implemented by src/renderer/engine/index.ts, consumed by src/renderer/app.
 * The engine owns one <canvas> whose backing store is exactly the artwork size; the app
 * positions/zooms it with CSS and records it with captureStream().
 */
import type {
  BrushInfo,
  BrushId,
  CanvasInfo,
  CanvasSpec,
  MixRequest,
  PaintRequest,
  SnapshotRequest,
  SurfaceId,
} from '../../shared/protocol';

export interface CursorState {
  /** Canvas px. */
  x: number;
  y: number;
  pressure: number;
  /** Brush diameter in px. */
  size: number;
  /** Direction of travel in radians. */
  angle: number;
  brush: BrushId;
  color: string;
  /** true while the brush touches the canvas. */
  down: boolean;
}

export interface EngineEvents {
  /** Fired every animation frame while a stroke is being painted, and once with down=false when it lifts. */
  cursor: CursorState;
  /** A paint request starts being painted (after waiting in the queue). */
  paintStart: PaintRequest;
  /** All strokes of a paint request are on the canvas. */
  paintEnd: PaintRequest;
  /** Queue went from empty to non-empty / drained. */
  busy: undefined;
  idle: undefined;
  /** Canvas was replaced (newCanvas) — size may have changed. */
  canvas: CanvasInfo;
}

export type PlaybackSpeed = number | 'instant'; // 1 = natural hand speed, 4 = 4x, 'instant' = no animation

export interface PaintEngine {
  /** The display canvas (width/height attributes = artwork size). Append it to the DOM. */
  readonly canvas: HTMLCanvasElement;
  readonly info: CanvasInfo;
  readonly brushes: BrushInfo[];
  readonly surfaces: SurfaceId[];

  /** Replace the canvas. Missing fields fall back to defaults. Clears queue and undo. */
  newCanvas(spec: Partial<CanvasSpec>): CanvasInfo;

  /**
   * Validate and queue strokes; throws synchronously (Error with a helpful message) on bad input.
   * Returns a promise that resolves when they have all been painted.
   */
  paint(req: PaintRequest): Promise<void>;

  /** Strokes queued or in progress. */
  readonly pendingStrokes: number;
  /**
   * Resolves when the queue is empty (immediately if already idle). After `rushAfterMs` of waiting
   * (engine default ~6 s) the rest of the queue is painted without animation, so the wait is bounded.
   */
  whenIdle(opts?: { rushAfterMs?: number }): Promise<void>;

  /** Dry all wet paint so later strokes layer on top instead of smearing. */
  dry(): void;
  /** Undo whole paint() requests. Returns how many were undone. */
  undo(steps?: number): number;

  /** Pigment-mix colors with the same model the canvas uses. Returns '#rrggbb'. */
  mix(req: MixRequest): string;

  /** The lit, final image as seen on screen (encoded). */
  snapshot(req?: SnapshotRequest): Promise<Blob>;

  setSpeed(speed: PlaybackSpeed): void;
  readonly speed: PlaybackSpeed;

  on<K extends keyof EngineEvents>(event: K, cb: (payload: EngineEvents[K]) => void): () => void;

  destroy(): void;
}

/** Throws with a readable message if WebGL2 / float render targets are unavailable. */
export type CreateEngine = (opts?: { spec?: Partial<CanvasSpec>; speed?: PlaybackSpeed }) => PaintEngine;
