/**
 * Undo by tile snapshots: the first time a paint request touches a 64-px tile, the film tile (and the
 * wet-layer tile, if it is wet) is copied into a pooled atlas page. Cost is spread over frames and
 * only touched tiles are stored. Memory is capped; the oldest steps are dropped first.
 */
import { type GL, type TexSet, texSet, deleteTexSet, rect } from './gl';
import { TILE } from './tiles';

const PAGE = 512;
const PER_ROW = PAGE / TILE;
const SLOTS = PER_ROW * PER_ROW;
const FILM_TILE_BYTES = TILE * TILE * 8 * 4;

interface Entry {
  tiles: number[];
  film: number[];
  wet: number[]; // -1 when the tile was dry
  touched: Uint8Array;
}

class Pool {
  pages: TexSet[] = [];
  free: number[] = [];
  constructor(private gl: GL, private n: number) {}
  alloc(): number {
    if (!this.free.length) {
      const p = this.pages.length;
      this.pages.push(texSet(this.gl, this.n, PAGE, PAGE, this.gl.RGBA16F));
      for (let s = SLOTS - 1; s >= 0; s--) this.free.push(p * SLOTS + s);
    }
    return this.free.pop()!;
  }
  release(slot: number) {
    if (slot >= 0) this.free.push(slot);
  }
  get used() {
    return this.pages.length * SLOTS - this.free.length;
  }
  dispose() {
    this.pages.forEach((p) => deleteTexSet(this.gl, p));
    this.pages = [];
    this.free = [];
  }
  /** Copy a tile between a canvas-sized set and this pool's slot. */
  copy(set: TexSet, x: number, y: number, w: number, h: number, slot: number, toPool: boolean) {
    const gl = this.gl, page = this.pages[Math.floor(slot / SLOTS)], s = slot % SLOTS;
    const px = (s % PER_ROW) * TILE, py = Math.floor(s / PER_ROW) * TILE;
    for (let i = 0; i < set.tex.length; i++) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, toPool ? set.single[i] : page.single[i]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, toPool ? page.single[i] : set.single[i]);
      if (toPool) gl.blitFramebuffer(x, y, x + w, y + h, px, py, px + w, py + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      else gl.blitFramebuffer(px, py, px + w, py + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
  }
}

export class UndoStack {
  private stack: Entry[] = [];
  private film: Pool;
  private wet: Pool;
  private cols = 1;
  private W = 0;
  private H = 0;
  private r = rect();

  constructor(private gl: GL, private maxBytes = 448 * 1024 * 1024, private maxSteps = 24) {
    this.film = new Pool(gl, 4);
    this.wet = new Pool(gl, 3);
  }

  get depth() {
    return this.stack.length;
  }

  reset(W: number, H: number) {
    this.stack = [];
    this.film.dispose();
    this.wet.dispose();
    this.W = W;
    this.H = H;
    this.cols = Math.ceil(W / TILE);
    // allocate the first pages now rather than mid-stroke
    this.film.release(this.film.alloc());
    this.wet.release(this.wet.alloc());
  }

  /** Start a new undo step (one paint request). */
  begin() {
    this.stack.push({ tiles: [], film: [], wet: [], touched: new Uint8Array(this.cols * Math.ceil(this.H / TILE)) });
    while (this.stack.length > this.maxSteps) this.drop();
  }

  /** Save tile i of the current step if it was not saved yet. wetSet is null when the tile is dry. */
  save(i: number, film: TexSet, wetSet: TexSet | null) {
    const e = this.stack[this.stack.length - 1];
    if (!e || e.touched[i]) return;
    e.touched[i] = 1;
    while (this.stack.length > 1 && this.film.used * FILM_TILE_BYTES * 1.75 > this.maxBytes) this.drop();
    const x = (i % this.cols) * TILE, y = Math.floor(i / this.cols) * TILE;
    const w = Math.min(TILE, this.W - x), h = Math.min(TILE, this.H - y);
    const fs = this.film.alloc();
    this.film.copy(film, x, y, w, h, fs, true);
    let ws = -1;
    if (wetSet) {
      ws = this.wet.alloc();
      this.wet.copy(wetSet, x, y, w, h, ws, true);
    }
    e.tiles.push(i);
    e.film.push(fs);
    e.wet.push(ws);
    this.unbind();
  }

  /** Restore the latest step. onTile(i, hadWet) is called for each restored tile. */
  pop(film: TexSet, wetSet: TexSet, onTile: (i: number, hadWet: boolean) => void): boolean {
    const e = this.stack.pop();
    if (!e) return false;
    for (let k = 0; k < e.tiles.length; k++) {
      const i = e.tiles[k];
      const x = (i % this.cols) * TILE, y = Math.floor(i / this.cols) * TILE;
      const w = Math.min(TILE, this.W - x), h = Math.min(TILE, this.H - y);
      this.film.copy(film, x, y, w, h, e.film[k], false);
      if (e.wet[k] >= 0) this.wet.copy(wetSet, x, y, w, h, e.wet[k], false);
      onTile(i, e.wet[k] >= 0);
    }
    this.unbind();
    this.release(e);
    return true;
  }

  private drop() {
    const e = this.stack.shift();
    if (e) this.release(e);
  }

  private release(e: Entry) {
    e.film.forEach((s) => this.film.release(s));
    e.wet.forEach((s) => this.wet.release(s));
  }

  private unbind() {
    this.gl.bindFramebuffer(this.gl.READ_FRAMEBUFFER, null);
    this.gl.bindFramebuffer(this.gl.DRAW_FRAMEBUFFER, null);
  }
}
