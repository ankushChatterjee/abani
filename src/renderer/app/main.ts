/**
 * Observer app entry: wires the engine, the studio connection and the UI together.
 * Humans watch, record and save; nothing here edits the painting.
 */
import { APP_NAME, DEFAULT_PORT, MCP_PATH, type CanvasInfo, type Medium, type PaintRequest, type StatusResponse, type SurfaceId } from '../../shared/protocol';
import type { PaintEngine, PlaybackSpeed } from '../engine/api';
import { loadEngine } from './engineLoader';
import { ICONS } from './icons';
import { CornerNotes } from './notes';
import { LivePacer } from './pacer';
import { Presence } from './presence';
import { Recorder, type RecordMode } from './recorder';
import { Stage } from './stage';
import {
  artworkFileName,
  fetchStatus,
  fullResPng,
  revealFile,
  saveFile,
  serverOrigin,
  Studio,
  timestampName,
  type CommandEvent,
  type ConnectionState,
} from './studio';
import { Popover, Toaster } from './ui';
import { publishToGallery, trackSession } from './session';
import type { GalleryView } from '../gallery/view';
import { $, copyText, formatDuration, h } from './util';

const params = new URLSearchParams(location.search);
const isElectron = /Electron/i.test(navigator.userAgent);

/** 'flow' paces the brush to the artist's own rhythm (see pacer.ts); the rest are fixed hand speeds. */
type SpeedChoice = PlaybackSpeed | 'flow';
const SPEEDS: { value: SpeedChoice; label: string }[] = [
  { value: 'flow', label: 'Flow' },
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 4, label: '4×' },
  { value: 8, label: '8×' },
  { value: 'instant', label: 'Instant' },
];

const SURFACE_LABEL: Record<SurfaceId, string> = {
  linen: 'linen',
  cotton: 'cotton canvas',
  cold_press: 'cold-press paper',
  hot_press: 'hot-press paper',
  smooth: 'smooth board',
};
const MEDIUM_WORD: Partial<Record<Medium, string>> = { oil: 'oil', watercolor: 'watercolour', ink: 'ink', dry: 'charcoal' };

