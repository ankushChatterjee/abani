// Presence: what the artist is doing when no stroke is moving. Built only from things that really
// happened: which tool the agent called, where it looked, what it mixed, and what it chose to say.
// Everything here is quiet by design: one status word, one fading line, one hovering brush.
import type { StudioEvent } from '../../shared/protocol';
import type { PaintEngine } from '../engine/api';
import type { CornerNotes } from './notes';
import type { Stage } from './stage';

export type PresenceState = 'painting' | 'looking' | 'mixing' | 'thinking' | 'resting';

const LOOK_MS = 2800;
const MIX_MS = 3200;
/** With no call for this long the artist is no longer "thinking", just away. */
const REST_AFTER_MS = 90_000;

type Region = { x: number; y: number; width: number; height: number };

export interface PresenceOpts {
  engine: PaintEngine;
  stage: Stage;
  notes: CornerNotes;
  /** The status line element and its text node holder. */
  statusEl: HTMLElement;
  statusText: HTMLElement;
  onIntent: (idea: string, stages: string[]) => void;
  /** Any sign of life from the agent (used to dismiss the invitation). */
  onActivity: () => void;
}

export class Presence {
  state: PresenceState = 'resting';
  private busy = false;
  private lookUntil = 0;
  private lookLabel = 'Looking';
  private mixUntil = 0;
  private lastActive = 0;
  private timer = 0;
  private pendingRegion: Region | undefined;
  /** Tools the artist is waiting on right now (they block until the brush finishes). */
  private waiting = 0;
  onWaiting: (waiting: boolean) => void = () => {};

  constructor(private o: PresenceOpts) {
    o.engine.on('busy', () => {
      this.busy = true;
      this.update();
    });
    o.engine.on('idle', () => {
      this.busy = false;
      this.lastActive = performance.now();
      this.update();
    });
    o.engine.on('canvas', () => this.update());
  }

  handle(ev: StudioEvent): void {
    const now = performance.now();
    if (ev.event === 'intent') {
      this.lastActive = now;
      this.o.onIntent(ev.idea, ev.stages);
      this.update();
      return;
    }
    if (ev.event === 'heard') {
      this.o.notes.say(ev.request ? 'The artist has your note' : 'The artist heard the applause', 'event');
      return;
    }
    this.lastActive = now;
    this.o.onActivity();
    const blocking = ev.tool === 'view_canvas' || ev.tool === 'dry_canvas' || ev.tool === 'undo' || ev.tool === 'save_artwork' || ev.tool === 'get_studio';
    if (ev.phase === 'start') {
      if (ev.thought) this.o.notes.say(ev.thought, 'note');
      if (ev.tool === 'view_canvas') this.pendingRegion = ev.region;
      if (blocking) {
        this.waiting++;
        this.onWaiting(true);
      }
    } else {
      if (blocking) {
        this.waiting = Math.max(0, this.waiting - 1);
        if (!this.waiting) this.onWaiting(false);
      }
      if (ev.ok !== false) {
        switch (ev.tool) {
          case 'view_canvas': {
            // the snapshot was just taken: this is the moment the artist is actually looking
            const r = this.pendingRegion;
            this.o.stage.look(r);
            const whole = !r || (r.width >= this.o.engine.info.width * 0.9 && r.height >= this.o.engine.info.height * 0.9);
            this.lookLabel = whole ? 'Stepping back to look' : `Studying the ${this.o.stage.whereIs(r!)}`;
            this.lookUntil = now + LOOK_MS;
            break;
          }
          case 'mix_colors':
            if (ev.mix) this.o.notes.mix(ev.mix.colors, ev.mix.result);
            this.mixUntil = now + MIX_MS;
            break;
          case 'dry_canvas':
            this.o.notes.say('Letting the paint dry', 'event');
            break;
          case 'undo':
            this.o.notes.say('Took that back', 'event');
            break;
          default:
            break;
        }
      }
      if (ev.tool === 'view_canvas') this.pendingRegion = undefined;
    }
    this.update();
  }

  private compute(now: number): PresenceState {
    if (this.busy) return 'painting';
    if (now < this.lookUntil) return 'looking';
    if (now < this.mixUntil) return 'mixing';
    if (this.lastActive && now - this.lastActive < REST_AFTER_MS) return 'thinking';
    return 'resting';
  }

  private update(): void {
    clearTimeout(this.timer);
    const now = performance.now();
    const s = this.compute(now);
    this.state = s;
    const { statusEl, statusText, stage } = this.o;
    statusEl.dataset.state = s;
    statusEl.classList.toggle('on', s === 'painting');
    statusText.textContent = s === 'painting' ? 'Painting' : s === 'looking' ? this.lookLabel : s === 'mixing' ? 'Mixing a colour' : s === 'thinking' ? 'Thinking' : 'Resting';
    stage.setGhost(s === 'thinking' || s === 'mixing');
    // wake up at the next moment the state can change by itself
    const next = [this.lookUntil, this.mixUntil, this.lastActive ? this.lastActive + REST_AFTER_MS : 0].filter((t) => t > now);
    if (next.length && !this.busy) this.timer = window.setTimeout(() => this.update(), Math.min(...next) - now + 30);
  }
}
