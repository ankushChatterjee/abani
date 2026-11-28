/** Toasts and popovers. */
import { ICONS } from './icons';
import { h } from './util';

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
  primary?: boolean;
}

export interface ToastOpts {
  title: string;
  detail?: string;
  /** Monospace detail (paths). */
  mono?: boolean;
  tone?: 'info' | 'success' | 'error' | 'busy';
  actions?: ToastAction[];
  /** ms; 0 = sticky. */
  duration?: number;
}

export class Toaster {
  constructor(private host: HTMLElement) {}

  show(o: ToastOpts): { close: () => void; update: (o: ToastOpts) => void } {
    const el = h('div.toast', { role: 'status' });
    let timer = 0;
    const close = () => {
      clearTimeout(timer);
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 220);
    };
    const render = (o: ToastOpts) => {
      clearTimeout(timer);
      el.className = `toast tone-${o.tone ?? 'info'}`;
      el.textContent = '';
      const text = h('div.toast-text', null, h('div.toast-title', null, o.title));
      // mono details are paths: right-to-left overflow keeps the file name visible; LRMs keep punctuation in place
      if (o.detail) text.append(h(o.mono ? 'div.toast-detail.mono' : 'div.toast-detail', { title: o.detail }, o.mono ? `‎${o.detail}‎` : o.detail));
      el.append(h('span.toast-mark', { 'aria-hidden': 'true' }), text);
      const acts = h('div.toast-actions');
      for (const a of o.actions ?? []) {
        const b = h(a.primary ? 'button.btn.small.primary' : 'button.btn.small', { type: 'button' }, a.label);
        b.addEventListener('click', async () => {
          await a.run();
        });
        acts.append(b);
      }
      const x = h('button.icon-btn.small.toast-close', { type: 'button', 'aria-label': 'Dismiss' });
      x.innerHTML = ICONS.close;
      x.addEventListener('click', close);
      acts.append(x);
      el.append(acts);
      const d = o.duration ?? (o.tone === 'error' ? 9000 : o.tone === 'busy' ? 0 : 6000);
      if (d) timer = window.setTimeout(close, d);
    };
    render(o);
    this.host.append(el);
    // cap visible toasts
    while (this.host.childElementCount > 4) this.host.firstElementChild!.remove();
    return { close, update: render };
  }
}

/** A popover anchored to a button; closes on outside click / Esc. Only one open at a time. */
export class Popover {
  static open: Popover | null = null;
  readonly el: HTMLElement;
  constructor(
    private anchor: HTMLElement,
    content: HTMLElement,
    private placement: 'below-end' | 'above-start' | 'below-start' = 'below-end',
    cls = '',
  ) {
    this.el = h(`div.popover${cls ? '.' + cls : ''}` as 'div', { role: 'dialog' }, content);
    this.el.hidden = true;
    document.body.append(this.el);
    anchor.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.isOpen && !this.el.contains(e.target as Node) && !this.anchor.contains(e.target as Node)) this.close();
    });
    window.addEventListener('resize', () => this.isOpen && this.position());
  }
  get isOpen(): boolean {
    return !this.el.hidden;
  }
  toggle(): void {
    if (this.isOpen) this.close();
    else this.show();
  }
  show(anchor?: HTMLElement): void {
    if (anchor) this.anchor = anchor;
    if (Popover.open && Popover.open !== this) Popover.open.close();
    Popover.open = this;
    this.el.hidden = false;
    this.position();
    this.anchor.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => this.el.classList.add('shown'));
  }
  close(): void {
    if (this.el.hidden) return;
    this.el.classList.remove('shown');
    this.el.hidden = true;
    this.anchor.setAttribute('aria-expanded', 'false');
    if (Popover.open === this) Popover.open = null;
  }
  private position(): void {
    const r = this.anchor.getBoundingClientRect();
    const pw = this.el.offsetWidth;
    const ph = this.el.offsetHeight;
    const m = 10;
    let x: number;
    let y: number;
    if (this.placement === 'below-end') {
      x = r.right - pw;
      y = r.bottom + 8;
    } else if (this.placement === 'below-start') {
      x = r.left;
      y = r.bottom + 8;
    } else {
      x = r.left;
      y = r.top - ph - 8;
    }
    x = Math.max(m, Math.min(window.innerWidth - pw - m, x));
    y = Math.max(m, Math.min(window.innerHeight - ph - m, y));
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }
}
