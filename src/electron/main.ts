import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, Menu, powerSaveBlocker, shell, type MenuItemConstructorOptions } from 'electron';
import { APP_NAME } from '../shared/protocol';
import { PortInUseError, startServer, type RunningServer } from '../server/index';

// Bundled to CommonJS: __dirname is the dist folder.
declare const __dirname: string;

let server: RunningServer | null = null;
let win: BrowserWindow | null = null;
let quitting = false;
// dist/electron-main.cjs -> <repo>/assets/icon/icon.png (painted in abani; see scripts/make-icon.mjs)
const ICON = path.join(__dirname, '..', 'assets', 'icon', 'icon.png');

// Name the app before anything reads it (menus, About panel, userData). On macOS the menu bar and Dock
// name come from the bundle's Info.plist instead; scripts/start-electron.mjs launches a renamed bundle.
app.setName(APP_NAME);
app.setAboutPanelOptions({ applicationName: APP_NAME, website: 'https://github.com/ankushChatterjee/abani', iconPath: ICON });

app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// The studio is a server for MCP clients: it must keep painting and answering when its window is
// covered, minimised or on another Space. Without this, Chromium treats an occluded window as hidden
// and stops requestAnimationFrame.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(boot).catch(fatal);
}

function fatal(e: unknown): void {
  const msg = e instanceof Error ? e.message : String(e);
  dialog.showErrorBox(e instanceof PortInUseError ? `${APP_NAME}: port in use` : `${APP_NAME} failed to start`, msg);
  app.exit(1);
}

async function boot(): Promise<void> {
  // macOS App Nap throttles the timers of an app that is not visible; the paint loop runs on them then.
  powerSaveBlocker.start('prevent-app-suspension');
  if (process.platform === 'darwin') app.dock?.setIcon(ICON);
  server = await startServer({
    rendererDir: path.join(__dirname, 'renderer'),
    onReveal: (p) => shell.showItemInFolder(p),
    log: (m) => console.error(m),
  });
  buildMenu();
  createWindow(server.url);
  app.on('activate', () => {
    if (server && BrowserWindow.getAllWindows().length === 0) createWindow(server.url);
  });
}

function createWindow(url: string): void {
  const origin = new URL(url).origin;
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#141312',
    title: APP_NAME,
    icon: ICON,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // centre the traffic lights in the 48 px top bar (buttons are ~14 px tall)
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 20, y: 17 } } : {}),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  // Same-origin pages (the gallery, a full-size artwork) open in their own secure window; nothing else.
  wc.setWindowOpenHandler(({ url: target }) => {
    try {
      if (new URL(target).origin === origin) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1360,
            height: 900,
            minWidth: 760,
            minHeight: 560,
            backgroundColor: '#0d0c0b',
            titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
            webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
          },
        };
      }
    } catch {
      /* deny below */
    }
    return { action: 'deny' };
  });
  wc.on('did-create-window', (child) => {
    child.webContents.setWindowOpenHandler(({ url: target }) => {
      try {
        if (new URL(target).origin === origin) return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#0d0c0b', webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } } };
      } catch {
        /* deny */
      }
      return { action: 'deny' };
    });
    child.webContents.on('will-navigate', (e, target) => {
      try {
        if (new URL(target).origin === origin) return;
      } catch {
        /* fallthrough */
      }
      e.preventDefault();
    });
  });
  wc.on('will-navigate', (e, target) => {
    try {
      if (new URL(target).origin === origin) return;
    } catch {
      /* fallthrough */
    }
    e.preventDefault();
  });
  wc.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // Surface the studio's warnings and errors (e.g. a lost WebGL context) in the app's own log.
  wc.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') console.error(`[renderer ${e.level}] ${e.message}`);
  });
  wc.on('render-process-gone', (_e, d) => console.error(`[renderer] process gone: ${d.reason} (exit ${d.exitCode})`));
  wc.on('unresponsive', () => console.error('[renderer] window is unresponsive'));
  win.on('closed', () => {
    win = null;
  });
  // ?host=app tells the server this is the desktop studio, so it is preferred over browser tabs
  const studioUrl = new URL(url);
  studioUrl.searchParams.set('host', 'app');
  void win.loadURL(studioUrl.toString());
}

function buildMenu(): void {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Reveal Saved Files',
          click: () => {
            if (server) void shell.openPath(server.outputDir);
          },
        },
        {
          label: 'Studio',
          accelerator: 'CmdOrCtrl+1',
          click: () => void win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('${APP_NAME}:view', { detail: 'studio' }))`),
        },
        {
          label: 'Gallery',
          accelerator: 'CmdOrCtrl+2',
          click: () => void win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('${APP_NAME}:view', { detail: 'gallery' }))`),
        },
        { type: 'separator' },
        {
          label: 'Copy MCP URL',
          click: () => {
            if (server) clipboard.writeText(server.mcpUrl);
          },
        },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (e) => {
  if (quitting || !server) return;
  e.preventDefault();
  quitting = true;
  const s = server;
  server = null;
  const timeout = setTimeout(() => app.exit(0), 3000);
  void s.close().finally(() => {
    clearTimeout(timeout);
    app.exit(0);
  });
});
