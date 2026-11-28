/**
 * Canvas stage: the engine canvas hung on a dim wall. Zoom/pan with CSS transforms only, a brush
 * cursor overlay (transform-only geometry), a gallery plaque under the canvas and "follow brush".
 */
import type { CursorState } from '../engine/api';
import { clamp, h, prefersReducedMotion } from './util';
import { ICONS } from './icons';

interface View {
  s: number;
  tx: number;
  ty: number;
}

const MAX_ZOOM = 8;
const ZOOM_STEPS = [0.1, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const RING_BASE = 100;

export class Stage {
  readonly el: HTMLElement;
  private world: HTMLElement;
  private frame: HTMLElement;
  private cursorEl: HTMLElement;
  private ringHalo: SVGCircleElement;
  private ringColor: SVGCircleElement;
  private ringFill: SVGCircleElement;
  private dot: HTMLElement;
  readonly plaque: HTMLElement;
  private zoomLabel: HTMLElement;
  private followBtn: HTMLButtonElement;
  readonly dock: HTMLElement;

  private canvas: HTMLCanvasElement;
  private cw = 1;
  private ch = 1;
  private vw = 1;
  private vh = 1;
  private view: View = { s: 1, tx: 0, ty: 0 };
  private fitted = true;
  private dirty = false;
  private raf = 0;
  private anim: { from: View; to: View; t0: number; dur: number } | null = null;
  private lastCursor: CursorState | null = null;
  private lastRingD = -1;
  private lastColor = '';
  private follow = false;
  private compact = false;
  private spaceDown = false;
  private drag: { id: number; x: number; y: number; tx: number; ty: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; s: number; cx: number; cy: number; tx: number; ty: number } | null = null;
  /** Called whenever the zoom changes (for UI). */
  onZoom: (s: number, fitted: boolean) => void = () => {};

  constructor(host: HTMLElement, canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.el = host;
    this.frame = h('div.frame', null, canvas);
    this.world = h('div.world', null, this.frame);
    this.plaque = h('div.plaque');

    const ns = 'http://www.w3.org/2000/svg';
    const ringSvg = document.createElementNS(ns, 'svg');
    ringSvg.setAttribute('viewBox', `0 0 ${RING_BASE} ${RING_BASE}`);
    ringSvg.setAttribute('width', String(RING_BASE));
    ringSvg.setAttribute('height', String(RING_BASE));
    ringSvg.setAttribute('overflow', 'visible');
    const mk = (cls: string) => {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', '50');
      c.setAttribute('cy', '50');
      c.setAttribute('r', '50');
      c.setAttribute('class', cls);
      ringSvg.append(c);
      return c;
    };
    this.ringFill = mk('ring-fill');
    this.ringHalo = mk('ring-halo');
    this.ringColor = mk('ring-color');
    this.cursorEl = h('div.brush-cursor.lifted', { 'aria-hidden': 'true' });
    this.cursorEl.append(ringSvg);
    this.dot = h('div.brush-dot.lifted', { 'aria-hidden': 'true' });

    this.zoomLabel = h('button.zoom-label', { type: 'button', title: 'Fit to window (0) · Actual size (1)' }, '100%');
    this.followBtn = h('button.icon-btn.follow', { type: 'button', title: 'Follow brush (B)', 'aria-pressed': 'false' });
    this.followBtn.innerHTML = ICONS.follow;
    const zoomOut = h('button.icon-btn', { type: 'button', title: 'Zoom out (−)' });
    zoomOut.innerHTML = ICONS.minus;
    const zoomIn = h('button.icon-btn', { type: 'button', title: 'Zoom in (+)' });
    zoomIn.innerHTML = ICONS.plus;
    const fit = h('button.icon-btn', { type: 'button', title: 'Fit to window (0)' });
    fit.innerHTML = ICONS.fit;
    this.dock = h('div.zoom-dock.chrome', null, zoomOut, this.zoomLabel, zoomIn, h('span.dock-sep'), fit, this.followBtn);

    zoomOut.addEventListener('click', () => this.zoomStep(-1));
    zoomIn.addEventListener('click', () => this.zoomStep(1));
    fit.addEventListener('click', () => this.fit(true));
    this.zoomLabel.addEventListener('click', () => (this.fitted ? this.actualSize(true) : this.fit(true)));
    this.followBtn.addEventListener('click', () => this.setFollow(!this.follow));

    host.append(this.world, this.plaque, this.cursorEl, this.dot, this.dock);
    this.setCanvasSize(canvas.width, canvas.height);

    new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      this.vw = Math.max(1, r.width);
      this.vh = Math.max(1, r.height);
      if (this.fitted) this.view = this.fitView();
      else this.view = this.clampView(this.view);
      this.invalidate();
    }).observe(host);

    this.bindInput();
  }

  /** Engine canvas replaced or resized. */
  setCanvas(canvas: HTMLCanvasElement): void {
    if (canvas !== this.canvas) {
      this.canvas.replaceWith(canvas);
      this.canvas = canvas;
    }
    this.setCanvasSize(canvas.width, canvas.height);
    this.fit(false);
  }

  private setCanvasSize(w: number, hgt: number): void {
    this.cw = w;
    this.ch = hgt;
    this.frame.style.width = `${w}px`;
    this.frame.style.height = `${hgt}px`;
  }

  /** Compact = focus mode (less padding). */
  setCompact(c: boolean): void {
    this.compact = c;
    if (this.fitted) this.fit(true);
  }

  get zoom(): number {
    return this.view.s;
  }
  get isFitted(): boolean {
    return this.fitted;
  }
  get following(): boolean {
    return this.follow;
  }

  setFollow(on: boolean): void {
    this.follow = on;
    this.followBtn.setAttribute('aria-pressed', String(on));
    this.followBtn.classList.toggle('on', on);
  }

  private fitView(): View {
    const pad = this.compact ? 28 : 56;
    const bottomPad = this.compact ? 28 : 116; // room for plaque + dock
    const availW = Math.max(50, this.vw - pad * 2);
    const availH = Math.max(50, this.vh - pad - bottomPad);
    const s = Math.min(availW / this.cw, availH / this.ch, MAX_ZOOM);
    return {
      s,
      tx: (this.vw - this.cw * s) / 2,
      ty: pad + (availH - this.ch * s) / 2,
    };
  }

  private minZoom(): number {
    return Math.min(0.1, this.fitView().s * 0.5);
  }

  private clampView(v: View): View {
    const s = clamp(v.s, this.minZoom(), MAX_ZOOM);
    const w = this.cw * s;
    const hh = this.ch * s;
    const keep = 80; // always keep this much canvas on screen
    const tx = clamp(v.tx, Math.min(keep - w, (this.vw - w) / 2), Math.max(this.vw - keep, (this.vw - w) / 2));
    const ty = clamp(v.ty, Math.min(keep - hh, (this.vh - hh) / 2), Math.max(this.vh - keep, (this.vh - hh) / 2));
    return { s, tx, ty };
  }

  fit(animate: boolean): void {
    this.fitted = true;
    this.goTo(this.fitView(), animate);
  }

  actualSize(animate: boolean): void {
    this.zoomAt(1, this.vw / 2, this.vh / 2, animate);
  }

  zoomStep(dir: 1 | -1): void {
    const s = this.anim ? this.anim.to.s : this.view.s;
    let next: number;
    if (dir > 0) next = ZOOM_STEPS.find((z) => z > s * 1.01) ?? MAX_ZOOM;
    else next = [...ZOOM_STEPS].reverse().find((z) => z < s * 0.99) ?? this.minZoom();
    const focus = this.followPoint();
    this.zoomAt(next, focus.x, focus.y, true);
  }

  /** Zoom anchor: the brush if following and visible, else the viewport centre. */
  private followPoint(): { x: number; y: number } {
    if (this.follow && this.lastCursor) {
      const p = this.toScreen(this.lastCursor.x, this.lastCursor.y);
      if (p.x > 0 && p.y > 0 && p.x < this.vw && p.y < this.vh) return p;
    }
    return { x: this.vw / 2, y: this.vh / 2 };
  }

  zoomAt(s: number, sx: number, sy: number, animate: boolean): void {
    const base = this.anim ? this.anim.to : this.view;
    const ns = clamp(s, this.minZoom(), MAX_ZOOM);
    const cx = (sx - base.tx) / base.s;
    const cy = (sy - base.ty) / base.s;
    this.fitted = false;
    this.goTo(this.clampView({ s: ns, tx: sx - cx * ns, ty: sy - cy * ns }), animate);
  }

  private goTo(v: View, animate: boolean): void {
    if (animate && !prefersReducedMotion()) {
      this.anim = { from: { ...this.view }, to: v, t0: performance.now(), dur: 220 };
    } else {
      this.anim = null;
      this.view = v;
    }
    this.invalidate();
  }

  private toScreen(x: number, y: number): { x: number; y: number } {
    return { x: this.view.tx + x * this.view.s, y: this.view.ty + y * this.view.s };
  }

  private invalidate(): void {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    let again = false;
    if (this.anim) {
      const { from, to, t0, dur } = this.anim;
      const t = clamp((now - t0) / dur, 0, 1);
      const e = 1 - (1 - t) ** 3;
      // interpolate scale geometrically for a natural zoom
      const s = from.s * (to.s / from.s) ** e;
      const k = (s - from.s) / (to.s - from.s || 1);
      const kk = Math.abs(to.s - from.s) < 1e-6 ? e : k;
      this.view = { s, tx: from.tx + (to.tx - from.tx) * kk, ty: from.ty + (to.ty - from.ty) * kk };
      if (t >= 1) {
        this.view = to;
        this.anim = null;
      } else again = true;
      this.dirty = true;
    }
    if (this.followTick()) again = true;
    if (this.dirty) {
      this.dirty = false;
      this.apply();
    }
    if (again) this.raf = requestAnimationFrame(this.tick);
  };

  /** Gently pan so the brush stays in the central area when zoomed in. Returns true while moving. */
  private followTick(): boolean {
    const c = this.lastCursor;
    if (!this.follow || !c || !c.down || this.drag || this.anim) return false;
    const { s } = this.view;
    if (this.cw * s <= this.vw && this.ch * s <= this.vh) return false;
    const p = this.toScreen(c.x, c.y);
    const mx = this.vw * 0.22;
    const my = this.vh * 0.22;
    let dx = 0;
    let dy = 0;
    if (p.x < mx) dx = mx - p.x;
    else if (p.x > this.vw - mx) dx = this.vw - mx - p.x;
    if (p.y < my) dy = my - p.y;
    else if (p.y > this.vh - my) dy = this.vh - my - p.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return false;
    const next = this.clampView({ s, tx: this.view.tx + dx * 0.08, ty: this.view.ty + dy * 0.08 });
    if (Math.abs(next.tx - this.view.tx) < 0.05 && Math.abs(next.ty - this.view.ty) < 0.05) return false;
    this.view = next;
    this.fitted = false;
    this.dirty = true;
    return true;
  }

  private apply(): void {
    const { s, tx, ty } = this.view;
    this.world.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
    this.world.style.setProperty('--inv', String(1 / s));
    this.frame.classList.toggle('crisp', s > 1.01);
    // plaque hangs below the canvas, centred
    const px = tx + (this.cw * s) / 2;
    const py = ty + this.ch * s + 26;
    this.plaque.style.transform = `translate3d(${px}px, ${py}px, 0) translateX(-50%)`;
    this.plaque.classList.toggle('offscreen', py > this.vh - 30 || px < 0 || px > this.vw);
    this.zoomLabel.textContent = `${Math.round(s * 100)}%`;
    this.onZoom(s, this.fitted);
    if (this.lastCursor) this.placeCursor(this.lastCursor);
  }

  // ───────── presence: the brush hovering while the artist thinks, and the light of a look ─────────

  private ghost = false;
  private ghostRaf = 0;

  /** While on, the lifted brush stays faintly visible and drifts, like a hand hovering over the canvas. */
  setGhost(on: boolean): void {
    if (on === this.ghost) return;
    this.ghost = on;
    this.cursorEl.classList.toggle('ghost', on);
    if (!on) {
      cancelAnimationFrame(this.ghostRaf);
      this.ghostRaf = 0;
      if (this.lastCursor) this.placeCursor(this.lastCursor);
      return;
    }
    if (!this.lastCursor) {
      // nothing painted yet: hover over the middle of the canvas
      this.lastCursor = { x: this.cw / 2, y: this.ch * 0.46, pressure: 0, size: Math.max(28, this.cw / 40), angle: 0, brush: 'round', color: '#ece6da', down: false };
    }
    this.placeCursor(this.lastCursor);
    if (!prefersReducedMotion() && !this.ghostRaf) this.ghostRaf = requestAnimationFrame(this.ghostTick);
  }

  private ghostTick = (now: number): void => {
    this.ghostRaf = 0;
    if (!this.ghost) return;
    const c = this.lastCursor;
    if (c && !c.down) {
      const t = now / 1000;
      const a = 11 / this.view.s; // ~11 screen px of drift, whatever the zoom
      const x = c.x + (Math.sin(t * 0.61) + 0.5 * Math.sin(t * 0.23 + 1.3)) * a;
      const y = c.y + (Math.cos(t * 0.47) + 0.5 * Math.sin(t * 0.31)) * a * 0.75;
      this.placeCursor({ ...c, x, y });
    }
    this.ghostRaf = requestAnimationFrame(this.ghostTick);
  };

  /**
   * The artist looks at the canvas. With a region, that area stays lit while the rest dims a touch;
   * without one, a soft light passes over the whole painting.
   */
  look(region?: { x: number; y: number; width: number; height: number }): void {
    this.frame.querySelector('.look')?.remove();
    const veil = h('div.look', { 'aria-hidden': 'true' });
    const whole = !region || (region.width >= this.cw * 0.9 && region.height >= this.ch * 0.9);
    if (whole) veil.append(h('div.look-sweep'));
    else {
      const x = clamp(region!.x, 0, this.cw - 8);
      const y = clamp(region!.y, 0, this.ch - 8);
      const win = h('div.look-win');
      win.style.left = `${x}px`;
      win.style.top = `${y}px`;
      win.style.width = `${Math.max(8, Math.min(region!.width, this.cw - x))}px`;
      win.style.height = `${Math.max(8, Math.min(region!.height, this.ch - y))}px`;
      veil.append(win);
    }
    this.frame.append(veil);
    requestAnimationFrame(() => requestAnimationFrame(() => veil.classList.add('in')));
    setTimeout(() => veil.classList.remove('in'), whole ? 1900 : 2600);
    setTimeout(() => veil.remove(), whole ? 3000 : 3700);
  }

  /** Where on the canvas a region sits, in words ("upper left"). */
  whereIs(region: { x: number; y: number; width: number; height: number }): string {
    const cx = (region.x + region.width / 2) / this.cw;
    const cy = (region.y + region.height / 2) / this.ch;
    const v = cy < 0.38 ? 'upper' : cy > 0.62 ? 'lower' : '';
    const hz = cx < 0.38 ? 'left' : cx > 0.62 ? 'right' : '';
    if (!v && !hz) return 'centre';
    if (v && hz) return `${v} ${hz}`;
    return v ? `${v} part` : `${hz} side`;
  }

  /** Engine 'cursor' event. */
  cursor(c: CursorState): void {
    this.lastCursor = c;
    this.placeCursor(c);
    const lifted = !c.down;
    this.cursorEl.classList.toggle('lifted', lifted);
    this.dot.classList.toggle('lifted', lifted);
    if (this.follow && c.down && !this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private placeCursor(c: CursorState): void {
    const { s } = this.view;
    const p = this.toScreen(c.x, c.y);
    const d = Math.max(6, c.size * s);
    const k = d / RING_BASE;
    this.cursorEl.style.transform = `translate3d(${p.x - RING_BASE / 2}px, ${p.y - RING_BASE / 2}px, 0) scale(${k})`;
    this.dot.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
    if (Math.abs(d - this.lastRingD) > d * 0.03) {
      this.lastRingD = d;
      // keep on-screen stroke widths constant regardless of scale
      this.ringColor.style.strokeWidth = String(1.5 / k);
      this.ringHalo.style.strokeWidth = String(3.5 / k);
    }
    if (c.color !== this.lastColor) {
      this.lastColor = c.color;
      this.cursorEl.style.setProperty('--paint', c.brush === 'blender' ? '#d8d2c6' : c.color);
    }
  }

  private bindInput(): void {
    const host = this.el;
    host.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = host.getBoundingClientRect();
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        const lineMode = e.deltaMode !== 0;
        const mouseWheel = lineMode || (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40);
        if (e.ctrlKey || e.metaKey || mouseWheel) {
          const dy = lineMode ? e.deltaY * 16 : e.deltaY;
          const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022));
          const base = this.anim ? this.anim.to : this.view;
          this.anim = null;
          this.view = base;
          this.zoomAt(base.s * factor, sx, sy, false);
        } else {
          this.anim = null;
          this.fitted = false;
          this.view = this.clampView({ s: this.view.s, tx: this.view.tx - e.deltaX, ty: this.view.ty - e.deltaY });
          this.invalidate();
        }
      },
      { passive: false },
    );

    host.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.chrome, .invite, button, a')) return;
      if (e.button !== 0 && e.button !== 1) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      host.setPointerCapture(e.pointerId);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const r = host.getBoundingClientRect();
        this.drag = null;
        this.pinch = {
          d: Math.hypot(a.x - b.x, a.y - b.y),
          s: this.view.s,
          cx: (a.x + b.x) / 2 - r.left,
          cy: (a.y + b.y) / 2 - r.top,
          tx: this.view.tx,
          ty: this.view.ty,
        };
        return;
      }
      this.anim = null;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: this.view.tx, ty: this.view.ty };
      host.classList.add('panning');
    });
    host.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const p = this.pinch;
        const s = clamp((p.s * Math.hypot(a.x - b.x, a.y - b.y)) / (p.d || 1), this.minZoom(), MAX_ZOOM);
        const cx = (p.cx - p.tx) / p.s;
        const cy = (p.cy - p.ty) / p.s;
        this.fitted = false;
        this.view = this.clampView({ s, tx: p.cx - cx * s, ty: p.cy - cy * s });
        this.invalidate();
        return;
      }
      if (!this.drag || e.pointerId !== this.drag.id) return;
      this.fitted = false;
      this.view = this.clampView({
        s: this.view.s,
        tx: this.drag.tx + e.clientX - this.drag.x,
        ty: this.drag.ty + e.clientY - this.drag.y,
      });
      this.invalidate();
    });
    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.drag && this.drag.id === e.pointerId) {
        this.drag = null;
        host.classList.remove('panning');
      }
    };
    host.addEventListener('pointerup', end);
    host.addEventListener('pointercancel', end);
    host.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.chrome, .invite')) return;
      const r = host.getBoundingClientRect();
      if (this.fitted) this.zoomAt(Math.max(1, this.view.s * 2), e.clientX - r.left, e.clientY - r.top, true);
      else this.fit(true);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !this.spaceDown && !(e.target as HTMLElement).closest('input, textarea, button')) {
        this.spaceDown = true;
        host.classList.add('space');
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spaceDown = false;
        host.classList.remove('space');
      }
    });
    window.addEventListener('blur', () => {
      this.spaceDown = false;
      host.classList.remove('space');
    });
  }
}