function store<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`${APP_NAME}.${key}`) ?? localStorage.getItem(`aipaint.${key}`); // pre-rename settings
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function persist(key: string, v: unknown): void {
  try {
    localStorage.setItem(`${APP_NAME}.${key}`, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function hydrateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('.ico[data-icon]').forEach((el) => {
    el.innerHTML = ICONS[el.dataset.icon as keyof typeof ICONS] ?? '';
  });
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function boot(): Promise<void> {
  document.title = APP_NAME;
  document.documentElement.classList.toggle('electron', isElectron);
  hydrateIcons();
  $('#app-name').textContent = APP_NAME;

  const initialSpeed = store<SpeedChoice>('pace', 'flow');
  const loaded = await loadEngine({ forceMock: params.get('mock') === '1', speed: initialSpeed === 'flow' ? 1 : initialSpeed });
  const engine: PaintEngine = loaded.engine;
  trackSession(engine);
  if (loaded.mock) {
    const badge = $('#mock-badge');
    badge.hidden = false;
    badge.title = loaded.reason ? `Using the mock engine: ${loaded.reason}` : 'Using the mock engine (?mock=1)';
  }

  const toaster = new Toaster($('#toasts'));
  if (loaded.reason) {
    toaster.show({ title: 'Paint engine unavailable — using the mock engine', detail: loaded.reason, tone: 'error' });
  }

  // ─────────────── stage ───────────────
  const stageHost = $('#stage');
  const stage = new Stage(stageHost, engine.canvas);
  engine.canvas.classList.add('artwork');
  stage.setFollow(store('follow', false));
  engine.on('cursor', (c) => stage.cursor(c));

  // ─────────────── the artist's notes, in a corner of the room ───────────────
  const notes = new CornerNotes();
  stageHost.append(notes.el);
  const conn = buildConnection();

  // ─────────────── empty state ───────────────
  const invite = buildInvite();
  stageHost.append(invite.el);
  let painted = false;
  const dismissInvite = () => {
    if (painted) return;
    painted = true;
    invite.el.classList.add('gone');
    setTimeout(() => invite.el.remove(), 400);
  };

  // ─────────────── canvas info / plaque ───────────────
  const mediaUsed = new Set<Medium>();
  const renderCanvasInfo = (info: CanvasInfo) => {
    $('#canvas-title').textContent = info.title || 'Untitled';
    renderPlaque(info);
  };
  const renderPlaque = (info: CanvasInfo) => {
    const words = [...mediaUsed].map((m) => MEDIUM_WORD[m]).filter(Boolean) as string[];
    let medium = '';
    if (words.length) {
      const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
      medium = `${list[0].toUpperCase()}${list.slice(1)} on ${SURFACE_LABEL[info.surface] ?? info.surface}`;
    } else medium = `${SURFACE_LABEL[info.surface] ?? info.surface}`.replace(/^\w/, (c) => c.toUpperCase());
    stage.plaque.innerHTML = '';
    stage.plaque.append(h('div.plaque-title', null, info.title || 'Untitled'));
    stage.plaque.append(h('div.plaque-line', null, medium), h('div.plaque-line.dim', null, `${info.width} × ${info.height} px · ${new Date().getFullYear()}`));
  };

  // what the artist said it would paint: shown once, as a fading note
  const setIntent = (idea: string) => notes.say(idea, 'note');
  renderCanvasInfo(engine.info);

  // ─────────────── painting / resting, quietly in the corner ───────────────
  const activityText = h('span.activity-text', null, 'Resting');
  const activity = h('div.corner-status', { 'aria-live': 'polite' }, h('span.activity-dot'), activityText);
  stageHost.append(activity);
  // one voice in the corner: the status word steps aside while the artist's notes are showing
  notes.onHold = (on) => activity.classList.toggle('hushed', on);
  const pacer = new LivePacer(engine);
  const presence = new Presence({
    engine,
    stage,
    notes,
    statusEl: activity,
    statusText: activityText,
    onIntent: setIntent,
    onActivity: () => dismissInvite(),
  });
  presence.onWaiting = (w) => pacer.setHurry(w);
  engine.on('paintStart', (req) => {
    dismissInvite();
    if (req.note) notes.say(req.note, 'note', req.brush === 'blender' ? undefined : req.color);
    const m = engine.brushes.find((b) => b.id === req.brush)?.medium;
    if (m && m !== 'none' && !mediaUsed.has(m)) {
      mediaUsed.add(m);
      renderPlaque(engine.info);
    }
  });
  engine.on('canvas', (info) => {
    stage.setCanvas(engine.canvas);
    mediaUsed.clear();
    renderCanvasInfo(info);
  });

  // ─────────────── speed ───────────────
  const speedEl = $('#speed');
  const speedBtns = SPEEDS.map((s) => {
    const tip = s.value === 'instant' ? 'No animation' : s.value === 'flow' ? 'Flow: the brush keeps pace with the artist, so there is less waiting' : `${s.label} hand speed`;
    const b = h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': 'false', title: tip }, s.label);
    b.addEventListener('click', () => setSpeed(s.value));
    speedEl.append(b);
    return b;
  });
  let pace: SpeedChoice = 'flow';
  const setSpeed = (v: SpeedChoice) => {
    pace = v;
    pacer.setActive(v === 'flow');
    if (v !== 'flow') engine.setSpeed(v);
    persist('pace', v);
    SPEEDS.forEach((s, i) => {
      const on = s.value === v;
      speedBtns[i].classList.toggle('on', on);
      speedBtns[i].setAttribute('aria-checked', String(on));
    });
  };
  setSpeed(SPEEDS.some((s) => s.value === initialSpeed) ? initialSpeed : 'flow');
  const stepSpeed = (dir: 1 | -1) => {
    const i = SPEEDS.findIndex((s) => s.value === pace);
    setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 0 : i) + dir))].value);
  };

  // ─────────────── save image ───────────────
  const saveBtn = $('#save-btn') as HTMLButtonElement;
  const announceSaved = (path: string, what: string) => {
    toaster.show({
      title: `${what} saved`,
      detail: path,
      mono: true,
      tone: 'success',
      duration: 9000,
      actions: [
        {
          label: 'Reveal',
          primary: true,
          run: async () => {
            if (!(await revealFile(path))) toaster.show({ title: 'Reveal is only available in the desktop app', detail: path, mono: true });
          },
        },
        { label: 'Copy path', run: () => void copyText(path) },
      ],
    });
  };
  const saveImage = async () => {
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    const t = toaster.show({ title: 'Rendering full-resolution image…', tone: 'busy' });
    let blob: Blob | null = null;
    const name = artworkFileName(engine);
    try {
      blob = await fullResPng(engine);
      const path = await saveFile(blob, 'image', name);
      await publishToGallery(engine, path, 'observer').catch((e) => console.warn('[gallery]', e));
      gallery?.refresh();
      t.close();
      announceSaved(path, 'Image');
    } catch (err) {
      const b = blob;
      t.update({
        title: 'Could not save to the studio folder',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
        actions: b ? [{ label: 'Download instead', primary: true, run: () => downloadBlob(b, name) }] : [],
      });
    } finally {
      saveBtn.disabled = false;
    }
  };
  saveBtn.addEventListener('click', saveImage);

  // ─────────────── rooms: studio ⇄ gallery ───────────────
  // The gallery is a second room in the same window; the studio (and the live canvas) keeps running behind it.
  let gallery: GalleryView | null = null;
  const viewTabs = [...document.querySelectorAll<HTMLButtonElement>('.view-tab')];
  const setView = async (view: 'studio' | 'gallery') => {
    if (view === 'gallery') {
      if (!gallery) {
        const { createGalleryView } = await import('../gallery/view');
        gallery = createGalleryView($('#gallery-view'), { origin: serverOrigin(), isElectron, onLeave: () => void setView('studio') });
      }
      setFocus(false);
      Popover.open?.close();
      gallery.show();
    } else {
      gallery?.hide();
    }
    app.classList.toggle('mode-gallery', view === 'gallery');
    for (const t of viewTabs) {
      const on = t.dataset.view === view;
      t.classList.toggle('on', on);
      t.setAttribute('aria-pressed', String(on));
    }
    document.title = view === 'gallery' ? `Gallery · ${APP_NAME}` : APP_NAME;
  };
  const toggleView = () => void setView(gallery?.visible ? 'studio' : 'gallery');
  for (const t of viewTabs) t.addEventListener('click', () => void setView(t.dataset.view as 'studio' | 'gallery'));
  window.addEventListener(`${APP_NAME}:view`, (e) => void setView((e as CustomEvent).detail === 'gallery' ? 'gallery' : 'studio'));

  // ─────────────── recording ───────────────
  const recorder = new Recorder(engine);
  recorder.setMode(store<RecordMode>('recMode', 'process'));
  const recBtn = $('#rec-btn') as HTMLButtonElement;
  const recIcon = $('#rec-icon');
  const recLabel = $('#rec-label');
  const recGroup = $('#rec-group');
  const focusRec = $('#focus-rec');
  const focusRecTime = $('#focus-rec-time');
  let recTimer = 0;
  recIcon.innerHTML = ICONS.record;
  if (!Recorder.supported()) {
    recBtn.disabled = true;
    recBtn.title = 'Video recording is not supported here';
  }
  const renderRec = () => {
    const rec = recorder.recording;
    const t = formatDuration(recorder.elapsedMs);
    recGroup.classList.toggle('recording', rec);
    recGroup.classList.toggle('paused', rec && recorder.paused);
    recIcon.innerHTML = rec ? ICONS.stop : ICONS.record;
    recLabel.textContent = rec ? t : 'Record';
    recBtn.title = rec ? (recorder.paused ? 'Recording paused while the brush rests — click to stop (R)' : 'Stop recording (R)') : 'Record video (R)';
    focusRec.hidden = !rec;
    focusRec.classList.toggle('paused', recorder.paused);
    focusRecTime.textContent = t;
  };
  recorder.on('state', ({ recording }) => {
    clearInterval(recTimer);
    if (recording) recTimer = window.setInterval(renderRec, 250);
    renderRec();
  });
  recorder.on('error', (msg) => toaster.show({ title: 'Recording problem', detail: msg, tone: 'error' }));
  recorder.on('finished', async ({ blob, ext, durationMs, reason }) => {
    renderRec();
    const name = timestampName(`${APP_NAME} ${recorder.mode === 'process' ? 'process' : 'live'}`, ext);
    const t = toaster.show({ title: reason ?? 'Saving recording…', detail: reason ? 'Saving recording…' : `${formatDuration(durationMs)} of video`, tone: 'busy' });
    try {
      const path = await saveFile(blob, 'video', name);
      t.close();
      announceSaved(path, reason ? `The canvas changed size, so the recording (${formatDuration(durationMs)}) was finished and` : `Recording (${formatDuration(durationMs)})`);
    } catch (err) {
      t.update({
        title: 'Could not save the recording',
        detail: err instanceof Error ? err.message : String(err),
        tone: 'error',
        duration: 0,
        actions: [{ label: 'Download instead', primary: true, run: () => downloadBlob(blob, name) }],
      });
    }
  });
  const toggleRecording = () => {
    if (recBtn.disabled) return;
    if (recorder.recording) recorder.stop();
    else {
      recorder.start();
    }
  };
  recBtn.addEventListener('click', toggleRecording);
  window.addEventListener('beforeunload', (e) => {
    if (recorder.recording) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // recording mode popover
  const modeLabel = $('#rec-mode-label');
  const modeOptions: { mode: RecordMode; title: string; desc: string }[] = [
    { mode: 'process', title: 'Process', desc: 'Only the painting. Pauses while the brush rests, so the video has no waiting.' },
    { mode: 'live', title: 'Live', desc: 'Real time, including every pause while the artist thinks.' },
  ];
  const modeList = h('div.menu', { role: 'menu' });
  const modeItems = modeOptions.map((o) => {
    const item = h('button.menu-item', { type: 'button', role: 'menuitemradio' }, h('span.menu-check'), h('span.menu-text', null, h('span.menu-title', null, o.title), h('span.menu-desc', null, o.desc)));
    item.addEventListener('click', () => {
      setMode(o.mode);
      modePop.close();
    });
    modeList.append(item);
    return item;
  });
  const modePop = new Popover($('#rec-mode'), h('div', null, h('div.pop-heading', null, 'Recording'), modeList), 'below-end', 'menu-pop');
  const setMode = (m: RecordMode) => {
    recorder.setMode(m);
    persist('recMode', m);
    modeLabel.textContent = m === 'process' ? 'Process' : 'Live';
    modeOptions.forEach((o, i) => modeItems[i].setAttribute('aria-checked', String(o.mode === m)));
  };
  setMode(recorder.mode);

  // ─────────────── focus / panel ───────────────
  const app = $('#app');
  let focusHint: { close: () => void } | null = null;
  const setFocus = (on: boolean) => {
    if (app.classList.contains('focus') === on) return;
    app.classList.toggle('focus', on);
    Popover.open?.close();
    stage.setCompact(on);
    focusHint?.close();
    focusHint = on ? toaster.show({ title: 'Focus mode', detail: 'Press F or Esc to bring the studio back.', duration: 2200 }) : null;
  };
  $('#focus-btn').addEventListener('click', () => setFocus(true));

  // ─────────────── help ───────────────
  const shortcuts: [string[], string][] = [
    [['F'], 'Focus mode'],
    [['Esc'], 'Leave focus mode'],
    [['0'], 'Fit to window'],
    [['1'], 'Actual size'],
    [['+', '−'], 'Zoom in and out'],
    [['Space', 'drag'], 'Pan (or just drag)'],
    [['B'], 'Follow the brush'],
    [[',', '.'], 'Slower or faster playback'],
    [['R'], 'Start or stop recording'],
    [['S'], 'Save full-resolution image'],
    [['A'], 'Applaud the artist'],
    [['T'], 'Say something to the artist'],
    [['H'], 'Hide or show the artist’s notes'],
    [['G'], 'Switch between studio and gallery'],
    [['?'], 'This list'],
  ];
  const helpPop = new Popover(
    $('#help-btn'),
    h(
      'div',
      null,
      h('div.pop-heading', null, 'Keyboard'),
      h('dl.keys', null, ...shortcuts.flatMap(([keys, d]) => [h('dt', null, ...keys.map((k) => h('kbd', null, k))), h('dd', null, d)])),
      h('p.pop-foot', null, 'The canvas is painted only by the AI. You can watch, zoom, record and save.'),
    ),
    'below-end',
    'help-pop',
  );

  // ─────────────── keyboard ───────────────
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, [contenteditable]')) return;
    // In the gallery only its own keys, the room switch, recording and help apply.
    if (gallery?.visible && !(e.metaKey || e.ctrlKey || e.altKey)) {
      if (gallery.key(e)) return void e.preventDefault();
      if (!['g', 'G', 'r', 'R', '?'].includes(e.key)) return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveImage();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        stage.zoomStep(1);
      } else if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault();
        stage.zoomStep(-1);
      } else if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault();
        stage.fit(true);
      }
      return;
    }
    switch (e.key) {
      case 'f':
      case 'F':
        setFocus(!app.classList.contains('focus'));
        break;
      case 'Escape':
        if (Popover.open) Popover.open.close();
        else setFocus(false);
        break;
      case '0':
        stage.fit(true);
        break;
      case '1':
        stage.actualSize(true);
        break;
      case '+':
      case '=':
        stage.zoomStep(1);
        break;
      case '-':
      case '_':
        stage.zoomStep(-1);
        break;
      case 'b':
      case 'B':
        stage.setFollow(!stage.following);
        persist('follow', stage.following);
        break;
      case 'r':
      case 'R':
        toggleRecording();
        break;
      case 's':
      case 'S':
        saveImage();
        break;
      case 'g':
      case 'G':
        toggleView();
        break;
      case 'a':
      case 'A':
        applaud();
        break;
      case 't':
      case 'T':
        sayPop.show();
        setTimeout(() => sayInput.focus(), 30);
        break;
      case 'h':
      case 'H':
        setQuiet(!stageHost.classList.contains('quiet'));
        break;
      case ',':
      case '<':
        stepSpeed(-1);
        break;
      case '.':
      case '>':
        stepSpeed(1);
        break;
      case '?':
        helpPop.toggle();
        break;
      default:
        return;
    }
    e.preventDefault();
  });
  $('.follow', stageHost).addEventListener('click', () => persist('follow', stage.following));

  // ─────────────── studio connection ───────────────
  const studio = new Studio(engine);
  studio.on('connection', (s) => {
    conn.setState(s);
    invite.setState(s);
    if (s === 'closed' && wasOpen) notes.say('Lost the studio server — reconnecting', 'error');
    wasOpen = s === 'open';
    refreshStatus();
  });
  let wasOpen = false;
  studio.on('command', (ev) => logCommand(ev));
  studio.on('presence', (ev) => presence.handle(ev));

  // ─────────────── the audience: applaud, or say a word to the artist ───────────────
  const applaudBtn = h('button.icon-btn.applaud', { type: 'button', title: 'Applaud the artist (A)', 'aria-label': 'Applaud the artist' });
  applaudBtn.innerHTML = ICONS.spark;
  const sayBtn = h('button.icon-btn.say', { type: 'button', title: 'Say something to the artist (T)', 'aria-label': 'Say something to the artist', 'aria-haspopup': 'true', 'aria-expanded': 'false' });
  sayBtn.innerHTML = ICONS.say;
  stage.dock.append(h('span.dock-sep'), applaudBtn, sayBtn);
  let lastClap = 0;
  function applaud(): void {
    const now = performance.now();
    if (now - lastClap < 700) return;
    lastClap = now;
    const fly = h('span.clap-fly', { 'aria-hidden': 'true' });
    fly.innerHTML = ICONS.spark;
    applaudBtn.append(fly);
    setTimeout(() => fly.remove(), 1400);
    if (!studio.sendAudience({ reaction: true })) notes.say('The studio server is offline', 'error');
  }
  applaudBtn.addEventListener('click', applaud);
  const sayInput = h('input.say-input', { type: 'text', maxlength: 140, placeholder: 'add a boat on the water…', 'aria-label': 'Message to the artist', autocomplete: 'off', spellcheck: 'false' });
  const sayForm = h('form.say-form', null, sayInput, h('button.btn.small.primary', { type: 'submit' }, 'Send'));
  const sayPop = new Popover(
    sayBtn,
    h('div', null, h('div.pop-heading', null, 'Say something to the artist'), sayForm, h('p.pop-foot', null, 'It reaches the artist with its next brush-load. It may answer, and may or may not take the suggestion.')),
    'above-start',
    'say-pop',
  );
  sayBtn.addEventListener('click', () => setTimeout(() => sayInput.focus(), 30));
  sayForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = sayInput.value.trim();
    if (!t) return;
    if (studio.sendAudience({ request: t })) notes.say('Your note is waiting for the artist', 'event');
    else notes.say('The studio server is offline', 'error');
    sayInput.value = '';
    sayPop.close();
  });
  sayInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') sayPop.close();
    e.stopPropagation();
  });
  const setQuiet = (q: boolean) => {
    stageHost.classList.toggle('quiet', q);
    persist('quiet', q);
  };
  setQuiet(store('quiet', false));

  let statusTimer = 0;
  const refreshStatus = async () => {
    clearTimeout(statusTimer);
    // only poll while the socket is up: when it is down the server is unreachable anyway
    if (studio.state !== 'open') return;
    const st = await fetchStatus();
    if (st) {
      conn.setStatus(st);
      invite.setStatus(st);
    }
    statusTimer = window.setTimeout(refreshStatus, 15000);
  };

  function logCommand(ev: CommandEvent): void {
    if (!ev.ok) {
      notes.say(ev.cmd === 'paint' ? `Rejected strokes: ${ev.error}` : `${ev.cmd.replace('_', ' ')} failed: ${ev.error}`, 'error');
      return;
    }
    switch (ev.cmd) {
      case 'paint':
        pacer.queued(ev.params as PaintRequest);
        break;
      case 'new_canvas': {
        const i = ev.result as CanvasInfo;
        notes.clear();
        notes.say(i.title ? `A new canvas: ${i.title}` : 'A new canvas', 'event');
        break;
      }
      case 'export': {
        const r = ev.result as { path: string };
        announceSaved(r.path, 'Artwork');
        break;
      }
      default:
        break;
    }
  }

  // Electron/real server or dev: always try to connect. Demo still connects so it can be mixed with a real agent.
  studio.start();
  refreshStatus();

  if (params.get('demo') === '1') {
    import('./demo').then(({ runDemo }) => runDemo(studio, engine)).catch((err) => console.error('[demo]', err));
  }

  // dev handle for poking from the console
  (window as unknown as Record<string, unknown>).__studio = { engine, studio, stage, recorder };

  // ─────────────── builders ───────────────

  function mcpCommand(url: string): string {
    return `claude mcp add --transport http ${APP_NAME} ${url}`;
  }

  function defaultMcpUrl(): string {
    return `http://127.0.0.1:${DEFAULT_PORT}${MCP_PATH}`;
  }

  function copyRow(text: string, label: string): { el: HTMLElement; set: (t: string) => void } {
    const code = h('code.cmd', null, text);
    const btn = h('button.icon-btn.small.copy', { type: 'button', title: `Copy ${label}`, 'aria-label': `Copy ${label}` });
    btn.innerHTML = ICONS.copy;
    let current = text;
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await copyText(current)) {
        btn.innerHTML = ICONS.check;
        btn.classList.add('done');
        setTimeout(() => {
          btn.innerHTML = ICONS.copy;
          btn.classList.remove('done');
        }, 1200);
      }
    });
    return {
      el: h('div.copy-row', null, code, btn),
      set: (t) => {
        current = t;
        code.textContent = t;
      },
    };
  }

  function connectContent(): { el: HTMLElement; setUrl: (u: string) => void } {
    const http = copyRow(mcpCommand(defaultMcpUrl()), 'command');
    const stdio = copyRow(`node <repo>/dist/bridge.mjs`, 'bridge command');
    const el = h(
      'div.connect',
      null,
      h('div.pop-heading', null, 'Connect an agent'),
      h('p.pop-text', null, 'Any MCP client can paint here. For Claude Code, run:'),
      http.el,
      h('p.pop-text', null, 'For clients that only speak stdio, point them at the bridge (', h('code.inline', null, '<repo>'), ' is this app’s folder):'),
      stdio.el,
      h('p.pop-foot', null, 'Then ask the agent to paint something. Strokes appear here as it works.'),
    );
    return { el, setUrl: (u) => http.set(mcpCommand(u)) };
  }

  /** Connection state lives in a small top-bar button; it opens the "connect an agent" popover. */
  function buildConnection() {
    const btn = $('#conn-btn') as HTMLButtonElement;
    const label = $('#conn-label');
    const content = connectContent();
    const pop = new Popover(btn, content.el, 'below-end', 'connect-pop');
    return {
      pop,
      setState(s: ConnectionState) {
        btn.dataset.state = s;
        label.textContent = s === 'open' ? 'Connect agent' : s === 'connecting' ? 'Connecting…' : 'Offline';
        btn.title = s === 'open' ? 'Studio ready · connect an AI agent over MCP' : s === 'connecting' ? 'Connecting to the studio server' : 'Studio server offline · retrying';
      },
      setStatus(st: StatusResponse) {
        content.setUrl(st.mcpUrl);
      },
    };
  }

  function buildInvite() {
    const status = h('span.invite-status', null, 'Waiting for an artist');
    const cmd = copyRow(mcpCommand(defaultMcpUrl()), 'command');
    const more = h('button.link-btn', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, 'Other clients');
    const el = h(
      'div.invite',
      null,
      h('div.invite-card', null,
        h('p.invite-eyebrow', null, h('span.invite-dot'), status),
        h('h1.invite-title', null, 'This canvas is painted by an AI.'),
        h('p.invite-text', null, 'Connect an agent over MCP and watch it choose brushes, mix pigments and lay down every stroke. You watch, record and keep the result.'),
        cmd.el,
        h('div.invite-foot', null, more),
      ),
    );
    more.addEventListener('click', (e) => {
      e.stopPropagation();
      conn.pop.show(more);
    });
    return {
      el,
      setState(s: ConnectionState) {
        el.dataset.state = s;
        status.textContent = s === 'open' ? 'Studio ready · waiting for an artist' : 'Waiting for the studio server';
      },
      setStatus(st: StatusResponse) {
        cmd.set(mcpCommand(st.mcpUrl));
      },
    };
  }
}

boot().catch((err) => {
  console.error(err);
  document.body.append(h('pre.fatal', null, `Failed to start: ${err instanceof Error ? err.message : String(err)}`));
});
