// The gallery, as a second room of the studio: paintings float on black, each lit by a soft glow
// of its own colours, with a quiet label (title; artist · year · medium). Clicking one opens it
// under a moving lamp that rakes across the paint.
import type { BrushId, GalleryItem, SurfaceId } from '../../shared/protocol';
import { PaintingViewer } from './viewer';
import './gallery.css';

const MEDIUM_OF: Partial<Record<BrushId, string>> = {
  round: 'oil', flat: 'oil', filbert: 'oil', fan: 'oil', palette_knife: 'oil', dry_brush: 'oil', airbrush: 'oil',
  wash: 'watercolour', watercolor_round: 'watercolour', ink: 'ink', charcoal: 'charcoal',
};
const SUPPORT: Record<SurfaceId, string> = {
  linen: 'linen', cotton: 'cotton canvas', cold_press: 'cold-press paper', hot_press: 'hot-press paper', smooth: 'board',
};

const TEMPLATE = `
  <div class="gv-scroll">
    <nav class="gv-rooms" aria-label="Filter by artist"></nav>
    <section class="gv-wall" aria-live="polite"></section>
    <section class="gv-empty" hidden>
      <p>Nothing here yet.</p>
      <p class="dim">When an AI finishes a painting and calls <em>save_artwork</em>, it appears here.</p>
    </section>
  </div>`;

const VIEWER = `
  <div class="gv-stage">
    <canvas class="gv-gl"></canvas>
    <div class="gv-hint">Move to light the paint · scroll to look closer · double-click to reset</div>
    <button class="gv-nav gv-prev" type="button" aria-label="Previous painting">‹</button>
    <button class="gv-nav gv-next" type="button" aria-label="Next painting">›</button>
  </div>
  <aside class="gv-card">
    <button class="gv-close" type="button" aria-label="Close (Esc)">×</button>
    <div class="gv-card-scroll">
      <div class="gv-label gv-label-lg">
        <div class="gv-artist"></div>
        <h2 class="gv-work"></h2>
        <div class="gv-medium"></div>
      </div>
      <section class="gv-sec gv-sec-notes"><h3>From the artist's notes</h3><ol class="gv-notes"></ol></section>
    </div>
    <div class="gv-actions">
      <button class="gv-btn gv-reveal" type="button">Reveal file</button>
      <a class="gv-btn gv-open" target="_blank" rel="noopener">Open full size</a>
    </div>
  </aside>`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const artistOf = (it: GalleryItem) => it.model || 'Unknown artist';
const year = (it: GalleryItem) => new Date(it.savedAt).getFullYear();

/** "Oil and ink on linen" — from the brushes used, or the stored description for older works. */
function mediumOf(it: GalleryItem): string {
  const used = new Set<string>();
  for (const [b, n] of Object.entries(it.brushes)) if (n && MEDIUM_OF[b as BrushId]) used.add(MEDIUM_OF[b as BrushId]!);
  const order = ['oil', 'watercolour', 'ink', 'charcoal'].filter((m) => used.has(m));
  const support = SUPPORT[it.surface] ?? it.surface;
  if (!order.length) return it.medium ?? `On ${support}`;
  const list = order.length === 1 ? order[0] : `${order.slice(0, -1).join(', ')} and ${order[order.length - 1]}`;
  return `${list[0].toUpperCase()}${list.slice(1)} on ${support}`;
}

/** A quiet label under each work: title, then artist · year · medium. */
function label(it: GalleryItem): HTMLElement {
  const box = el('div', 'gv-label');
  box.append(el('div', 'gv-l-title', it.title), el('div', 'gv-l-meta', `${artistOf(it)} · ${year(it)} · ${mediumOf(it)}`));
  return box;
}

export interface GalleryView {
  readonly visible: boolean;
  show(): void;
  hide(): void;
  refresh(): void;
  /** true if it handled the key (viewer open, or Esc). */
  key(e: KeyboardEvent): boolean;
}

