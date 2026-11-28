#!/usr/bin/env node
// Import Procreate brushes (.brushset or .brush) into abani as texture brushes.
//
//   node scripts/import-brushset.mjs <file.brushset|file.brush> [--out dir] [--name set-name] [--medium dry|paint]
//
// Each brush's own tip image (Shape.png) and grain (Grain.png) are copied, downsized to 512 px, into
// <out>/<set>/<brush>/ next to a brush.json with abani brush parameters mapped from the Procreate
// settings. Default <out> is ~/.abani/brushes (or $ABANI_BRUSHES); the running app picks brushes up on
// its next start. Brush packs are licensed to you, so they live on this machine, not in the repo.
//
// Not imported: textures that ship inside the Procreate app (the file only names them, e.g.
// "Brush-Preset-Ink.jpg"), single-stamp brushes, and dual-brush secondaries. They are reported.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ───────────── args ─────────────
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const SRC = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (!SRC || !fs.existsSync(SRC)) {
  console.error('Usage: node scripts/import-brushset.mjs <file.brushset|file.brush> [--out dir] [--name set-name] [--medium dry|paint]');
  process.exit(1);
}
const OUT = path.resolve(opt('out', process.env.ABANI_BRUSHES || path.join(os.homedir(), '.abani', 'brushes')));

// ───────────── binary plist (bplist00) ─────────────
function parseBplist(buf) {
  if (buf.subarray(0, 8).toString('latin1') !== 'bplist00') throw new Error('not a binary plist');
  const t = buf.subarray(buf.length - 32);
  const offSize = t[6], refSize = t[7];
  const num = Number(t.readBigUInt64BE(8)), top = Number(t.readBigUInt64BE(16)), tableOff = Number(t.readBigUInt64BE(24));
  const uint = (o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + buf[o + i]; return v; };
  const offs = Array.from({ length: num }, (_, i) => uint(tableOff + i * offSize, offSize));
  const UID = Symbol('uid');
  const obj = (ref) => {
    let o = offs[ref];
    const m = buf[o], hi = m >> 4, lo = m & 15;
    const len = () => {
      if (lo !== 15) return [lo, o + 1];
      const n = 1 << (buf[o + 1] & 15);
      return [uint(o + 2, n), o + 2 + n];
    };
    switch (hi) {
      case 0: return lo === 8 ? false : lo === 9 ? true : null;
      case 1: { const n = 1 << lo; return n === 8 ? Number(buf.readBigInt64BE(o + 1)) : uint(o + 1, n); }
      case 2: return lo === 2 ? buf.readFloatBE(o + 1) : buf.readDoubleBE(o + 1);
      case 3: return buf.readDoubleBE(o + 1);
      case 4: { const [n, s] = len(); return buf.subarray(s, s + n); }
      case 5: { const [n, s] = len(); return buf.subarray(s, s + n).toString('latin1'); }
      case 6: { const [n, s] = len(); return buf.subarray(s, s + n * 2).swap16().toString('utf16le'); }
      case 8: return { [UID]: uint(o + 1, lo + 1) };
      case 10: { const [n, s] = len(); return Array.from({ length: n }, (_, i) => obj(uint(s + i * refSize, refSize))); }
      case 13: {
        const [n, s] = len(), r = {};
        for (let i = 0; i < n; i++) r[obj(uint(s + i * refSize, refSize))] = obj(uint(s + (n + i) * refSize, refSize));
        return r;
      }
      default: return null;
    }
  };
  const root = obj(top);
  return { root, UID };
}

/** NSKeyedArchiver → the root object's fields, with UID references resolved one level deep. */
function readArchive(file) {
  const { root, UID } = parseBplist(fs.readFileSync(file));
  const objs = root.$objects;
  const deref = (v) => (v && typeof v === 'object' && UID in v ? objs[v[UID]] : v);
  const top = deref(root.$top.root);
  const out = {};
  for (const [k, v] of Object.entries(top)) out[k] = deref(v);
  return out;
}

function readPlist(file) {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8).toString('latin1') === 'bplist00') return parseBplist(buf).root;
  return JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', file]).toString());
}

