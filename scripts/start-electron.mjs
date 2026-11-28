#!/usr/bin/env node
// Launches the desktop app (`npm start` runs this after building).
//
// On macOS the menu bar, Dock and Cmd-Tab take the app's name and icon from the bundle's Info.plist,
// not from anything the app sets at runtime, so a plain `electron .` shows up as "Electron". Here we
// keep a renamed copy of the Electron bundle (abani.app, with abani's icon) in node_modules/.cache
// and launch that instead. The copy is made once per Electron version: an APFS clone, so it is fast
// and takes almost no disk space.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronBin = require('electron'); // path to the stock Electron executable
const APP_NAME = 'abani';
const BUNDLE_ID = 'dev.abani.studio';

function macBundle() {
  const srcApp = path.resolve(electronBin, '..', '..', '..'); // …/Electron.app
  const electronVersion = require('electron/package.json').version;
  const iconPath = path.join(root, 'assets', 'icon', 'icon.icns');
  const iconStamp = fs.existsSync(iconPath) ? fs.statSync(iconPath).mtimeMs : 0;
  const stamp = `${electronVersion}:${iconStamp}`;

  const cacheDir = path.join(root, 'node_modules', '.cache', APP_NAME);
  const app = path.join(cacheDir, `${APP_NAME}.app`);
  const stampFile = path.join(cacheDir, 'bundle.stamp');
  const exe = path.join(app, 'Contents', 'MacOS', path.basename(electronBin));

  if (fs.existsSync(exe) && fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8') === stamp) return exe;

  fs.rmSync(app, { recursive: true, force: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  try {
    execFileSync('cp', ['-Rc', srcApp, app]); // APFS clone
  } catch {
    execFileSync('cp', ['-R', srcApp, app]);
  }

  const plist = path.join(app, 'Contents', 'Info.plist');
  const set = (key, value) => execFileSync('plutil', ['-replace', key, '-string', value, plist]);
  set('CFBundleName', APP_NAME);
  set('CFBundleDisplayName', APP_NAME);
  set('CFBundleIdentifier', BUNDLE_ID);
  if (iconStamp) {
    fs.copyFileSync(iconPath, path.join(app, 'Contents', 'Resources', `${APP_NAME}.icns`));
    set('CFBundleIconFile', `${APP_NAME}.icns`);
  }
  // Editing Info.plist invalidates Electron's ad-hoc signature; sign the copy again so macOS runs it.
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'ignore' });
  } catch {
    /* unsigned still runs locally */
  }
  fs.writeFileSync(stampFile, stamp);
  return exe;
}

let exe = electronBin;
if (process.platform === 'darwin') {
  try {
    exe = macBundle();
  } catch (e) {
    console.warn(`[start] could not prepare ${APP_NAME}.app, using stock Electron: ${e.message}`);
  }
}

const child = spawn(exe, [root, ...process.argv.slice(2)], { stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
