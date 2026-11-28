import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const VIDEO_EXT = new Set(['.webm', '.mp4', '.mov', '.mkv']);
export const MAX_IMAGE_BYTES = 512 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function sanitizeName(name: string, kind: 'image' | 'video'): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  const ext = path.extname(base).toLowerCase();
  const allowed = kind === 'video' ? VIDEO_EXT : IMAGE_EXT;
  if (!allowed.has(ext)) {
    throw new HttpError(400, `Unsupported file extension '${ext}' for kind=${kind}. Allowed: ${[...allowed].join(', ')}`);
  }
  let stem = base
    .slice(0, base.length - ext.length)
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s_]+/, '')
    .trim()
    .slice(0, 100);
  if (!stem) stem = kind === 'video' ? 'recording' : 'painting';
  return stem + ext;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function uniquePath(dir: string, name: string): Promise<string> {
  const ext = path.extname(name);
  const stem = name.slice(0, -ext.length);
  let candidate = path.join(dir, name);
  for (let i = 2; await exists(candidate); i++) candidate = path.join(dir, `${stem}-${i}${ext}`);
  return candidate;
}

/** Streams the request body to a uniquely named file in outputDir and returns the final path. */
export async function saveUpload(req: IncomingMessage, outputDir: string, kind: string, name: string): Promise<string> {
  if (kind !== 'image' && kind !== 'video') throw new HttpError(400, "Query parameter 'kind' must be 'image' or 'video'");
  if (!name) throw new HttpError(400, "Query parameter 'name' (file name with extension) is required");
  const clean = sanitizeName(name, kind);
  const cap = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > cap) throw new HttpError(413, `Body too large (cap ${cap} bytes)`);
  await mkdir(outputDir, { recursive: true });
  const finalPath = await uniquePath(outputDir, clean);
  const tmp = finalPath + `.${process.pid}.part`;
  const out = createWriteStream(tmp, { flags: 'wx' });
  let total = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      let failed = false;
      req.on('data', (chunk: Buffer) => {
        if (failed) return; // keep draining so the 413 can be delivered
        total += chunk.length;
        if (total > cap) {
          failed = true;
          reject(new HttpError(413, `Body too large (cap ${cap} bytes)`));
          return;
        }
        if (!out.write(chunk)) {
          req.pause();
          out.once('drain', () => req.resume());
        }
      });
      req.on('end', () => out.end(() => resolve()));
      req.on('error', reject);
      req.on('aborted', () => reject(new HttpError(400, 'Upload aborted')));
      out.on('error', reject);
    });
    if (total === 0) throw new HttpError(400, 'Empty body');
    await rename(tmp, finalPath);
    return finalPath;
  } catch (e) {
    out.destroy();
    await rm(tmp, { force: true });
    throw e;
  }
}
