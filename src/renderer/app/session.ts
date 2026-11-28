// Tracks what happens on the current canvas (brushes, colours, notes, painting time) so a saved
// artwork can hang in the gallery with its story, and publishes saves to the gallery.
import type { ArtworkSessionMeta, BrushId, Credit, GalleryAddRequest } from '../../shared/protocol';
import type { PaintEngine } from '../engine/api';
import { blobToBase64, serverOrigin } from './studio';

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

class SessionTracker {
  private canvasId = newId();
  private startedAt = new Date().toISOString();
  private brushes: Partial<Record<BrushId, number>> = {};
  private palette: string[] = [];
  private notes: string[] = [];
  private busyAcc = 0;
  private busySince = 0;
  /** Who painted this canvas, as reported through MCP. */
  credit: Credit = {};

  constructor(private engine: PaintEngine) {
    engine.on('canvas', () => this.reset());
    engine.on('busy', () => (this.busySince = performance.now()));
    engine.on('idle', () => {
      if (this.busySince) this.busyAcc += performance.now() - this.busySince;
      this.busySince = 0;
    });
    engine.on('paintStart', (req) => {
      this.brushes[req.brush] = (this.brushes[req.brush] ?? 0) + req.strokes.length;
      if (req.brush !== 'blender') {
        const c = req.color.toLowerCase();
        this.palette = [c, ...this.palette.filter((x) => x !== c)].slice(0, 24);
      }
      if (req.note && this.notes[this.notes.length - 1] !== req.note) this.notes = [...this.notes, req.note].slice(-40);
    });
  }

  private reset(): void {
    this.canvasId = newId();
    this.startedAt = new Date().toISOString();
    this.brushes = {};
    this.palette = [];
    this.notes = [];
    this.credit = {};
    this.busyAcc = 0;
    if (this.busySince) this.busySince = performance.now();
  }

  meta(title?: string): ArtworkSessionMeta {
    const i = this.engine.info;
    return {
      canvasId: this.canvasId,
      title: title || i.title || 'Untitled',
      width: i.width,
      height: i.height,
      surface: i.surface,
      ground: i.ground,
      startedAt: this.startedAt,
      paintMs: Math.round(this.busyAcc + (this.busySince ? performance.now() - this.busySince : 0)),
      strokeCount: i.strokeCount,
      brushes: { ...this.brushes },
      palette: [...this.palette],
      notes: [...this.notes],
    };
  }
}

const trackers = new WeakMap<PaintEngine, SessionTracker>();

/** Start tracking as early as possible (before the first paint) so nothing is missed. */
export function trackSession(engine: PaintEngine): SessionTracker {
  let t = trackers.get(engine);
  if (!t) trackers.set(engine, (t = new SessionTracker(engine)));
  return t;
}

/** Remember who is painting this canvas; later fields win, earlier ones are kept. */
export function creditSession(engine: PaintEngine, credit: Credit | undefined): void {
  if (!credit) return;
  const t = trackSession(engine);
  t.credit = { ...t.credit, ...credit };
}

/** Hang a just-saved PNG in the gallery. Throws if the server refuses it. */
export async function publishToGallery(engine: PaintEngine, imagePath: string, savedBy: 'agent' | 'observer', title?: string): Promise<void> {
  const thumb = await engine.snapshot({ mime: 'image/jpeg', maxEdge: 900, quality: 0.88 });
  const t = trackSession(engine);
  const body: GalleryAddRequest = { image: imagePath, thumb: await blobToBase64(thumb), meta: t.meta(title), savedBy, credit: t.credit };
  const res = await fetch(`${serverOrigin()}/api/gallery/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Gallery refused the artwork (${res.status}): ${await res.text().catch(() => '')}`);
}
