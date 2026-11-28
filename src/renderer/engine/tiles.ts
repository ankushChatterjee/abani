/**
 * 64-px tile bookkeeping: dirty display tiles, wet tiles, Ω / undo first-touch masks,
 * and drawing a full-screen pass over a set of tiles with ONE instanced draw.
 */
import type { GL, Rect } from './gl';

export const TILE = 64;

export class TileMask {
  readonly bits: Uint8Array;
  readonly list: Int32Array;
  n = 0;
  constructor(readonly cols: number, readonly rows: number) {
    this.bits = new Uint8Array(cols * rows);
    this.list = new Int32Array(cols * rows);
  }

  /** Mark tiles overlapping r. Newly marked indices are appended to `fresh` (if given). */
  addRect(r: Rect, fresh?: TileMask) {
    if (r.w <= 0 || r.h <= 0) return;
    const x0 = Math.max(0, Math.floor(r.x / TILE)), y0 = Math.max(0, Math.floor(r.y / TILE));
    const x1 = Math.min(this.cols - 1, Math.floor((r.x + r.w - 1) / TILE));
    const y1 = Math.min(this.rows - 1, Math.floor((r.y + r.h - 1) / TILE));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * this.cols + tx;
        if (!this.bits[i]) {
          this.bits[i] = 1;
          this.list[this.n++] = i;
          fresh?.push(i);
        }
      }
    }
  }

  push(i: number) {
    if (this.bits[i]) return;
    this.bits[i] = 1;
    this.list[this.n++] = i;
  }

  addAll(o: TileMask) {
    for (let k = 0; k < o.n; k++) this.push(o.list[k]);
  }

  clear() {
    for (let k = 0; k < this.n; k++) this.bits[this.list[k]] = 0;
    this.n = 0;
  }

  /** Remove tiles for which keep(i) is false (order not preserved). */
  filter(keep: (i: number) => boolean) {
    let w = 0;
    for (let k = 0; k < this.n; k++) {
      const i = this.list[k];
      if (keep(i)) this.list[w++] = i;
      else this.bits[i] = 0;
    }
    this.n = w;
  }

  /** Tile rect in canvas px (clipped to W×H). */
  rectOf(i: number, W: number, H: number, out: Rect) {
    out.x = (i % this.cols) * TILE;
    out.y = Math.floor(i / this.cols) * TILE;
    out.w = Math.min(TILE, W - out.x);
    out.h = Math.min(TILE, H - out.y);
    return out;
  }
}

/** Vertex shader for tile instances. uFlip=1 renders into the (bottom-up) default framebuffer. */
export const VS_TILES = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec2 iTile;
uniform vec2 uSize;
uniform float uFlip;
void main(){
  vec2 p = iTile + (aCorner * 0.5 + 0.5) * ${TILE}.0;
  vec2 c = p / uSize * 2.0 - 1.0;
  if (uFlip > 0.5) c.y = -c.y;
  gl_Position = vec4(c, 0.0, 1.0);
}`;

export class TileDrawer {
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private data: Float32Array;
  private cap: number;

  constructor(private gl: GL, maxTiles = 4096) {
    this.cap = maxTiles;
    this.data = new Float32Array(maxTiles * 2);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  /** Draw the bound program once per tile in `m` (program must use VS_TILES; uniforms set by caller). */
  draw(m: TileMask) {
    const gl = this.gl, n = Math.min(m.n, this.cap), d = this.data;
    if (!n) return;
    for (let k = 0; k < n; k++) {
      const i = m.list[k];
      d[k * 2] = (i % m.cols) * TILE;
      d[k * 2 + 1] = Math.floor(i / m.cols) * TILE;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * 2);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
  }
}
