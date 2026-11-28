/**
 * SHARED CONTRACT — the single source of truth between the three parts of the app:
 *
 *   MCP client (any AI agent)
 *        │  MCP over Streamable HTTP  (http://127.0.0.1:PORT/mcp)
 *        ▼
 *   server  (src/server)      — relay: validates tool input, forwards commands, saves files
 *        │  WebSocket JSON    (ws://127.0.0.1:PORT/studio)
 *        ▼
 *   renderer app (src/renderer/app)  — observer UI, command dispatch, recording
 *        │  PaintEngine interface (src/renderer/engine/api.ts)
 *        ▼
 *   paint engine (src/renderer/engine) — WebGL2 pigment + brush simulation
 *
 * All canvas state lives in the renderer (on the GPU). The server holds none.
 * Do not change this file without the orchestrator's say-so; three teams build against it.
 */

export const APP_NAME = 'abani';
export const DEFAULT_PORT = 7337;
export const WS_PATH = '/studio';
export const MCP_PATH = '/mcp';

// ───────────────────────────── Canvas ─────────────────────────────

/** Painting surface. Affects tooth (dry-brush, granulation) and the lit look. */
export type SurfaceId = 'linen' | 'cotton' | 'cold_press' | 'hot_press' | 'smooth';

export interface CanvasSpec {
  /** Pixels. 256..2048 each. Default 1536 x 1152. */
  width: number;
  height: number;
  surface: SurfaceId;
  /** Ground (primer) color as #rrggbb. Default warm white '#f4efe4'. */
  ground: string;
  title?: string;
}

export interface CanvasInfo extends CanvasSpec {
  /** Number of undoable paint actions currently on the stack. */
  undoDepth: number;
  /** Total strokes painted since newCanvas. */
  strokeCount: number;
}

// ───────────────────────────── Brushes ─────────────────────────────

export type BrushId =
  | 'round' // round bristle oil brush: general purpose, visible bristle streaks
  | 'flat' // flat bristle: broad blocky strokes, chisel edge, direction-aware
  | 'filbert' // rounded flat: soft-edged organic strokes
  | 'fan' // fan brush: sparse separated bristles, foliage / texture / soft blending
  | 'palette_knife' // thick impasto slabs, hard edges, scraping
  | 'dry_brush' // little paint, catches only the canvas tooth
  | 'wash' // large watercolor wash: transparent, flows, soft wet edges
  | 'watercolor_round' // watercolor detail brush: transparent, edge-darkening
  | 'ink' // ink pen / liner: crisp opaque line, pressure-tapered
  | 'charcoal' // charcoal / pencil: grainy dry medium
  | 'airbrush' // soft sprayed gradient, no texture
  | 'blender'; // deposits no paint: smears / softens wet paint

export type Medium = 'oil' | 'watercolor' | 'ink' | 'dry' | 'none';

/** Static description of a brush, shown to the AI and in the observer UI. */
export interface BrushInfo {
  id: BrushId;
  name: string;
  medium: Medium;
  description: string; // one or two sentences for the AI: what it is good for
  defaultSize: number; // px diameter
  minSize: number;
  maxSize: number;
}

// ───────────────────────────── Painting ─────────────────────────────

/**
 * A stroke point: [x, y] or [x, y, pressure]. Canvas pixels, origin top-left,
 * x right, y down. Pressure 0..1 (default 0.7). The engine fits a smooth
 * (centripetal Catmull-Rom) curve through the points, so a handful of points
 * describes a flowing stroke. A single point is a dab.
 */
export type StrokePoint = [number, number] | [number, number, number];

