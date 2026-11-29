/**
 * Watercolour wet layer, simulated only on wet 64-px tiles (one instanced draw per pass).
 * W0, W1 = suspended pigment latents (k0, k1), W2 = (S·d, water, water·evap, water·granulation).
 *
 * Water moves by gated diffusion; pigment rides the water flux (so it piles up where water
 * evaporates fastest = the rim → edge darkening), diffuses between wet cells (soft bleeding),
 * drifts into paper valleys (granulation) and settles into the film as the water evaporates.
 */
import {
  type GL, type Program, type Rect, type TexSet, program, samplers, texSet, deleteTexSet, clearSet, bindTex,
  unbindTex, scissor, rect, clipRect, copyRect,
} from './gl';
import { TileMask, TileDrawer, VS_TILES } from './tiles';
import { HEADER, NOISE } from './glsl';
import type { PaintPass, StrokeUniforms } from './paintpass';

const EPS = '0.004';
const W_MAX = 1.3;
const STEP = 1 / 50; // sim seconds per step

const SIM_COMMON = `
uniform sampler2D uW0, uW1, uW2, uSurf;
uniform float uDt, uDtDep, uWMin;
uniform vec4 uRect; // x0, y0, x1, y1 (exclusive): outside is dry paper
// uDtDep: sim time since pigment last settled (0 on steps that do not settle)
float depFrac(float w, float h, float gr){
  if (uDtDep <= 0.0) return 0.0;
  if (w < uWMin) return 1.0;
  float g = gr / max(w, 1e-4);
  return clamp(0.3 * uDtDep * (1.0 + 1.0 * g * (0.55 - h)), 0.0, 1.0);
}
`;

const FS_SIM = `${HEADER}
${SIM_COMMON}
uniform float uDiff, uPigDiff, uSpread, uEdge;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;

void cell(ivec2 p, out vec4 k0, out vec4 k1, out vec4 x, out vec2 hc){
  if (p.x < int(uRect.x) || p.y < int(uRect.y) || p.x >= int(uRect.z) || p.y >= int(uRect.w)) {
    k0 = vec4(0); k1 = vec4(0); x = vec4(0); hc = texelFetch(uSurf, p, 0).rg; return;
  }
  k0 = texelFetch(uW0, p, 0); k1 = texelFetch(uW1, p, 0); x = texelFetch(uW2, p, 0);
  hc = texelFetch(uSurf, p, 0).rg;
  float f = 1.0 - depFrac(x.y, hc.x, x.w);
  k0 *= f; k1 *= f; x.x *= f;
  if (x.y < uWMin) x = vec4(0);
}
float wflux(float wa, float wb, float ca, float cb){
  float lo = min(wa, wb), hi = max(wa, wb);
  float g = lo > ${EPS} ? 1.0 : smoothstep(uSpread, uSpread + 0.35, hi) * 0.5 * (wa > wb ? cb : ca);
  return uDiff * (wa - wb) * g * (0.6 + 0.4 * (ca + cb));
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 k0, k1, x; vec2 hc;
  cell(p, k0, k1, x, hc);
  vec4 dk0 = vec4(0), dk1 = vec4(0), dx = vec4(0);
  float dryN = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = p + (i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1));
    vec4 n0, n1, nx; vec2 nhc;
    cell(q, n0, n1, nx, nhc);
    if (nx.y < ${EPS}) dryN += 1.0;
    float f = wflux(x.y, nx.y, hc.y, nhc.y);
    // pigment (and the per-water evap/gran tags) ride the water flux, upwind
    if (f > 0.0) { float r = f / max(x.y, 1e-4); dk0 -= k0 * r; dk1 -= k1 * r; dx -= vec4(x.x, 0.0, x.zw) * r; }
    else { float r = -f / max(nx.y, 1e-4); dk0 += n0 * r; dk1 += n1 * r; dx += vec4(nx.x, 0.0, nx.zw) * r; }
    dx.y -= f;
    float both = step(${EPS}, x.y) * step(${EPS}, nx.y);
    float g = uPigDiff * both;
    dk0 += g * (n0 - k0); dk1 += g * (n1 - k1); dx.x += g * (nx.x - x.x);
    // granulating pigment slides from peaks into valleys
    float gw = both * 0.5 * (x.w / max(x.y, 1e-4) + nx.w / max(nx.y, 1e-4));
    float gr = 0.012 * gw * clamp((hc.x - nhc.x) * 4.0, -1.0, 1.0);
    // capillary flow toward the drying rim: pigment slides down the water-depth gradient
    float wd = x.y - nx.y;
    gr += both * uEdge * clamp(wd / max(max(x.y, nx.y), 1e-3), -1.0, 1.0);
    if (gr > 0.0) { dk0 -= k0 * gr; dk1 -= k1 * gr; dx.x -= x.x * gr; }
    else { dk0 -= n0 * gr; dk1 -= n1 * gr; dx.x -= nx.x * gr; }
  }
  k0 += dk0; k1 += dk1; x += dx;
  float w = x.y;
  if (w > ${EPS}) {
    float evap = x.z / w;
    // rims (dry neighbours) and thirsty paper evaporate faster
    float loss = evap * uDt * (0.85 + 0.3 * (1.0 - hc.y) + 0.9 * dryN * 0.25);
    float nw = clamp(w - loss, 0.0, ${W_MAX});
    float s = nw / w;
    x.y = nw; x.z *= s; x.w *= s;
  }
  k1.w = max(k1.w, 0.0);
  o0 = k0; o1 = k1; o2 = max(x, 0.0);
}`;