export function createGalleryView(host: HTMLElement, opts: { origin: string; isElectron: boolean; onLeave: () => void }): GalleryView {
  const { origin } = opts;
  host.classList.add('gallery-view');
  host.innerHTML = TEMPLATE;
  const q = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = host) => root.querySelector(s) as T;
  const scroller = q('.gv-scroll');
  const wall = q('.gv-wall');

  const viewerEl = el('div', 'gv-viewer');
  viewerEl.hidden = true;
  viewerEl.setAttribute('role', 'dialog');
  viewerEl.setAttribute('aria-modal', 'true');
  viewerEl.innerHTML = VIEWER;
  document.body.append(viewerEl);
  const v = <T extends HTMLElement = HTMLElement>(s: string) => q<T>(s, viewerEl);

  let items: GalleryItem[] = [];
  let filter = 'all';
  let signature = '';
  let visible = false;
  let poll = 0;
  const shown = () => (filter === 'all' ? items : items.filter((i) => artistOf(i) === filter));

  async function load(): Promise<void> {
    try {
      const data = (await (await fetch(`${origin}/api/gallery`, { cache: 'no-store' })).json()) as { items: GalleryItem[] };
      const sig = data.items.map((i) => i.id + i.savedAt).join('|');
      if (sig === signature) return;
      signature = sig;
      items = data.items;
      if (filter !== 'all' && !items.some((i) => artistOf(i) === filter)) filter = 'all';
      render();
    } catch (e) {
      q('.gv-empty').hidden = false;
      q('.gv-empty p').textContent = 'The gallery is unavailable: the studio server cannot be reached.';
      console.warn('[gallery]', e);
    }
  }

  function render(): void {
    const artists = new Map<string, number>();
    for (const it of items) artists.set(artistOf(it), (artists.get(artistOf(it)) ?? 0) + 1);

    const rooms = q('.gv-rooms');
    rooms.replaceChildren();
    if (artists.size > 1) {
      const mk = (key: string, name: string, n: number) => {
        const b = el('button', 'gv-room' + (filter === key ? ' on' : ''));
        b.type = 'button';
        b.append(el('span', '', name), el('sup', '', String(n)));
        b.addEventListener('click', () => {
          filter = key;
          render();
        });
        rooms.append(b);
      };
      mk('all', 'All works', items.length);
      for (const [a, n] of [...artists].sort((x, y) => y[1] - x[1])) mk(a, a, n);
    }

    q('.gv-empty').hidden = items.length > 0;
    wall.replaceChildren(...shown().map((it, i) => card(it, i)));
    layout();
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) {
      e.target.classList.add('in');
      io.unobserve(e.target);
    }
  }, { root: scroller, rootMargin: '80px' });

  function card(it: GalleryItem, idx: number): HTMLElement {
    const fig = el('figure', 'gv-work-card');
    fig.dataset.aspect = String(it.width / Math.max(1, it.height));
    fig.style.setProperty('--delay', `${Math.min(idx, 10) * 70}ms`);
    const frame = el('button', 'gv-frame');
    frame.type = 'button';
    frame.setAttribute('aria-label', `${it.title}, by ${artistOf(it)}`);
    const img = el('img');
    img.src = origin + it.thumbUrl;
    img.alt = it.title;
    img.decoding = 'async';
    img.loading = 'lazy';
    img.addEventListener('load', () => fig.classList.add('loaded'));
    // the painting's own colours, blurred, glowing into the dark around it
    const glow = el('span', 'gv-glow');
    glow.style.backgroundImage = `url("${origin + it.thumbUrl}")`;
    const canvas = el('span', 'gv-canvas');
    canvas.append(img, el('span', 'gv-sheen'));
    frame.append(glow, canvas);
    frame.addEventListener('click', () => openViewer(it.id));
    frame.addEventListener('pointermove', (e) => {
      const r = frame.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      frame.style.setProperty('--rx', `${(0.5 - y) * 3}deg`);
      frame.style.setProperty('--ry', `${(x - 0.5) * 4}deg`);
      frame.style.setProperty('--mx', `${x * 100}%`);
      frame.style.setProperty('--my', `${y * 100}%`);
    });
    frame.addEventListener('pointerleave', () => {
      frame.style.setProperty('--rx', '0deg');
      frame.style.setProperty('--ry', '0deg');
    });
    fig.append(frame, label(it));
    io.observe(fig);
    return fig;
  }

  /** Justified rows, newest first: every row of frames spans the wall exactly. */
  function layout(): void {
    const W = wall.clientWidth;
    if (!W) return;
    const narrow = W < 700;
    const gap = narrow ? 32 : 72;
    const pad = 0;
    const target = Math.max(220, Math.min(460, W / 3));
    const figs = [...wall.children] as HTMLElement[];
    let row: HTMLElement[] = [];
    let sum = 0;
    const flush = (last: boolean) => {
      if (!row.length) return;
      let h = (W - gap * (row.length - 1) - 2 * pad * row.length) / sum;
      if (last) h = Math.min(h, target * 1.1);
      for (const f of row) {
        const w = Math.floor(h * Number(f.dataset.aspect));
        f.style.width = `${w + 2 * pad}px`;
        const c = f.querySelector('.gv-canvas') as HTMLElement;
        c.style.width = `${w}px`;
        c.style.height = `${Math.round(h)}px`;
      }
      row = [];
      sum = 0;
    };
    for (const f of figs) {
      row.push(f);
      sum += Number(f.dataset.aspect);
      if (sum * target + (gap + 2 * pad) * row.length >= W) flush(false);
    }
    flush(true);
    wall.style.setProperty('--gap', `${gap}px`);
    wall.style.setProperty('--pad', `${pad}px`);
  }
  let layoutRaf = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(layoutRaf);
    layoutRaf = requestAnimationFrame(layout);
  }).observe(wall);

  // ───────────── viewer ─────────────
  let viewer: PaintingViewer | null = null;
  let current = -1;
  const hint = v('.gv-hint');

  function openViewer(id: string): void {
    const list = shown();
    current = list.findIndex((i) => i.id === id);
    if (current < 0) return;
    if (!viewer) {
      try {
        viewer = new PaintingViewer(v<HTMLCanvasElement>('.gv-gl'), v('.gv-stage'), (s) => hint.classList.toggle('show', s));
      } catch (e) {
        console.warn('[viewer]', e);
        window.open(origin + list[current].imageUrl, '_blank');
        return;
      }
    }
    viewerEl.hidden = false;
    requestAnimationFrame(() => viewerEl.classList.add('open'));
    showItem(list[current]);
    v('.gv-close').focus({ preventScroll: true });
  }

  function closeViewer(): void {
    viewerEl.classList.remove('open');
    viewer?.hide();
    setTimeout(() => {
      if (!viewerEl.classList.contains('open')) viewerEl.hidden = true;
    }, 260);
  }

  function step(d: number): void {
    const list = shown();
    if (!list.length) return;
    current = (current + d + list.length) % list.length;
    showItem(list[current]);
  }

  function showItem(it: GalleryItem): void {
    void viewer?.show(origin + it.thumbUrl, origin + it.imageUrl);
    v('.gv-artist').textContent = artistOf(it);
    const work = v('.gv-work');
    work.replaceChildren(el('em', '', it.title), `, ${year(it)}`);
    v('.gv-medium').textContent = mediumOf(it);

    v('.gv-notes').replaceChildren(...it.notes.map((n) => el('li', '', n)));
    v('.gv-sec-notes').hidden = it.notes.length === 0;

    v<HTMLAnchorElement>('.gv-open').href = origin + it.imageUrl;
    const reveal = v<HTMLButtonElement>('.gv-reveal');
    const revealLabel = opts.isElectron ? 'Reveal in Finder' : 'Reveal file';
    reveal.textContent = revealLabel;
    reveal.onclick = async () => {
      const res = await fetch(`${origin}/api/reveal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: it.path }) }).catch(() => null);
      if (!res || !res.ok) {
        reveal.textContent = 'Only in the desktop app';
        setTimeout(() => (reveal.textContent = revealLabel), 1800);
      }
    };
    v('.gv-card-scroll').scrollTop = 0;
    const multi = shown().length > 1;
    v('.gv-prev').hidden = !multi;
    v('.gv-next').hidden = !multi;
  }

  v('.gv-close').addEventListener('click', closeViewer);
  v('.gv-prev').addEventListener('click', () => step(-1));
  v('.gv-next').addEventListener('click', () => step(1));

  return {
    get visible() {
      return visible;
    },
    show() {
      if (visible) return;
      visible = true;
      host.hidden = false;
      requestAnimationFrame(() => host.classList.add('open'));
      void load();
      poll = window.setInterval(() => {
        if (!document.hidden) void load();
      }, 6000);
      requestAnimationFrame(layout);
    },
    hide() {
      if (!visible) return;
      visible = false;
      if (!viewerEl.hidden) closeViewer();
      host.classList.remove('open');
      clearInterval(poll);
      setTimeout(() => {
        if (!visible) host.hidden = true;
      }, 240);
    },
    refresh() {
      if (visible) void load();
      else signature = ''; // reload on next show
    },
    key(e) {
      if (!viewerEl.hidden) {
        if (e.key === 'Escape') closeViewer();
        else if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'ArrowRight') step(1);
        else return false;
        return true;
      }
      if (e.key === 'Escape') {
        opts.onLeave();
        return true;
      }
      return false;
    },
  };
}
