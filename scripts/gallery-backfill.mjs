// Hang artworks saved before the gallery existed. Writes <output>/.gallery/<id>.json + <id>.jpg directly.
//   node scripts/gallery-backfill.mjs entries.json
// entries.json: [{ "file": "Name.png", "model": "...", "title": "...", ...any ArtworkSessionMeta fields }]
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = process.env.ABANI_OUTPUT || path.join(os.homedir(), 'Pictures', 'abani');
const dir = path.join(OUT, '.gallery');
fs.mkdirSync(dir, { recursive: true });
const existing = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')));

for (const e of JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))) {
  const image = path.join(OUT, e.file);
  if (!fs.existsSync(image)) { console.error(`skip (missing): ${e.file}`); continue; }
  if (existing.some((x) => x.path === image)) { console.error(`skip (already hung): ${e.file}`); continue; }
  const [w, h] = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', image]).toString().match(/\d+(?=\s*$)/gm).map(Number);
  const savedAt = e.savedAt || fs.statSync(image).mtime.toISOString();
  const id = randomUUID();
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', '-Z', '900', image, '--out', path.join(dir, `${id}.jpg`)], { stdio: 'ignore' });
  const entry = {
    canvasId: `backfill-${id.slice(0, 8)}`,
    title: e.title || path.basename(e.file, '.png'),
    width: w, height: h,
    surface: e.surface || 'linen',
    ground: e.ground || '#f4efe4',
    startedAt: e.startedAt || new Date(Date.parse(savedAt) - (e.minutes || 0) * 60000).toISOString(),
    paintMs: e.paintMs || 0,
    strokeCount: e.strokeCount || 0,
    brushes: e.brushes || {},
    palette: e.palette || [],
    notes: e.notes || [],
    id,
    ...(e.model ? { model: e.model } : {}),
    ...(e.client ? { client: e.client } : {}),
    savedAt,
    savedBy: 'agent',
    file: e.file,
    path: image,
  };
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(entry, null, 2));
  console.log(`hung: ${entry.title} (${entry.model || 'unknown model'})`);
}