/** Adds what settles this step (or everything, when flushing) to the film. */
const FS_SETTLE = `${HEADER}
${SIM_COMMON}
uniform float uFlush;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;
layout(location=3) out vec4 o3;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 k0 = texelFetch(uW0, p, 0), k1 = texelFetch(uW1, p, 0), x = texelFetch(uW2, p, 0);
  float h = texelFetch(uSurf, p, 0).r;
  float f = uFlush > 0.5 ? 1.0 : depFrac(x.y, h, x.w);
  k0 *= f; k1 *= f; float s = x.x * f;
  o0 = vec4(k0.xyz, 0.0);
  o1 = vec4(k0.w, k1.xy, 0.0);
  o2 = vec4(k1.zw, s, 0.0);
  o3 = vec4(0.0);
}`;

const FS_WDAB = `${HEADER}
${NOISE}
in vec2 vLocal;
in vec2 vPix;
flat in vec4 vB;
flat in vec4 vC;
uniform vec4 uOwn0, uOwn1;
uniform float uOwnS, uWater, uConc, uEvap, uGran, uHard, uSeed, uBristle;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;
void main(){
  float r = length(vLocal);
  // ragged soft edge, a little different on every dab
  float edge = 1.0 + 0.035 * gnoise(vPix * 0.05 + uSeed * 31.0) + 0.015 * gnoise(vPix * 0.3);
  float e = max(mix(0.5, 0.06, uHard), 1.2 / max(vB.x, 0.5));
  float m = 1.0 - smoothstep(edge - e, edge, r);
  if (m < 0.004) discard;
  float streak = 1.0 - uBristle * 0.5 * (0.5 + 0.5 * gnoise(vec2(vLocal.y * vB.x * 0.25, vB.z * 0.01 + uSeed)));
  float a = vC.y * m;
  float load = clamp(vC.z / 0.7, 0.0, 1.5);
  float pig = a * uConc * load * streak;
  float wat = a * uWater * mix(0.35, 1.0, clamp(load, 0.0, 1.0));
  o0 = uOwn0 * pig;
  o1 = uOwn1 * pig;
  o2 = vec4(uOwnS * pig, wat, wat * uEvap, wat * uGran);
}`;

const SETTLE_BUFS = [0x8ce0, 0x8ce1, 0x8ce2, 0]; // COLOR_ATTACHMENT0..2, NONE
const FILM_BUFS = [0x8ce0, 0x8ce1, 0x8ce2, 0x8ce3];

