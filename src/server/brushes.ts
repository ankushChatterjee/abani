/**
 * Imported brush packs. `scripts/import-brushset.mjs` writes one folder per brush:
 *   <brushesDir>/<set>/<brush>/brush.json  (+ shape.png, grain.png)
 * They stay on this machine (brush packs are licensed to the person who bought them) and are
 * served to the renderer at /api/brushes and /api/brushes/file/<set>/<brush>/<shape|grain>.png.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import { APP_NAME } from '../shared/protocol';

export function defaultBrushesDir(): string {
  return process.env.ABANI_BRUSHES || path.join(os.homedir(), `.${APP_NAME.toLowerCase()}`, 'brushes');
}

const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export interface ImportedBrushEntry {
  params: Record<string, unknown> & { info: { id: string } };
  shape?: string;
  grain?: string;
}

export function listImportedBrushes(dir: string): ImportedBrushEntry[] {
  const out: ImportedBrushEntry[] = [];
  let sets: string[] = [];
  try {
    sets = fs.readdirSync(dir).filter((s) => NAME.test(s)).sort();
  } catch {
    return out;
  }
  for (const set of sets) {
    let brushes: string[] = [];
    try {
      brushes = fs.readdirSync(path.join(dir, set)).filter((b) => NAME.test(b)).sort();
    } catch {
      continue;
    }
    for (const b of brushes) {
      const folder = path.join(dir, set, b);
      try {
        const params = JSON.parse(fs.readFileSync(path.join(folder, 'brush.json'), 'utf8'));
        if (!params?.info?.id || typeof params.info.id !== 'string') continue;
        const e: ImportedBrushEntry = { params };
        if (fs.existsSync(path.join(folder, 'shape.png'))) e.shape = `/api/brushes/file/${set}/${b}/shape.png`;
        if (fs.existsSync(path.join(folder, 'grain.png'))) e.grain = `/api/brushes/file/${set}/${b}/grain.png`;
        out.push(e);
      } catch {
        // unreadable brush: skip it
      }
    }
  }
  return out;
}

/** Serve one tip/grain image. Returns false when the path is not a brush file. */
export function serveBrushFile(dir: string, pathname: string, res: ServerResponse): boolean {
  const m = /^\/api\/brushes\/file\/([^/]+)\/([^/]+)\/(shape|grain)\.png$/.exec(pathname);
  if (!m || !NAME.test(m[1]) || !NAME.test(m[2])) return false;
  const file = path.join(dir, m[1], m[2], `${m[3]}.png`);
  if (!fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
  return true;
}
