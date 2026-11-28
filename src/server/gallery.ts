import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ArtworkSessionMeta, Credit, GalleryAddRequest, GalleryItem } from '../shared/protocol';
import { HttpError } from './save';


type Stored = Omit<GalleryItem, 'imageUrl' | 'thumbUrl'>;

/**
 * Gallery index kept next to the artworks: <outputDir>/.gallery/<id>.json + <id>.jpg.
 * One entry per canvas (canvasId); saving the same canvas again updates it.
 */
export class GalleryStore {
  readonly dir: string;

  constructor(private outputDir: string) {
    this.dir = path.join(outputDir, '.gallery');
  }

  private read(): Stored[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'));
    } catch {
      return [];
    }
    const out: Stored[] = [];
    for (const n of names) {
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8')));
      } catch {
        /* skip a corrupt entry */
      }
    }
    return out;
  }

  list(): GalleryItem[] {
    return this.read()
      .filter((s) => fs.existsSync(s.path))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .map((s) => this.present(s));
  }

  get(id: string): Stored | undefined {
    if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, `${id}.json`), 'utf8'));
    } catch {
      return undefined;
    }
  }

  thumbPath(id: string): string {
    return path.join(this.dir, `${id}.jpg`);
  }

  add(req: GalleryAddRequest): GalleryItem {
    const who = sanitizeCredit(req.credit);
    const image = path.resolve(String(req.image ?? ''));
    if (!image.startsWith(this.outputDir + path.sep) || !/\.png$/i.test(image) || !fs.existsSync(image)) {
      throw new HttpError(400, 'image must be a PNG saved in the output folder');
    }
    const meta = sanitizeMeta(req.meta);
    const thumb = Buffer.from(String(req.thumb ?? ''), 'base64');
    if (thumb.length < 100 || thumb[0] !== 0xff || thumb[1] !== 0xd8) throw new HttpError(400, 'thumb must be a base64 JPEG');

    fs.mkdirSync(this.dir, { recursive: true });
    const existing = this.read().find((s) => s.canvasId === meta.canvasId);
    const id = existing?.id ?? randomUUID();
    const entry: Stored = {
      ...meta,
      id,
      ...(who.model ? { model: who.model } : existing?.model ? { model: existing.model } : {}),
      ...(who.artist ? { artist: who.artist } : existing?.artist ? { artist: existing.artist } : {}),
      ...(who.client ? { client: who.client } : existing?.client ? { client: existing.client } : {}),
      savedAt: new Date().toISOString(),
      savedBy: req.savedBy === 'observer' ? 'observer' : 'agent',
      file: path.basename(image),
      path: image,
    };
    fs.writeFileSync(this.thumbPath(id), thumb);
    fs.writeFileSync(path.join(this.dir, `${id}.json`), JSON.stringify(entry, null, 2));
    return this.present(entry);
  }

  private present(s: Stored): GalleryItem {
    return { ...s, imageUrl: `/api/gallery/image/${s.id}`, thumbUrl: `/api/gallery/thumb/${s.id}` };
  }
}

function sanitizeCredit(c: any): Credit {
  if (!c || typeof c !== 'object') return {};
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const model = s(c.model, 80), artist = s(c.artist, 120), name = s(c.client?.name, 80), version = s(c.client?.version, 40);
  return { ...(model ? { model } : {}), ...(artist ? { artist } : {}), ...(name ? { client: { name, ...(version ? { version } : {}) } } : {}) };
}

const str = (v: unknown, max: number, def = '') => (typeof v === 'string' ? v.slice(0, max) : def);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

function sanitizeMeta(m: any): ArtworkSessionMeta {
  if (!m || typeof m !== 'object' || typeof m.canvasId !== 'string' || !/^[\w-]{6,64}$/.test(m.canvasId)) {
    throw new HttpError(400, 'meta.canvasId is required');
  }
  const brushes: Record<string, number> = {};
  if (m.brushes && typeof m.brushes === 'object') {
    for (const [k, v] of Object.entries(m.brushes)) if (/^[a-z_]{2,24}$/.test(k)) brushes[k] = num(v);
  }
  return {
    canvasId: m.canvasId,
    title: str(m.title, 160, 'Untitled'),
    width: num(m.width),
    height: num(m.height),
    surface: str(m.surface, 20, 'linen') as ArtworkSessionMeta['surface'],
    ground: isHex(m.ground) ? m.ground : '#f4efe4',
    startedAt: str(m.startedAt, 40, new Date().toISOString()),
    paintMs: num(m.paintMs),
    strokeCount: num(m.strokeCount),
    brushes,
    palette: Array.isArray(m.palette) ? m.palette.filter(isHex).slice(0, 24) : [],
    notes: Array.isArray(m.notes) ? m.notes.filter((n: unknown) => typeof n === 'string').map((n: string) => n.slice(0, 200)).slice(-40) : [],
  };
}