export class Watercolor {
  /** Current state is sets[cur]. */
  sets: TexSet[] = [];
  cur = 0;
  /** Tiles that may hold water, and the sim time until which each may stay wet. */
  tiles!: TileMask;
  private until = new Float32Array(0);
  private dying!: TileMask;
  private simProg: Program;
  private settleProg: Program;
  dabProg: Program;
  private acc = 0;
  private depAcc = 0;
  private stepNo = 0;
  private W = 0;
  private H = 0;
  private tmp = rect();
  private now = 0;
  /** Bound once: no closure allocation per frame. */
  private keepWet = (i: number) => {
    if (this.until[i] > this.now) return true;
    this.dying.push(i);
    return false;
  };

  constructor(private gl: GL, private drawer: TileDrawer, vsDab: string) {
    this.simProg = program(gl, VS_TILES, FS_SIM, 'wet.sim');
    samplers(gl, this.simProg, ['uW0', 'uW1', 'uW2', 'uSurf']);
    this.settleProg = program(gl, VS_TILES, FS_SETTLE, 'wet.settle');
    samplers(gl, this.settleProg, ['uW0', 'uW1', 'uW2', 'uSurf']);
    this.dabProg = program(gl, vsDab, FS_WDAB, 'wet.dab');
  }

  get current() {
    return this.sets[this.cur];
  }
  get isWet() {
    return this.tiles.n > 0;
  }

  resize(W: number, H: number, cols: number, rows: number) {
    this.sets.forEach((s) => deleteTexSet(this.gl, s));
    this.sets = [texSet(this.gl, 3, W, H, this.gl.RGBA16F), texSet(this.gl, 3, W, H, this.gl.RGBA16F)];
    this.sets.forEach((s) => clearSet(this.gl, s));
    this.W = W;
    this.H = H;
    this.tiles = new TileMask(cols, rows);
    this.dying = new TileMask(cols, rows);
    this.until = new Float32Array(cols * rows);
    this.cur = 0;
  }

  /** Make the tiles under r wet until simTime + the brush's drying time. */
  wetRect(r: Rect, evap: number, simTime: number) {
    copyRect(this.tmp, r);
    clipRect(this.tmp, this.W, this.H, 28);
    const t = simTime + W_MAX / (0.85 * evap) + 0.3;
    this.dying.clear();
    this.tiles.addRect(this.tmp, this.dying); // dying used as scratch for "fresh"
    const c = this.tiles.cols;
    const x0 = Math.floor(this.tmp.x / 64), y0 = Math.floor(this.tmp.y / 64);
    const x1 = Math.floor((this.tmp.x + this.tmp.w - 1) / 64), y1 = Math.floor((this.tmp.y + this.tmp.h - 1) / 64);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.until[y * c + x] = Math.max(this.until[y * c + x], t);
    this.dying.clear();
  }

