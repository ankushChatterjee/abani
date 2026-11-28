/**
 * Video recording of the engine canvas.
 * - "process" mode (default): the recorder pauses ~0.7 s after the engine goes idle and resumes on
 *   'busy', so the video contains only painting, none of the AI's thinking time.
 * - "live" mode: wall-clock recording.
 */
import type { PaintEngine } from '../engine/api';
import { Emitter } from './util';

export type RecordMode = 'process' | 'live';

export interface RecorderEvents {
  state: { recording: boolean; paused: boolean };
  /** Finished recording, ready to save. */
  finished: { blob: Blob; ext: string; durationMs: number; reason?: string };
  error: string;
}

const CANDIDATES: [string, string][] = [
  ['video/mp4;codecs=avc1.640033', 'mp4'],
  ['video/mp4;codecs=avc1.4d0033', 'mp4'],
  ['video/mp4;codecs=avc1', 'mp4'],
  ['video/mp4;codecs=h264', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9', 'webm'],
  ['video/webm;codecs=vp8', 'webm'],
  ['video/webm', 'webm'],
];

export function pickMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const [mime, ext] of CANDIDATES) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

const IDLE_PAUSE_MS = 700;

export class Recorder extends Emitter<RecorderEvents> {
  mode: RecordMode = 'process';
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private ext = 'webm';
  private idleTimer = 0;
  private engineBusy = false;
  /** Accumulated recorded (unpaused) time. */
  private accMs = 0;
  private runningSince = 0;
  private stopReason: string | undefined;
  private size = { w: 0, h: 0 };
  private stream: MediaStream | null = null;

  constructor(private engine: PaintEngine) {
    super();
    engine.on('busy', () => {
      this.engineBusy = true;
      clearTimeout(this.idleTimer);
      if (this.rec && this.mode === 'process' && this.rec.state === 'paused') this.resume();
    });
    engine.on('idle', () => {
      this.engineBusy = false;
      this.scheduleIdlePause();
    });
    engine.on('canvas', (info) => {
      if (this.rec && (info.width !== this.size.w || info.height !== this.size.h)) {
        this.stop('The canvas size changed, so the recording was finished and saved.');
      }
    });
  }

  get recording(): boolean {
    return !!this.rec;
  }
  get paused(): boolean {
    return this.rec?.state === 'paused';
  }
  get elapsedMs(): number {
    return this.accMs + (this.runningSince ? performance.now() - this.runningSince : 0);
  }
  static supported(): boolean {
    return pickMime() !== null && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  }

  setMode(mode: RecordMode): void {
    this.mode = mode;
    if (!this.rec) return;
    if (mode === 'live' && this.rec.state === 'paused') this.resume();
    if (mode === 'process' && !this.engineBusy) this.scheduleIdlePause();
  }

  start(): void {
    if (this.rec) return;
    const picked = pickMime();
    if (!picked) {
      this.emit('error', 'Video recording is not supported in this browser.');
      return;
    }
    const canvas = this.engine.canvas;
    this.size = { w: canvas.width, h: canvas.height };
    const pixels = canvas.width * canvas.height;
    const bitrate = Math.round(Math.min(25e6, Math.max(16e6, (pixels / (1920 * 1080)) * 20e6)));
    let rec: MediaRecorder;
    try {
      this.stream = canvas.captureStream(60);
      rec = new MediaRecorder(this.stream, { mimeType: picked.mime, videoBitsPerSecond: bitrate });
    } catch (err) {
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.emit('error', `Could not start recording: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    this.ext = picked.ext;
    this.chunks = [];
    this.accMs = 0;
    this.stopReason = undefined;
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(this.chunks, { type: picked.mime.split(';')[0] });
      const durationMs = this.elapsedMsFinal;
      this.chunks = [];
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.rec = null;
      this.emit('state', { recording: false, paused: false });
      if (blob.size > 0) this.emit('finished', { blob, ext: this.ext, durationMs, reason: this.stopReason });
      else this.emit('error', 'The recording was empty.');
    };
    rec.onerror = () => this.emit('error', 'The recorder stopped unexpectedly.');
    this.rec = rec;
    rec.start(1000);
    this.runningSince = performance.now();
    this.emit('state', { recording: true, paused: false });
    this.engineBusy = this.engine.pendingStrokes > 0;
    if (this.mode === 'process' && !this.engineBusy) this.scheduleIdlePause();
  }

  private elapsedMsFinal = 0;

  stop(reason?: string): void {
    const rec = this.rec;
    if (!rec) return;
    clearTimeout(this.idleTimer);
    this.stopReason = reason;
    this.elapsedMsFinal = this.elapsedMs;
    this.accMs = this.elapsedMsFinal;
    this.runningSince = 0;
    if (rec.state !== 'inactive') {
      try {
        rec.requestData();
      } catch {
        /* ignore */
      }
      rec.stop();
    }
  }

  private scheduleIdlePause(): void {
    clearTimeout(this.idleTimer);
    if (!this.rec || this.mode !== 'process') return;
    this.idleTimer = window.setTimeout(() => {
      if (this.rec && this.rec.state === 'recording' && !this.engineBusy && this.mode === 'process') {
        this.rec.pause();
        this.accMs += performance.now() - this.runningSince;
        this.runningSince = 0;
        this.emit('state', { recording: true, paused: true });
      }
    }, IDLE_PAUSE_MS);
  }

  private resume(): void {
    if (!this.rec || this.rec.state !== 'paused') return;
    this.rec.resume();
    this.runningSince = performance.now();
    this.emit('state', { recording: true, paused: false });
  }
}