// ───────────── unpack ─────────────
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'abani-brushset-'));
execFileSync('unzip', ['-q', '-o', SRC, '-d', work]);
let folders = [];
let setName = path.basename(SRC).replace(/\.(brushset|brush)$/i, '');
if (fs.existsSync(path.join(work, 'brushset.plist'))) {
  const bs = readPlist(path.join(work, 'brushset.plist'));
  if (typeof bs.name === 'string' && bs.name.trim()) setName = bs.name;
  folders = (bs.brushes ?? []).map((id) => path.join(work, id)).filter((d) => fs.existsSync(path.join(d, 'Brush.archive')));
} else if (fs.existsSync(path.join(work, 'Brush.archive'))) {
  folders = [work];
}
setName = opt('name', setName);
const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'brushes';
const setSlug = slug(setName);
const label = setName.replace(/[_\s]+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim() || setSlug;
const medium = opt('medium', /pencil|crayon|charcoal|graphite|pastel|chalk/i.test(setName) ? 'dry' : 'paint');

// ───────────── map Procreate settings → abani brush ─────────────
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function mapBrush(b, id, name, hasShape, hasGrain) {
  const pOpacity = num(b.paintOpacity, 1), glazed = num(b.dynamicsGlazedFlow, 1);
  const pressSize = num(b.dynamicsPressureSize, 0), pressOp = num(b.dynamicsPressureOpacity, 0);
  const common = {
    shape: 0, aspect: 1, hardness: 1, ragged: 0,
    spacing: clamp(num(b.plotSpacing, 0.02) * 3, 0.03, 0.6),
    scatter: clamp(num(b.plotJitter, 0) * 0.45, 0, 1.2),
    rotRandom: b.shapeRandomise ? 1 : clamp(Math.abs(num(b.shapeScatter, 0)) / 2, 0, 1),
    hueJitter: clamp(num(b.dynamicsJitterHue, 0) * 2.5, 0, 0.6),
    grainDepth: hasGrain ? clamp(num(b.grainDepth, 1), 0, 1) : 0,
    grainScale: clamp(256 * num(b.textureScale, 1), 48, 1400),
    minSizeP: clamp(1 - 0.9 * pressSize, 0.08, 1),
    sizeP: 0.8,
    flowP: 0.3 + 1.5 * pressOp,
    taperIn: clamp(num(b.pencilTaperStartLength, 0) * 4, 0, 3),
    taperOut: clamp(num(b.pencilTaperEndLength, 0) * 4, 0, 3),
    taperW: clamp(num(b.pencilTaperSize, 0), 0, 1),
    bristle: 0, streaks: 0, gaps: 0, scrape: 0, ridge: 0,
  };
  const dry = {
    kind: 'direct', medium: 'dry', sizes: [16, 2, 160],
    coverage: clamp(0.5 + 0.45 * pOpacity, 0.3, 0.98), thick: 0.12, hiding: 14, displace: 0.15,
    pick: 0, run: 0, grain: 0.7, contact: 0.65, gloss: 0, wet: 0.3, lift: 0, jitter: 0,
  };
  const paint = {
    kind: 'oil', medium: 'oil', sizes: [40, 4, 320],
    coverage: clamp(0.5 + 0.5 * pOpacity * glazed, 0.3, 0.99), thick: 0.6, hiding: 24, displace: 0.85,
    bristle: 0.15, streaks: 1, pick: 0.06, run: 0.03, grain: 0, contact: 1, gloss: 0.12, wet: 1, lift: 0.3, jitter: 0.2, unmix: 0.6,
  };
  const m = medium === 'dry' ? dry : paint;
  const { sizes, medium: med, ...rest } = m;
  const tex = [hasShape && 'its own tip', hasGrain && 'its own grain'].filter(Boolean).join(' and ');
  return {
    ...common, ...rest,
    info: {
      id, name, medium: med,
      description: `Imported ${medium === 'dry' ? 'dry-media' : 'paint'} brush from the "${label}" set${b.authorName ? ` by ${String(b.authorName).trim()}` : ''}, with ${tex}. ${medium === 'dry' ? 'Grainy, textured marks; build up by layering.' : 'Textured paint strokes that mix with wet paint.'}`,
      defaultSize: sizes[0], minSize: sizes[1], maxSize: sizes[2],
    },
  };
}

function resizePng(src, dst) {
  execFileSync('sips', ['-Z', '512', '-s', 'format', 'png', src, '--out', dst], { stdio: 'ignore' });
}

// ───────────── import ─────────────
const report = [];
let n = 0;
fs.mkdirSync(path.join(OUT, setSlug), { recursive: true });
for (const dir of folders) {
  const b = readArchive(path.join(dir, 'Brush.archive'));
  const rawName = typeof b.name === 'string' ? b.name.trim() : '';
  const shapeFile = path.join(dir, 'Shape.png'), grainFile = path.join(dir, 'Grain.png');
  const hasShape = fs.existsSync(shapeFile), hasGrain = fs.existsSync(grainFile);
  const missing = [
    !hasShape && typeof b.bundledShapePath === 'string' && b.bundledShapePath !== '$null' && `tip "${b.bundledShapePath}"`,
    !hasGrain && typeof b.bundledGrainPath === 'string' && b.bundledGrainPath !== '$null' && `grain "${b.bundledGrainPath}"`,
  ].filter(Boolean);
  const shown = rawName || `(unnamed #${folders.indexOf(dir) + 1})`;
  if (num(b.plotSpacing, 0) >= 1) { report.push(`skip  ${shown}: single-stamp brush (signature/credit card), not a painting brush`); continue; }
  if (!hasShape && !hasGrain) { report.push(`skip  ${shown}: uses only Procreate's built-in ${missing.join(' and ') || 'textures'}, which are not in the file`); continue; }
  n++;
  const bslug = slug(rawName) !== 'brushes' && rawName ? slug(rawName) : String(n);
  const id = `${setSlug}_${bslug}`.slice(0, 64);
  const name = `${label} ${rawName || n}`;
  const dst = path.join(OUT, setSlug, bslug);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  if (hasShape) resizePng(shapeFile, path.join(dst, 'shape.png'));
  if (hasGrain) resizePng(grainFile, path.join(dst, 'grain.png'));
  fs.writeFileSync(path.join(dst, 'brush.json'), JSON.stringify(mapBrush(b, id, name, hasShape, hasGrain), null, 2));
  report.push(`ok    ${id}${missing.length ? `  (Procreate built-in ${missing.join(', ')} not available; abani's own texture used instead)` : ''}`);
}
fs.rmSync(work, { recursive: true, force: true });
console.log(`${label} → ${path.join(OUT, setSlug)}`);
for (const l of report) console.log('  ' + l);
console.log(n ? `Imported ${n} brush${n > 1 ? 'es' : ''}. Restart abani (or reload its window) to use them.` : 'Nothing importable in this file.');
