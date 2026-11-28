/**
 * Studio controller: the bridge between the server's WebSocket and the paint engine.
 * - connects to WS_PATH (same host, or 127.0.0.1:DEFAULT_PORT when served by the Vite dev server)
 * - says hello, reconnects with backoff
 * - runs commands strictly in arrival order, honouring the timing rules in protocol.ts
 */
import {
  APP_NAME,
  DEFAULT_PORT,
  WS_PATH,
  type CommandMap,
  type CommandMessage,
  type CommandName,
  type HelloMessage,
  type ResponseMessage,
  type SnapshotResult,
  type StatusResponse,
  type StudioEvent,
  type StudioInfo,
  type AudienceMessage,
} from '../../shared/protocol';
import type { PaintEngine } from '../engine/api';
import { Emitter } from './util';
import { creditSession, publishToGallery } from './session';

/** Upper bound for one command in the renderer (painting waits are capped far below this by the engine). */
const COMMAND_WATCHDOG_MS = 40_000;

export type ConnectionState = 'connecting' | 'open' | 'closed';

export interface CommandEvent {
  cmd: CommandName;
  params: unknown;
  ok: boolean;
  result?: unknown;
  error?: string;
  /** true when the command came from the local demo rather than the server. */
  local: boolean;
}

export interface StudioEvents {
  connection: ConnectionState;
  command: CommandEvent;
  /** Presence notifications from the server (which tool the artist is using, what it says, ...). */
  presence: StudioEvent;
}

/** HTTP origin of the server (where /api and the WebSocket live). */
export function serverOrigin(): string {
  const devServed = import.meta.env.DEV || location.port === '5182' || location.protocol === 'file:';
  return devServed ? `http://127.0.0.1:${DEFAULT_PORT}` : location.origin;
}

function wsUrl(): string {
  const origin = serverOrigin();
  return origin.replace(/^http/, 'ws') + WS_PATH;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result);
      resolve(s.slice(s.indexOf(',') + 1));
    };
    fr.onerror = () => reject(fr.error ?? new Error('read failed'));
    fr.readAsDataURL(blob);
  });
}

export function timestampName(prefix: string, ext: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
  return `${prefix} ${stamp}.${ext}`;
}

function slug(s: string): string {
  // keep dots inside words ("Sonnet 5.5"), drop everything else that is not a letter, digit, space, _ or -
  return s.replace(/(?<=\p{N})\.(?=\p{N})/gu, '\u0000').replace(/[^\p{L}\p{N}\u0000 _-]+/gu, '').replace(/\u0000/g, '.').trim().replace(/\s+/g, ' ').slice(0, 60);
}

export async function saveFile(blob: Blob, kind: 'image' | 'video', name: string): Promise<string> {
  const url = `${serverOrigin()}/api/save?kind=${kind}&name=${encodeURIComponent(name)}`;
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream' } });
  } catch {
    throw new Error('The studio server is not reachable.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Save failed (HTTP ${res.status}).`);
  }
  const body = (await res.json()) as { path?: string };
  if (!body.path) throw new Error('Server did not return a path.');
  return body.path;
}

