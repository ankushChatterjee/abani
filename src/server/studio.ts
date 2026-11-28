import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { WS_PATH, type AudienceMessage, type CommandMap, type CommandName, type StudioEvent } from '../shared/protocol';

// Keep these below MCP clients' own request timeouts (often ~60 s), so a slow studio answers with a
// clear error instead of the client giving up with "The operation timed out". The renderer caps its own
// waits (engine rush after ~6 s, command watchdog at 40 s), so real calls finish well inside these.
export const PAINT_TIMEOUT_MS = 45_000;
export const LONG_TIMEOUT_MS = 50_000;

export class StudioNotConnectedError extends Error {
  constructor(app: string) {
    super(
      `No ${app} studio window is connected. Open the ${app} app window first, then try again.`,
    );
    this.name = 'StudioNotConnectedError';
  }
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  ws: WebSocket;
  cmd: string;
}

export function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // non-browser clients send none
  try {
    const h = new URL(origin).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
  } catch {
    return false;
  }
}

/** Tracks renderer ("studio") WebSocket connections and correlates commands with responses. */
export class StudioHub {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 * 1024 });
  /** Sockets that said hello, oldest hello first. See active() for which one gets the commands. */
  private studios: WebSocket[] = [];
  private studioInfo = new WeakMap<WebSocket, { host: 'app' | 'browser'; visible: boolean }>();

  /**
   * The studio that receives commands: a visible window beats a hidden one, the desktop app beats a
   * browser tab (browsers throttle hidden tabs so hard that painting crawls), newest hello breaks ties.
   * Without this, a studio tab left open in some hidden browser pane would swallow every command.
   */
  private active(): WebSocket | undefined {
    let best: WebSocket | undefined;
    let bestScore = -1;
    for (const ws of this.studios) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const i = this.studioInfo.get(ws) ?? { host: 'browser', visible: false };
      const score = (i.visible ? 2 : 0) + (i.host === 'app' ? 1 : 0);
      if (score >= bestScore) {
        best = ws;
        bestScore = score;
      }
    }
    return best;
  }
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private heartbeat?: NodeJS.Timeout;
  /** The MCP client application seen most recently at initialize. */
  lastClient?: { name: string; version?: string };

  constructor(private appName: string) {}

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const path = (req.url ?? '').split('?')[0];
      if (path !== WS_PATH || !isLocalOrigin(req.headers.origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws));
    });
    this.heartbeat = setInterval(() => {
      for (const ws of this.wss.clients) {
        const a = ws as WebSocket & { alive?: boolean };
        if (a.alive === false) {
          ws.terminate();
          continue;
        }
        a.alive = false;
        try {
          ws.ping();
        } catch {
          /* ignore */
        }
      }
    }, 20_000);
    this.heartbeat.unref();
  }

  get connected(): boolean {
    return this.studios.length > 0;
  }

  /** Fire-and-forget notification to the active studio window. Never throws. */
  notify(ev: StudioEvent): void {
    const ws = this.active();
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(ev));
    } catch {
      /* presence is best-effort */
    }
  }

  // ── the audience: reactions and requests from the humans watching, handed to the artist with its next tool result ──
  private reactions = 0;
  private requests: string[] = [];

  private onAudience(a: AudienceMessage['audience']): void {
    if (a.reaction) this.reactions = Math.min(99, this.reactions + 1);
    if (typeof a.request === 'string') {
      const t = a.request.replace(/\s+/g, ' ').trim().slice(0, 140);
      if (t) this.requests = [...this.requests, t].slice(-3);
    }
  }

  /** Take what the audience said since the last call, as one line for the artist; null if nothing. */
  drainAudience(): string | null {
    if (!this.reactions && !this.requests.length) return null;
    const parts: string[] = [];
    if (this.reactions) parts.push(this.reactions === 1 ? 'someone watching applauded' : `${this.reactions} rounds of applause from the people watching`);
    for (const r of this.requests) parts.push(`a viewer says: "${r}"`);
    const request = this.requests[this.requests.length - 1];
    this.notify({ event: 'heard', reactions: this.reactions, ...(request ? { request } : {}) });
    this.reactions = 0;
    this.requests = [];
    return `Audience: ${parts.join('; ')}. (The viewer is a guest in your studio: answer briefly through \`thought\` on your next call, and take up a request only if it suits the painting.)`;
  }

  private onConnection(ws: WebSocket): void {
    const a = ws as WebSocket & { alive?: boolean };
    a.alive = true;
    ws.on('pong', () => (a.alive = true));
    ws.on('message', (raw) => {
      a.alive = true;
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg && msg.hello === 'studio') {
        const known = this.studios.includes(ws);
        this.studioInfo.set(ws, { host: msg.host === 'app' ? 'app' : 'browser', visible: msg.visible === true }); // an older studio that does not say is treated as unseen
        // a visibility update keeps its place; a first hello becomes the newest studio
        if (!known) this.studios.push(ws);
        return;
      }
      if (msg && msg.audience && typeof msg.audience === 'object') {
        this.onAudience(msg.audience);
        return;
      }
      if (msg && typeof msg.id === 'number') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(typeof msg.error === 'string' ? msg.error : 'Renderer reported an error'));
      }
    });
    const gone = () => {
      this.studios = this.studios.filter((s) => s !== ws);
      for (const [id, p] of this.pending) {
        if (p.ws === ws) {
          this.pending.delete(id);
          clearTimeout(p.timer);
          p.reject(new Error(`The ${this.appName} window disconnected while '${p.cmd}' was in progress.`));
        }
      }
    };
    ws.on('close', gone);
    ws.on('error', gone);
  }

  request<C extends CommandName>(
    cmd: C,
    params: CommandMap[C]['params'],
    timeoutMs = LONG_TIMEOUT_MS,
  ): Promise<CommandMap[C]['result']> {
    const ws = this.active();
    if (!ws) return Promise.reject(new StudioNotConnectedError(this.appName));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for the ${this.appName} window to finish '${cmd}'.`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer, ws, cmd });
      ws.send(JSON.stringify({ id, cmd, params }), (err) => {
        if (err) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Server shutting down'));
    }
    this.pending.clear();
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }
}