export interface PaintRequest {
  brush: BrushId;
  /** '#rrggbb'. Ignored by 'blender'. */
  color: string;
  /** Brush diameter in px. Default: the brush's defaultSize. */
  size?: number;
  /** 0..1 how much paint is loaded on the brush (thickness / how long before it runs dry). Default 0.7. */
  load?: number;
  /** 0..1 how opaque/strong the deposit is; low = thinned glaze. Default 1. */
  opacity?: number;
  /**
   * true (default): brush is cleaned and loaded with `color` before the first stroke.
   * false: keep whatever paint the brush carried from the previous call (dirty brush), adding `color` on top.
   */
  cleanBrush?: boolean;
  /** One or more strokes painted in order with the same brush + color. */
  strokes: StrokePoint[][];
  /** Optional short artist's note shown to human observers ("blocking in the sky"). */
  note?: string;
  /** Optional stage of the plan (see share_intent) these strokes belong to; lights up when they start painting. */
  stage?: string;
}

export interface MixRequest {
  /** Two or more paints with relative amounts. */
  colors: { color: string; parts: number }[];
}

export interface SnapshotRequest {
  /** Crop in canvas px. Default: whole canvas. */
  region?: { x: number; y: number; width: number; height: number };
  /** Longest edge of the returned image in px. Default 1024. */
  maxEdge?: number;
  /** Default 'image/jpeg'. */
  mime?: 'image/jpeg' | 'image/png';
  /** JPEG quality 0..1. Default 0.9. */
  quality?: number;
}

export interface SnapshotResult {
  mime: string;
  /** base64, no data: prefix */
  data: string;
  width: number;
  height: number;
}

// ───────────────────── Server → renderer commands (WebSocket) ─────────────────────

/**
 * Every command is JSON `{ id, cmd, params }`; the renderer answers
 * `{ id, ok: true, result }` or `{ id, ok: false, error }`.
 *
 * Timing rules (so humans can watch while the AI keeps working):
 *  - 'paint' is acknowledged as soon as the strokes are validated and QUEUED; they animate afterwards.
 *  - 'snapshot', 'export', 'undo', 'dry', 'new_canvas', 'info' first wait for the paint queue to drain.
 */
export interface CommandMap {
  info: { params: Record<string, never>; result: StudioInfo };
  new_canvas: { params: Partial<CanvasSpec> & { credit?: Credit }; result: CanvasInfo };
  paint: { params: PaintRequest; result: { queuedStrokes: number; pendingStrokes: number } };
  mix: { params: MixRequest; result: { color: string } };
  snapshot: { params: SnapshotRequest; result: SnapshotResult };
  dry: { params: Record<string, never>; result: { ok: true } };
  undo: { params: { steps?: number }; result: { undone: number; undoDepth: number } };
  /** Renderer renders the full-resolution PNG, POSTs it to /api/save, and returns the saved path. */
  export: { params: { title?: string; artist?: string; credit?: Credit }; result: { path: string } };
}

export type CommandName = keyof CommandMap;

export interface CommandMessage<C extends CommandName = CommandName> {
  id: number;
  cmd: C;
  params: CommandMap[C]['params'];
}

export type ResponseMessage =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

/** First message the renderer sends after the socket opens. */
/**
 * Sent on connect and again whenever the window's visibility changes. The server routes commands to
 * the best studio, not merely the newest: a visible window first, the desktop app before a browser tab
 * (browsers throttle hidden tabs to a crawl), most recent hello as the tie-break.
 */
export interface HelloMessage {
  hello: 'studio';
  /** 'app' when this is the abani desktop window; 'browser' for a studio opened in a web browser. */
  host?: 'app' | 'browser';
  /** document.visibilityState === 'visible'. */
  visible?: boolean;
}

// ───────────────────── Presence: what the artist is doing between strokes ─────────────────────

/** MCP tool names, as the agent calls them. */
export type ToolName = 'get_studio' | 'new_canvas' | 'share_intent' | 'paint' | 'mix_colors' | 'view_canvas' | 'dry_canvas' | 'undo' | 'save_artwork';

/**
 * Server → renderer notifications: JSON with an `event` field and no id; never answered.
 * They let the observer UI show that the artist is looking, mixing or thinking even when no stroke is moving.
 */
