// The artist's notes, whispered in a corner of the studio. One line at a time: each fades and
// sharpens into place, lingers long enough to read, then dissolves as the next one arrives.
// Everything animates with opacity / transform / filter only, so it stays on the compositor.

export type NoteKind = 'note' | 'event' | 'error';

interface Pending {
  text: string;
  kind: NoteKind;
  color?: string;
  /** Pigments being mixed and what they make; drawn as daubs that melt into one. */
  mix?: { colors: string[]; result: string };
}

const MIN_SHOW_MS = 2200; // when notes queue up, each still gets this long
const FADE_OUT_MS = 1100;
/** The status word shares this spot: give it time to fade before a line comes in. */
const HANDOFF_MS = 450;

export class CornerNotes {
  readonly el: HTMLElement;
  private queue: Pending[] = [];
  private current: { el: HTMLElement; shownAt: number; timer: number } | null = null;
  private pump = 0;
  /** Whether the notes currently hold the corner (the status word steps aside meanwhile). */
  private holding = false;
  private release = 0;
  /** Called when the notes take the corner (true) and when they hand it back (false). */
  onHold: (holding: boolean) => void = () => {};

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'corner-notes';
    this.el.setAttribute('aria-live', 'polite');
  }

  say(text: string, kind: NoteKind = 'note', color?: string): void {
    const t = text.trim();
    if (!t) return;
    const last = this.queue[this.queue.length - 1];
    if (last && last.text === t) return;
    // never let a backlog grow: keep the most recent few, the moment matters more than the history
    this.queue.push({ text: t, kind, ...(color ? { color } : {}) });
    if (this.queue.length > 3) this.queue.splice(0, this.queue.length - 3);
    this.next();
  }

  /** Show a colour mix: the pigments, then the colour they become. */
  mix(colors: string[], result: string): void {
    this.queue.push({ text: 'mixing', kind: 'event', mix: { colors: colors.slice(0, 5), result } });
    if (this.queue.length > 3) this.queue.splice(0, this.queue.length - 3);
    this.next();
  }

  clear(): void {
    this.queue = [];
    if (this.current) this.dismiss(this.current);
    this.maybeRelease();
  }

  /** Once the last line has faded, hand the corner back to the status word. */
  private maybeRelease(): void {
    clearTimeout(this.release);
    if (!this.holding) return;
    this.release = window.setTimeout(() => {
      if (this.current || this.queue.length) return;
      this.holding = false;
      this.onHold(false);
    }, FADE_OUT_MS - 200);
  }

  private readMs(p: Pending): number {
    return p.mix ? 4200 : Math.min(9000, 3600 + p.text.length * 45);
  }

  private next(): void {
    clearTimeout(this.pump);
    if (!this.queue.length) return this.maybeRelease();
    clearTimeout(this.release);
    if (!this.holding) {
      this.holding = true;
      this.onHold(true);
      this.pump = window.setTimeout(() => this.next(), HANDOFF_MS);
      return;
    }
    if (this.current) {
      const shown = performance.now() - this.current.shownAt;
      if (shown < MIN_SHOW_MS) {
        this.pump = window.setTimeout(() => this.next(), MIN_SHOW_MS - shown);
        return;
      }
      this.dismiss(this.current);
    }
    const p = this.queue.shift()!;
    const line = document.createElement('div');
    line.className = `cn-line cn-${p.kind}`;
    if (p.mix) {
      const pot = document.createElement('span');
      pot.className = 'cn-mix';
      p.mix.colors.forEach((c, i) => {
        const d = document.createElement('span');
        d.className = 'cn-mix-in';
        d.style.setProperty('--c', c);
        d.style.setProperty('--i', String(i - (p.mix!.colors.length - 1) / 2));
        pot.append(d);
      });
      const out = document.createElement('span');
      out.className = 'cn-mix-out';
      out.style.setProperty('--c', p.mix.result);
      pot.append(out);
      line.classList.add('cn-mixing');
      line.append(pot);
    } else if (p.color) {
      const dot = document.createElement('span');
      dot.className = 'cn-daub';
      dot.style.setProperty('--c', p.color);
      line.append(dot);
    }
    const span = document.createElement('span');
    span.className = 'cn-text';
    span.textContent = p.text;
    line.append(span);
    this.el.append(line);
    // two frames so the starting state is committed before the transition begins
    requestAnimationFrame(() => requestAnimationFrame(() => line.classList.add('in')));
    const cur = { el: line, shownAt: performance.now(), timer: 0 };
    cur.timer = window.setTimeout(() => {
      if (this.current === cur) {
        this.dismiss(cur);
        this.next();
      }
    }, this.readMs(p));
    this.current = cur;
    if (this.queue.length) this.pump = window.setTimeout(() => this.next(), MIN_SHOW_MS);
  }

  private dismiss(cur: { el: HTMLElement; timer: number }): void {
    clearTimeout(cur.timer);
    if (this.current === cur) this.current = null;
    cur.el.classList.remove('in');
    cur.el.classList.add('out');
    setTimeout(() => cur.el.remove(), FADE_OUT_MS + 50);
  }
}