  /** Deposit watercolour dabs (instance data already uploaded into the caller's VAO). */
  drawDabs(vao: WebGLVertexArrayObject, n: number, su: StrokeUniforms, dirty: Rect, simTime: number) {
    const gl = this.gl, b = su.brush, u = this.dabProg.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.current.fbo);
    gl.viewport(0, 0, this.W, this.H);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    scissor(gl, dirty);
    gl.useProgram(this.dabProg.prog);
    gl.uniform2f(u.uSize, this.W, this.H);
    gl.uniform1f(u.uAspect, 1);
    const K = su.own.K;
    gl.uniform4f(u.uOwn0, K[0], K[1], K[2], K[3]);
    gl.uniform4f(u.uOwn1, K[4], K[5], K[6], K[7]);
    gl.uniform1f(u.uOwnS, su.own.S);
    gl.uniform1f(u.uWater, b.water);
    gl.uniform1f(u.uConc, b.conc * su.cover);
    gl.uniform1f(u.uEvap, b.evap);
    gl.uniform1f(u.uGran, b.gran);
    gl.uniform1f(u.uHard, b.hardness);
    gl.uniform1f(u.uSeed, su.seed);
    gl.uniform1f(u.uBristle, b.bristle);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    this.wetRect(dirty, b.evap, simTime);
  }

  /** After an undo restored tile i: it held water (keep simulating) or it was dry (clear water). */
  restoredTile(i: number, hadWet: boolean, simTime: number) {
    if (hadWet) {
      this.tiles.push(i);
      this.until[i] = Math.max(this.until[i], simTime + W_MAX / (0.85 * 0.22) + 0.3);
    } else if (this.tiles.bits[i]) {
      this.clearTile(i);
      this.tiles.filter((j) => j !== i);
    }
  }

  /** Advance the sim by dt sim-seconds. Returns true while something is still wet. */
  step(dt: number, simTime: number, pp: PaintPass, surf: WebGLTexture): boolean {
    if (!this.isWet) return false;
    // retire tiles that are certainly dry by now
    this.dying.clear();
    this.now = simTime;
    this.tiles.filter(this.keepWet);
    if (this.dying.n) this.retire(pp, surf, this.dying);
    if (!this.isWet) return false;
    this.acc += dt;
    // at most 2 steps a frame; at high playback speed each step covers more sim time
    let steps = 0;
    while (this.acc >= STEP && steps < 2) {
      const h = steps === 1 ? this.acc : Math.min(this.acc, Math.max(STEP, this.acc / 2));
      this.acc -= h;
      this.oneStep(pp, surf, Math.min(h, 0.05));
      steps++;
    }
    if (this.acc > STEP * 2) this.acc = 0;
    return true;
  }

  /** Settle everything into the film and clear the wet layer (dry()). */
  flush(pp: PaintPass, surf: WebGLTexture) {
    if (!this.isWet) return;
    this.dying.clear();
    this.dying.addAll(this.tiles);
    this.tiles.clear();
    this.retire(pp, surf, this.dying);
    this.acc = 0;
  }

  private retire(pp: PaintPass, surf: WebGLTexture, m: TileMask) {
    this.settle(pp, surf, 0, true, m);
    for (let k = 0; k < m.n; k++) this.clearTile(m.list[k]);
  }

  private clearTile(i: number) {
    const gl = this.gl;
    this.tiles.rectOf(i, this.W, this.H, this.tmp);
    for (const s of this.sets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo);
      scissor(gl, this.tmp);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private bindState(p: Program, surf: WebGLTexture, dt: number, dtDep: number) {
    const gl = this.gl, u = p.u, s = this.current;
    gl.useProgram(p.prog);
    for (let i = 0; i < 3; i++) bindTex(gl, i, s.tex[i]);
    bindTex(gl, 3, surf);
    gl.uniform1f(u.uDt, dt);
    gl.uniform1f(u.uDtDep, dtDep);
    gl.uniform1f(u.uWMin, 0.02);
    gl.uniform4f(u.uRect, 0, 0, this.W, this.H);
    gl.uniform2f(u.uSize, this.W, this.H);
    gl.uniform1f(u.uFlip, 0);
  }

  private settle(pp: PaintPass, surf: WebGLTexture, dtDep: number, flush: boolean, m: TileMask) {
    const gl = this.gl;
    pp.bindFilmBlend();
    // watercolour adds no thickness: leave F3 out of the blend
    gl.drawBuffers(SETTLE_BUFS);
    this.bindState(this.settleProg, surf, 0, dtDep);
    gl.uniform1f(this.settleProg.u.uFlush, flush ? 1 : 0);
    this.drawer.draw(m);
    gl.drawBuffers(FILM_BUFS);
    gl.disable(gl.BLEND);
    unbindTex(gl, 4);
  }

  private oneStep(pp: PaintPass, surf: WebGLTexture, dt: number) {
    const gl = this.gl;
    // settling is slow, so do it every third step (both passes must agree on uDtDep)
    this.depAcc += dt;
    const dtDep = ++this.stepNo % 3 === 0 ? this.depAcc : 0;
    if (dtDep > 0) {
      this.settle(pp, surf, dtDep, false, this.tiles);
      this.depAcc = 0;
    }
    const next = this.sets[1 - this.cur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.SCISSOR_TEST);
    this.bindState(this.simProg, surf, dt, dtDep);
    const u = this.simProg.u;
    gl.uniform1f(u.uDiff, 0.16);
    gl.uniform1f(u.uPigDiff, 0.035);
    gl.uniform1f(u.uSpread, 0.55);
    gl.uniform1f(u.uEdge, 0.24);
    this.drawer.draw(this.tiles);
    unbindTex(gl, 4);
    this.cur = 1 - this.cur;
  }
}