export type StudioEvent =
  | {
      event: 'tool';
      tool: ToolName;
      phase: 'start' | 'end';
      /** start: what the artist chose to say aloud. */
      thought?: string;
      /** start of view_canvas: the area being studied (canvas px). */
      region?: { x: number; y: number; width: number; height: number };
      /** end: whether the call succeeded. */
      ok?: boolean;
      /** end of mix_colors: the pigments and what they made. */
      mix?: { colors: string[]; result: string };
    }
  | { event: 'intent'; idea: string; stages: string[] }
  /** The audience's reactions / request were just handed to the artist in a tool result. */
  | { event: 'heard'; reactions: number; request?: string };

/** Renderer → server: a human observer reacts or asks for something. Delivered with the artist's next tool result. */
export interface AudienceMessage {
  audience: { reaction?: true; request?: string };
}

export interface StudioInfo {
  app: string;
  canvas: CanvasInfo;
  brushes: BrushInfo[];
  surfaces: SurfaceId[];
  /** Strokes still queued / animating. */
  pendingStrokes: number;
}

// ───────────────────────────── Gallery ─────────────────────────────

/** Who painted the current canvas. Sent with new_canvas / export; the renderer keeps it with the canvas. */
export interface Credit {
  /** Model name as the agent reported it, e.g. 'Claude Sonnet 5.5'. */
  model?: string;
  /** Artist credit if different from the model. */
  artist?: string;
  /** MCP client application, e.g. { name: 'claude-code', version: '2.1.0' }. */
  client?: { name: string; version?: string };
}

/** What the renderer knows about the painting session it is saving. */
export interface ArtworkSessionMeta {
  /** Stable id of the canvas (one per newCanvas); re-saving the same canvas updates one gallery entry. */
  canvasId: string;
  title: string;
  width: number;
  height: number;
  surface: SurfaceId;
  ground: string;
  /** ISO time the canvas was created. */
  startedAt: string;
  /** Milliseconds the brush was actually painting. */
  paintMs: number;
  strokeCount: number;
  /** Strokes per brush id. */
  brushes: Partial<Record<BrushId, number>>;
  /** Paint colours used, most recent first, de-duplicated (max 24). */
  palette: string[];
  /** The AI's artist notes, oldest first (max 40). */
  notes: string[];
}

/** POST /api/gallery/add — body JSON. `image` is the path /api/save returned; `thumb` a base64 JPEG. */
export interface GalleryAddRequest {
  image: string;
  thumb: string;
  meta: ArtworkSessionMeta;
  /** Who pressed save: the AI through save_artwork, or a human from the studio UI. */
  savedBy: 'agent' | 'observer';
  credit?: Credit;
}

export interface GalleryItem extends ArtworkSessionMeta {
  id: string;
  /** Model that painted it, as the agent reported it, e.g. 'Claude Sonnet 5.5'. Absent if unknown. */
  model?: string;
  /** Artist credit if different from the model. */
  artist?: string;
  /** MCP client application, e.g. { name: 'claude-code', version: '2.1.0' }. */
  client?: { name: string; version?: string };
  savedAt: string;
  savedBy: 'agent' | 'observer';
  /** Medium as written on the wall label ("Oil and ink on linen"); derived from brushes when absent. */
  medium?: string;
  /** File name of the full-resolution PNG in the output folder. */
  file: string;
  /** Absolute path, for reveal. */
  path: string;
  /** URLs served by this server. */
  imageUrl: string;
  thumbUrl: string;
}

// ───────────────────────────── HTTP (renderer → server) ─────────────────────────────
//
// GET  /api/gallery                 → { items: GalleryItem[] }  (newest first; entries whose PNG is gone are hidden)
// POST /api/gallery/add             → GalleryItem
// GET  /api/gallery/image/<id>      → the PNG
// GET  /api/gallery/thumb/<id>      → the JPEG thumbnail


/**
 * POST /api/save?kind=image|video&name=<file name with extension>
 *   body: raw bytes.  →  200 { path: string }   (written under the output directory)
 * GET  /api/status  →  { app, port, mcpUrl, outputDir, studioConnected: boolean }
 * POST /api/reveal  body { path }  → reveals a saved file in Finder (Electron only; 204/501)
 */
export interface StatusResponse {
  app: string;
  port: number;
  mcpUrl: string;
  outputDir: string;
  studioConnected: boolean;
}