export async function revealFile(path: string): Promise<boolean> {
  try {
    const res = await fetch(`${serverOrigin()}/api/reveal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchStatus(): Promise<StatusResponse | null> {
  try {
    const res = await fetch(`${serverOrigin()}/api/status`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as StatusResponse;
  } catch {
    return null;
  }
}

/** Renders the artwork at full resolution as PNG. */
export function fullResPng(engine: PaintEngine): Promise<Blob> {
  const { width, height } = engine.info;
  return engine.snapshot({ mime: 'image/png', maxEdge: Math.max(width, height) });
}

export function artworkFileName(engine: PaintEngine, title?: string, artist?: string): string {
  const t = slug(title || engine.info.title || '');
  const a = slug(artist || '');
  const base = [t, a && `by ${a}`].filter(Boolean).join(' ');
  return base ? `${base}.png` : timestampName(APP_NAME, 'png');
}

export class Studio extends Emitter<StudioEvents> {
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer = 0;
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;
  state: ConnectionState = 'closed';

  constructor(private engine: PaintEngine) {
    super();
  }

  start(): void {
    this.stopped = false;
    document.addEventListener('visibilitychange', this.sendHello);
    this.connect();
  }

  /** Tell the server what kind of studio this is and whether anyone can see it (it routes on that). */
  private sendHello = (): void => {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const hello: HelloMessage = {
      hello: 'studio',
      host: new URLSearchParams(location.search).get('host') === 'app' ? 'app' : 'browser',
      visible: document.visibilityState === 'visible',
    };
    ws.send(JSON.stringify(hello));
  };

  stop(): void {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.sendHello);
    clearTimeout(this.retryTimer);
    this.ws?.close();
  }

  private setState(s: ConnectionState): void {
    if (s === this.state) return;
    this.state = s;
    this.emit('connection', s);
  }

  private connect(): void {
    clearTimeout(this.retryTimer);
    this.setState('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.sendHello();
      this.setState('open');
    };
    ws.onmessage = (ev) => {
      let msg: CommandMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (typeof (msg as unknown as StudioEvent)?.event === 'string') {
        this.emit('presence', msg as unknown as StudioEvent);
        return;
      }
      if (typeof msg?.id !== 'number' || typeof msg.cmd !== 'string') return;
      // 'mix' is pure colour math: answer it at once instead of waiting behind queued painting.
      const run = msg.cmd === 'mix' ? this.handle(msg, false) : this.enqueue(msg, false);
      run.then((res) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(res));
      });
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.setState('closed');
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  /** A human observer reacts or asks for something; the artist receives it with its next tool result. */
  sendAudience(a: AudienceMessage['audience']): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    const msg: AudienceMessage = { audience: a };
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const base = Math.min(8000, 400 * 2 ** this.retry);
    this.retry = Math.min(this.retry + 1, 6);
    this.retryTimer = window.setTimeout(() => this.connect(), base * (0.75 + Math.random() * 0.5));
  }

  /** Run a command as if it came from the server (used by the local demo). */
  run<C extends CommandName>(cmd: C, params: CommandMap[C]['params']): Promise<ResponseMessage> {
    return this.enqueue({ id: -1, cmd, params } as CommandMessage, true);
  }

  /** Strictly ordered: each command starts only after the previous one has been answered. */
  private enqueue(msg: CommandMessage, local: boolean): Promise<ResponseMessage> {
    const p = this.chain.then(() => this.handle(msg, local));
    this.chain = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  private async handle(msg: CommandMessage, local: boolean): Promise<ResponseMessage> {
    try {
      // Watchdog: a command that never settles must not wedge the strictly ordered chain behind it.
      let timer = 0;
      const watchdog = new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new Error(`The studio could not finish '${msg.cmd}' within ${COMMAND_WATCHDOG_MS / 1000}s; it was abandoned so later commands can run.`)),
          COMMAND_WATCHDOG_MS,
        );
      });
      const result = await Promise.race([this.execute(msg.cmd, msg.params), watchdog]).finally(() => clearTimeout(timer));
      this.emit('command', { cmd: msg.cmd, params: msg.params, ok: true, result, local });
      return { id: msg.id, ok: true, result };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.emit('command', { cmd: msg.cmd, params: msg.params, ok: false, error, local });
      return { id: msg.id, ok: false, error };
    }
  }

  private async execute(cmd: CommandName, rawParams: unknown): Promise<unknown> {
    const e = this.engine;
    const params = (rawParams ?? {}) as never;
    switch (cmd) {
      case 'paint': {
        const req = params as CommandMap['paint']['params'];
        // validates + queues synchronously; acknowledged once queued
        const done = e.paint(req);
        done.catch((err) => console.warn('[studio] paint failed while animating:', err));
        const result: CommandMap['paint']['result'] = { queuedStrokes: req.strokes.length, pendingStrokes: e.pendingStrokes };
        return result;
      }
      case 'mix': {
        const result: CommandMap['mix']['result'] = { color: e.mix(params) };
        return result;
      }
      case 'info': {
        await e.whenIdle();
        const result: StudioInfo = {
          app: APP_NAME,
          canvas: e.info,
          brushes: e.brushes,
          surfaces: e.surfaces,
          pendingStrokes: e.pendingStrokes,
        };
        return result;
      }
      case 'new_canvas': {
        await e.whenIdle();
        const { credit, ...spec } = params as CommandMap['new_canvas']['params'];
        const info = e.newCanvas(spec);
        creditSession(e, credit);
        return info;
      }
      case 'snapshot': {
        await e.whenIdle();
        const req = params as CommandMap['snapshot']['params'];
        const blob = await e.snapshot(req);
        // Same sizing as engine.snapshot(); no need to decode the image just to measure it.
        const reg = req.region ?? { width: e.info.width, height: e.info.height };
        const k = Math.min(1, Math.max(16, Math.round(req.maxEdge ?? 1024)) / Math.max(reg.width, reg.height));
        const width = Math.max(1, Math.round(reg.width * k));
        const height = Math.max(1, Math.round(reg.height * k));
        const result: SnapshotResult = { mime: blob.type || req.mime || 'image/jpeg', data: await blobToBase64(blob), width, height };
        return result;
      }
      case 'dry': {
        await e.whenIdle();
        e.dry();
        return { ok: true };
      }
      case 'undo': {
        await e.whenIdle();
        const steps = (params as { steps?: number }).steps;
        const undone = e.undo(steps ?? 1);
        return { undone, undoDepth: e.info.undoDepth };
      }
      case 'export': {
        await e.whenIdle();
        const p = params as CommandMap['export']['params'];
        creditSession(e, p.credit);
        const blob = await fullResPng(e);
        const path = await saveFile(blob, 'image', artworkFileName(e, p.title, p.artist));
        try {
          await publishToGallery(e, path, 'agent', p.title);
        } catch (err) {
          console.warn('[gallery]', err);
        }
        return { path };
      }
      default:
        throw new Error(`Unknown command '${String(cmd)}'`);
    }
  }
}
