// Looking at one painting up close: the PNG drawn with WebGL under a small lamp that follows the
// cursor. Paint relief is read from the image itself (luminance as height), so the light rakes
// across brushstrokes and catches the ridges, the way a real canvas does when you move past it.
// Scroll zooms toward the cursor, drag pans, double-click resets. Renders only while something moves.
import { FULLSCREEN_VS, fullscreenTriangle, prefersReducedMotion, program } from './gl';

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexSize;
uniform vec2 uRes;     // device px
uniform vec4 uRect;    // painting rect in device px (x, y from bottom-left, w, h)
uniform vec3 uLight;   // device px; z = lamp height
uniform float uRelief;
uniform float uFade;

float lum(vec2 uv) { return dot(texture(uTex, uv).rgb, vec3(0.299, 0.587, 0.114)); }

void main() {
  vec2 px = vUv * uRes;
  vec2 uv = (px - uRect.xy) / uRect.zw;
  vec3 wall = vec3(0.016, 0.016, 0.016);

  // soft cast shadow of the canvas on the wall, offset away from the lamp
  vec2 sh = normalize(px - uLight.xy + 1e-3) * 14.0;
  vec2 q = (px - sh - uRect.xy) / uRect.zw;
  vec2 dq = max(vec2(0.0), max(-q, q - 1.0)) * uRect.zw;
  float shadow = exp(-dot(dq, dq) / 900.0);
  vec3 bg = wall * (1.0 - 0.55 * shadow);
  float dl = length(px - uLight.xy) / max(uRes.x, uRes.y);
  bg += vec3(0.022, 0.02, 0.018) * exp(-dl * dl * 9.0);

  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
    o = vec4(bg, 1.0);
    return;
  }
  uv.y = 1.0 - uv.y;

  vec3 col = texture(uTex, uv).rgb;

  // height from luminance, sampled one screen pixel apart so relief stays crisp at every zoom
  vec2 e = vec2(1.0) / uRect.zw * 1.25;
  e = max(e, 1.0 / uTexSize);
  float hx = lum(uv + vec2(e.x, 0.0)) - lum(uv - vec2(e.x, 0.0));
  float hy = lum(uv - vec2(0.0, e.y)) - lum(uv + vec2(0.0, e.y));
  vec3 n = normalize(vec3(-hx * uRelief, -hy * uRelief, 1.0));

  vec3 L = normalize(vec3(uLight.xy - px, uLight.z));
  float shade = 1.0 + 0.85 * (dot(n, L) - L.z);              // flat paint keeps its true colour
  vec3 h = normalize(L + vec3(0.0, 0.0, 1.0));
  float ridge = clamp(length(vec2(hx, hy)) * 6.0, 0.0, 1.0);
  float spec = pow(max(dot(n, h), 0.0), 70.0) * 0.22 * ridge;  // varnish glints on brush ridges

  float pool = exp(-pow(length(px - uLight.xy) / (0.55 * max(uRect.z, uRect.w)), 2.0));
  vec3 lamp = vec3(1.0, 0.95, 0.86);
  vec3 lit = col * shade * mix(0.9, 1.08, pool) * mix(vec3(1.0), lamp, 0.35 * pool) + spec * lamp * (0.4 + 0.6 * pool);

  // the canvas edge catches a sliver of light
  vec2 edge = min(uv, 1.0 - uv) * uRect.zw;
  lit += vec3(0.08) * (1.0 - smoothstep(0.0, 1.5, min(edge.x, edge.y)));

  o = vec4(mix(bg, lit, uFade), 1.0);
}`;

interface View { scale: number; cx: number; cy: number } // scale 1 = fit; cx,cy = image point at centre (0..1)

export class PaintingViewer {
  private gl: WebGL2RenderingContext;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private tex: WebGLTexture;
  private img = { w: 1, h: 1 };
  private view: View = { scale: 1, cx: 0.5, cy: 0.5 };
  private target: View = { scale: 1, cx: 0.5, cy: 0.5 };
  private light = { x: 0, y: 0, tx: 0, ty: 0 };
  private fade = 0;
  private raf = 0;
  private lastMove = 0;
  private open = false;
  private loadToken = 0;
  private readonly reduced = prefersReducedMotion();

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, private onHint: (show: boolean) => void) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 is unavailable');
    this.gl = gl;
    const prog = program(gl, FULLSCREEN_VS, FS);
    gl.useProgram(prog);
    for (const n of ['uTex', 'uTexSize', 'uRes', 'uRect', 'uLight', 'uRelief', 'uFade']) this.u[n] = gl.getUniformLocation(prog, n);
    gl.bindVertexArray(fullscreenTriangle(gl));
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.u.uTex, 0);

    new ResizeObserver(() => this.resize()).observe(host);
    this.bindInput();
  }

  /** Show a painting: the thumbnail appears at once, the full PNG replaces it when loaded. */
  async show(thumbUrl: string, imageUrl: string): Promise<void> {
    const token = ++this.loadToken;
    this.open = true;
    this.fade = 0;
    this.view = { scale: 1, cx: 0.5, cy: 0.5 };
    this.target = { ...this.view };
    const r = this.host.getBoundingClientRect();
    this.light.x = this.light.tx = r.width * 0.3 * devicePixelRatio;
    this.light.y = this.light.ty = r.height * 0.78 * devicePixelRatio;
    this.lastMove = 0;
    this.onHint(true);
    const load = async (url: string) => {
      const blob = await (await fetch(url)).blob();
      return createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none' });
    };
    try {
      const thumb = await load(thumbUrl);
      if (token !== this.loadToken) return thumb.close();
      this.upload(thumb);
      const full = await load(imageUrl);
      if (token !== this.loadToken) return full.close();
      this.upload(full);
    } catch (e) {
      console.warn('[viewer]', e);
    }
  }

  hide(): void {
    this.open = false;
    this.loadToken++;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private upload(bmp: ImageBitmap): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    // keep the on-screen size steady when the full image replaces the thumbnail (same aspect)
    this.img = { w: bmp.width, h: bmp.height };
    bmp.close();
    this.kick();
  }

  private resize(): void {
    const r = this.host.getBoundingClientRect();
    this.canvas.width = Math.max(2, Math.round(r.width * devicePixelRatio));
    this.canvas.height = Math.max(2, Math.round(r.height * devicePixelRatio));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.kick();
  }

  /** Painting rect in device px (origin top-left) for a given view. */
  private rect(v: View) {
    const W = this.canvas.width, H = this.canvas.height, pad = 0.1;
    const fit = Math.min((W * (1 - pad * 2)) / this.img.w, (H * (1 - pad * 2)) / this.img.h);
    const w = this.img.w * fit * v.scale, h = this.img.h * fit * v.scale;
    return { x: W / 2 - v.cx * w, y: H / 2 - v.cy * h, w, h };
  }

  private clampView(v: View): View {
    const scale = Math.min(8, Math.max(1, v.scale));
    const r = this.rect({ ...v, scale });
    // keep at least the centre of the screen on the painting
    const mx = Math.min(0.5, (this.canvas.width / 2) / r.w), my = Math.min(0.5, (this.canvas.height / 2) / r.h);
    return { scale, cx: Math.min(1 - mx + 0.02, Math.max(mx - 0.02, v.cx)), cy: Math.min(1 - my + 0.02, Math.max(my - 0.02, v.cy)) };
  }

  private bindInput(): void {
    const dpr = () => devicePixelRatio;
    const local = (e: { clientX: number; clientY: number }) => {
      const r = this.host.getBoundingClientRect();
      return [(e.clientX - r.left) * dpr(), (e.clientY - r.top) * dpr()];
    };
    let drag: { x: number; y: number; v: View } | null = null;
    this.host.addEventListener('pointermove', (e) => {
      const [x, y] = local(e);
      this.light.tx = x;
      this.light.ty = y;
      this.lastMove = performance.now();
      if (drag) {
        const r = this.rect(drag.v);
        this.target = this.clampView({ ...drag.v, cx: drag.v.cx - (x - drag.x) / r.w, cy: drag.v.cy - (y - drag.y) / r.h });
        this.view = { ...this.target };
      }
      this.onHint(false);
      this.kick();
    });
    this.host.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const [x, y] = local(e);
      drag = { x, y, v: { ...this.view } };
      this.host.setPointerCapture(e.pointerId);
      this.host.classList.add('dragging');
    });
    const end = () => {
      drag = null;
      this.host.classList.remove('dragging');
    };
    this.host.addEventListener('pointerup', end);
    this.host.addEventListener('pointercancel', end);
    this.host.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = local(e);
      const v = this.target, r = this.rect(v);
      const ix = (x - r.x) / r.w, iy = (y - r.y) / r.h; // image point under the cursor stays put
      const scale = Math.min(8, Math.max(1, v.scale * Math.exp(-e.deltaY * 0.0022)));
      const r2 = this.rect({ scale, cx: 0, cy: 0 });
      this.target = this.clampView({ scale, cx: ix - (x - this.canvas.width / 2) / r2.w, cy: iy - (y - this.canvas.height / 2) / r2.h });
      this.onHint(false);
      this.kick();
    }, { passive: false });
    this.host.addEventListener('dblclick', () => {
      this.target = { scale: 1, cx: 0.5, cy: 0.5 };
      this.kick();
    });
  }

  private kick(): void {
    if (!this.open || this.raf) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number): void {
    this.raf = 0;
    if (!this.open) return;
    const k = this.reduced ? 1 : 0.18;
    let moving = false;
    const ease = (a: number, b: number, kk = k) => {
      const d = b - a;
      if (Math.abs(d) > 1e-4) moving = true;
      return Math.abs(d) < 1e-4 ? b : a + d * kk;
    };
    // idle: the lamp drifts slowly so the paint keeps changing under it
    if (!this.reduced && now - this.lastMove > 2600) {
      const t = now / 1000, r = this.rect(this.view);
      this.light.tx = r.x + r.w * (0.5 + 0.42 * Math.cos(t * 0.35));
      this.light.ty = r.y + r.h * (0.5 + 0.32 * Math.sin(t * 0.5));
      moving = true;
    }
    this.view.scale = ease(this.view.scale, this.target.scale);
    this.view.cx = ease(this.view.cx, this.target.cx);
    this.view.cy = ease(this.view.cy, this.target.cy);
    this.light.x = ease(this.light.x, this.light.tx, this.reduced ? 1 : 0.12);
    this.light.y = ease(this.light.y, this.light.ty, this.reduced ? 1 : 0.12);
    this.fade = ease(this.fade, 1, this.reduced ? 1 : 0.08);

    const gl = this.gl, H = this.canvas.height, r = this.rect(this.view);
    gl.uniform2f(this.u.uTexSize, this.img.w, this.img.h);
    gl.uniform2f(this.u.uRes, this.canvas.width, H);
    gl.uniform4f(this.u.uRect, r.x, H - r.y - r.h, r.w, r.h);
    gl.uniform3f(this.u.uLight, this.light.x, H - this.light.y, 0.35 * Math.max(r.w, r.h) + 120 * devicePixelRatio);
    gl.uniform1f(this.u.uRelief, 2.2 + Math.log2(this.view.scale) * 0.6);
    gl.uniform1f(this.u.uFade, this.fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (moving) this.kick();
  }
}
