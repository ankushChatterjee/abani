/** Thin WebGL2 helpers. Everything here runs at init / newCanvas time, never per frame. */

export type GL = WebGL2RenderingContext;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function createContext(canvas: HTMLCanvasElement): GL {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    // The display is updated only in dirty rects, so the drawing buffer must persist between
    // frames. This also makes canvas.toBlob()/captureStream() see the current picture.
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser; the paint engine needs WebGL2.');
  enableExtensions(gl);
  return gl;
}

/** Extensions must be enabled again after a context restore. */
export function enableExtensions(gl: GL) {
  const full = gl.getExtension('EXT_color_buffer_float');
  const half = gl.getExtension('EXT_color_buffer_half_float');
  if (!full && !half) {
    throw new Error(
      'This GPU/browser cannot render to floating-point textures (EXT_color_buffer_float / EXT_color_buffer_half_float missing). The paint engine needs them.',
    );
  }
  if (!full) throw new Error('This GPU/browser lacks EXT_color_buffer_float (32-bit float render targets), which the brush reservoir needs.');
}

export const VS_QUAD = `#version 300 es
layout(location=0) in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

function compile(gl: GL, type: number, src: string, label: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s);
    const numbered = src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
    console.error(numbered);
    throw new Error(`Shader compile failed (${label}): ${log}`);
  }
  return s;
}

export interface Program {
  prog: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

/** Compiles + links, then caches every active uniform location (arrays by base name). */
export function program(gl: GL, vs: string, fs: string, label: string): Program {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs, label + '.vs'));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs, label + '.fs'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Program link failed (${label}): ${gl.getProgramInfoLog(p)}`);
  }
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)!;
    const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, info.name);
  }
  return { prog: p, u };
}

/** Binds sampler uniforms to fixed texture units once (programs keep this state). */
export function samplers(gl: GL, p: Program, names: string[]) {
  gl.useProgram(p.prog);
  names.forEach((n, i) => {
    if (p.u[n] !== undefined) gl.uniform1i(p.u[n], i);
  });
}

export function texture(
  gl: GL,
  w: number,
  h: number,
  internal: number,
  filter: number = gl.NEAREST,
  wrap: number = gl.CLAMP_TO_EDGE,
  levels = 1,
): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, levels, internal, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}

export function framebuffer(gl: GL, attachments: WebGLTexture[]): WebGLFramebuffer {
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const bufs: number[] = [];
  attachments.forEach((t, i) => {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
    bufs.push(gl.COLOR_ATTACHMENT0 + i);
  });
  gl.drawBuffers(bufs);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
    throw new Error(`Framebuffer incomplete (0x${st.toString(16)}); float render targets unsupported?`);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return fb;
}

/** A set of same-sized textures with one MRT framebuffer plus one single-attachment FBO each (for blits). */
export interface TexSet {
  tex: WebGLTexture[];
  fbo: WebGLFramebuffer;
  single: WebGLFramebuffer[];
  w: number;
  h: number;
}

export function texSet(gl: GL, n: number, w: number, h: number, internal: number, filter: number = gl.NEAREST): TexSet {
  const tex: WebGLTexture[] = [];
  for (let i = 0; i < n; i++) tex.push(texture(gl, w, h, internal, filter));
  return { tex, fbo: framebuffer(gl, tex), single: tex.map((t) => framebuffer(gl, [t])), w, h };
}

export function deleteTexSet(gl: GL, s: TexSet | null) {
  if (!s) return;
  s.tex.forEach((t) => gl.deleteTexture(t));
  gl.deleteFramebuffer(s.fbo);
  s.single.forEach((f) => gl.deleteFramebuffer(f));
}

export function clearSet(gl: GL, s: TexSet, r = 0, g = 0, b = 0, a = 0) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo);
  gl.disable(gl.SCISSOR_TEST);
  gl.colorMask(true, true, true, true);
  for (let i = 0; i < s.tex.length; i++) gl.clearBufferfv(gl.COLOR, i, [r, g, b, a]);
}

/** Copy a rect between same-format sets, texture by texture. */
export function blitSet(gl: GL, src: TexSet, dst: TexSet, r: Rect, sx = r.x, sy = r.y, dx = r.x, dy = r.y) {
  gl.disable(gl.SCISSOR_TEST);
  for (let i = 0; i < src.tex.length; i++) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.single[i]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst.single[i]);
    gl.blitFramebuffer(sx, sy, sx + r.w, sy + r.h, dx, dy, dx + r.w, dy + r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
}

export function quadVAO(gl: GL): WebGLVertexArrayObject {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return vao;
}

export function bindTex(gl: GL, unit: number, t: WebGLTexture | null) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
}

/** Unbind units 0..n-1 so no canvas texture is bound to a sampler while it is a render target. */
export function unbindTex(gl: GL, n: number) {
  for (let i = n - 1; i >= 0; i--) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

// ───── rect helpers (canvas px, y down; texture row index == canvas y) ─────

export const rect = (x = 0, y = 0, w = 0, h = 0): Rect => ({ x, y, w, h });
export const isEmpty = (r: Rect) => r.w <= 0 || r.h <= 0;

export function unionInto(a: Rect, x0: number, y0: number, x1: number, y1: number) {
  if (isEmpty(a)) {
    a.x = x0; a.y = y0; a.w = x1 - x0; a.h = y1 - y0;
    return;
  }
  const nx0 = Math.min(a.x, x0), ny0 = Math.min(a.y, y0);
  const nx1 = Math.max(a.x + a.w, x1), ny1 = Math.max(a.y + a.h, y1);
  a.x = nx0; a.y = ny0; a.w = nx1 - nx0; a.h = ny1 - ny0;
}

export function unionRect(a: Rect, b: Rect) {
  if (!isEmpty(b)) unionInto(a, b.x, b.y, b.x + b.w, b.y + b.h);
}

/** Round outward to ints and clip to [0,W)×[0,H). */
export function clipRect(r: Rect, W: number, H: number, pad = 0) {
  const x0 = Math.max(0, Math.floor(r.x - pad)), y0 = Math.max(0, Math.floor(r.y - pad));
  const x1 = Math.min(W, Math.ceil(r.x + r.w + pad)), y1 = Math.min(H, Math.ceil(r.y + r.h + pad));
  r.x = x0; r.y = y0; r.w = Math.max(0, x1 - x0); r.h = Math.max(0, y1 - y0);
  return r;
}

export function copyRect(dst: Rect, src: Rect) {
  dst.x = src.x; dst.y = src.y; dst.w = src.w; dst.h = src.h;
  return dst;
}

export function scissor(gl: GL, r: Rect) {
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(r.x, r.y, r.w, r.h);
}
