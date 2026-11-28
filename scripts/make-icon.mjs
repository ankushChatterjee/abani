// Builds the app icon from a painting made in abani itself.
//
//   node scripts/make-icon.mjs [painting.png]     (default: assets/icon/painting.png)
//
// The painting is cropped square, masked to the macOS squircle (824px in a 1024 frame) with a
// thin inner edge, and written as icon.png, icon-512.png, icon.icns and the renderer favicon.
// Needs rsvg-convert (brew install librsvg); iconutil ships with macOS.
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'assets/icon');
const source = path.join(outDir, 'painting.png');

mkdirSync(outDir, { recursive: true });
const input = process.argv[2] ? path.resolve(process.argv[2]) : source;
if (!existsSync(input)) throw new Error(`no painting at ${input}`);
if (input !== source) copyFileSync(input, source); // keep the source painting with the repo

const b64 = readFileSync(source).toString('base64');
const frame = (viewBox, edge) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBox}">
  <defs><clipPath id="sq"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath></defs>
  <g clip-path="url(#sq)">
    <image x="100" y="100" width="824" height="824" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/png;base64,${b64}"/>
    ${edge ? '<rect x="100" y="100" width="824" height="824" rx="185" fill="none" stroke="#fff" stroke-opacity="0.08" stroke-width="4"/>' : ''}
  </g>
</svg>`;

const svgPath = path.join(outDir, '.frame.svg');
const tightPath = path.join(outDir, '.favicon.svg');
writeFileSync(svgPath, frame('0 0 1024 1024', true));
writeFileSync(tightPath, frame('100 100 824 824', false)); // favicon: no macOS margin, holds up at 16px

const png = (src, size, file) => execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), src, '-o', file]);
try {
  png(svgPath, 1024, path.join(outDir, 'icon.png'));
  png(svgPath, 512, path.join(outDir, 'icon-512.png'));
  mkdirSync(path.join(root, 'src/renderer/public'), { recursive: true });
  png(tightPath, 64, path.join(root, 'src/renderer/public/favicon.png'));

  if (process.platform === 'darwin') {
    const set = path.join(outDir, 'abani.iconset');
    rmSync(set, { recursive: true, force: true });
    mkdirSync(set);
    for (const s of [16, 32, 128, 256, 512]) {
      png(svgPath, s, path.join(set, `icon_${s}x${s}.png`));
      png(svgPath, s * 2, path.join(set, `icon_${s}x${s}@2x.png`));
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(outDir, 'icon.icns')]);
    rmSync(set, { recursive: true, force: true });
  }
} finally {
  rmSync(svgPath, { force: true });
  rmSync(tightPath, { force: true });
}
console.log('icon written to', outDir);
