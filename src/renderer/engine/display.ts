/**
 * Display: KM film (+ suspended watercolour) over the ground → linear sRGB, lit as a relief
 * (surface tooth filled in by paint + paint thickness) with soft raking light, cavity shading and
 * gloss on thick wet oil. Draws straight into the canvas' default framebuffer, dirty tiles only.
 */
import { type GL, type Program, type Rect, program, samplers, bindTex, unbindTex, texture, framebuffer, VS_QUAD } from './gl';
import { type TileMask, type TileDrawer, VS_TILES } from './tiles';
import { HEADER, KM, NOISE } from './glsl';

const FS = `${HEADER}
${NOISE}
${KM}
uniform sampler2D uF0, uF1, uF2, uF3, uW0, uW1, uW2, uSurf;
uniform vec4 uG0, uG1;
uniform vec2 uSize;
uniform float uTooth, uFill, uRelief;
uniform vec3 uLight;
out vec4 o;

float heightAt(ivec2 p){
  p = clamp(p, ivec2(0), ivec2(uSize) - 1);
  float d = texelFetch(uF3, p, 0).x;
  float s = texelFetch(uSurf, p, 0).r;
  return uTooth * s * exp(-d / uFill) + d * uRelief;
}

void main(){
  ivec2 p = ivec2(int(gl_FragCoord.x), int(uSize.y) - 1 - int(gl_FragCoord.y));
  vec4 f0 = texelFetch(uF0, p, 0), f1 = texelFetch(uF1, p, 0), f2 = texelFetch(uF2, p, 0), f3 = texelFetch(uF3, p, 0);
  vec4 w0 = texelFetch(uW0, p, 0), w1 = texelFetch(uW1, p, 0), w2 = texelFetch(uW2, p, 0);
  vec4 Klo = max(vec4(f0.xyz, f1.x) + w0, 0.0);
  vec4 Khi = max(vec4(f1.yz, f2.xy) + w1, 0.0);
  float Sd = max(f2.z + w2.x, 0.0);
  vec4 Rlo = uG0, Rhi = uG1;
  if (Sd + dot(Klo + Khi, vec4(1.0)) > 1e-4) { Rlo = kmOver(Klo, Sd, uG0); Rhi = kmOver(Khi, Sd, uG1); }
  vec3 lin = max(bandsToLinear(Rlo, Rhi), 0.0);

  // relief
  // slopes from a slightly wide stencil (±1 and ±2 px) so streaks read soft, not etched
  float hc = heightAt(p);
  float hl = heightAt(p + ivec2(-1, 0)), hr = heightAt(p + ivec2(1, 0));
  float hu = heightAt(p + ivec2(0, -1)), hd = heightAt(p + ivec2(0, 1));
  float hl2 = heightAt(p + ivec2(-2, 0)), hr2 = heightAt(p + ivec2(2, 0));
  float hu2 = heightAt(p + ivec2(0, -2)), hd2 = heightAt(p + ivec2(0, 2));
  vec2 g = vec2((hr - hl) * 0.5 + (hr2 - hl2) * 0.25, (hd - hu) * 0.5 + (hd2 - hu2) * 0.25) * 0.5;
  vec3 n = normalize(vec3(-g, 1.0));
  // Linear in the slope, so on average the lighting neither brightens nor darkens the colours.
  float shade = clamp(1.0 + 0.9 * dot(-g, uLight.xy) / uLight.z, 0.55, 1.45);
  float cav = clamp(((hl + hr + hu + hd) * 0.25 - hc) * 0.6, 0.0, 0.08);
  shade *= 1.0 - cav;

  float d = f3.x;
  float water = w2.y;
  lin *= 1.0 - 0.08 * smoothstep(0.0, 0.25, water);  // wet paper reads darker
  float gloss = d > 1e-3 ? clamp(f3.z / d, 0.0, 1.0) : 0.0;
  float wet = d > 1e-3 ? clamp(f3.y / d, 0.0, 1.0) : 0.0;
  float body = smoothstep(0.05, 0.9, d);
  vec3 H = normalize(uLight + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(n, H), 0.0);
  float spec = pow(nh, mix(18.0, 70.0, wet)) * gloss * body * mix(0.25, 1.0, wet) * 0.22;
  spec += pow(nh, 30.0) * 0.05 * smoothstep(0.05, 0.5, water);
  vec3 c = lin * shade + spec;
  vec3 srgb = linToSrgb(c) + (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(srgb, 1.0);
}`;

const FS_DOWN = `${HEADER}
uniform sampler2D uSrc;
uniform vec2 uOut;
uniform float uLod;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = 0.25 / uOut;
  vec4 c = textureLod(uSrc, uv + vec2(-px.x, -px.y), uLod) + textureLod(uSrc, uv + vec2(px.x, -px.y), uLod)
         + textureLod(uSrc, uv + vec2(-px.x, px.y), uLod) + textureLod(uSrc, uv + vec2(px.x, px.y), uLod);
  o = c * 0.25;
}`;

export interface DisplayInputs {
  film: WebGLTexture[];
  wet: WebGLTexture[];
  surf: WebGLTexture;
  ground: Float32Array; // 8 bands
  tooth: number;
  fill: number;
}

export class Display {
  private prog: Program;
  private down: Program;
  /** Light direction toward the light, canvas coords (x right, y down, z toward viewer). */
  light = (() => {
    const v = [-0.5, -0.62, 0.6];
    const l = Math.hypot(v[0], v[1], v[2]);
    return v.map((x) => x / l);
  })();
  relief = 1.3;

  constructor(private gl: GL, private quad: WebGLVertexArrayObject, private drawer: TileDrawer) {
    this.prog = program(gl, VS_TILES, FS, 'display');
    samplers(gl, this.prog, ['uF0', 'uF1', 'uF2', 'uF3', 'uW0', 'uW1', 'uW2', 'uSurf']);
    this.down = program(gl, VS_QUAD, FS_DOWN, 'downsample');
    samplers(gl, this.down, ['uSrc']);
  }

  /** Render the dirty tiles into the default framebuffer (one instanced draw). */
  render(tiles: TileMask, inp: DisplayInputs, W: number, H: number) {
    const gl = this.gl, u = this.prog.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.prog.prog);
    gl.uniform1f(u.uFlip, 1);
    for (let i = 0; i < 4; i++) bindTex(gl, i, inp.film[i]);
    for (let i = 0; i < 3; i++) bindTex(gl, 4 + i, inp.wet[i]);
    bindTex(gl, 7, inp.surf);
    const g = inp.ground;
    gl.uniform4f(u.uG0, g[0], g[1], g[2], g[3]);
    gl.uniform4f(u.uG1, g[4], g[5], g[6], g[7]);
    gl.uniform2f(u.uSize, W, H);
    gl.uniform1f(u.uTooth, inp.tooth);
    gl.uniform1f(u.uFill, inp.fill);
    gl.uniform1f(u.uRelief, this.relief);
    gl.uniform3f(u.uLight, this.light[0], this.light[1], this.light[2]);
    this.drawer.draw(tiles);
    unbindTex(gl, 8);
  }

  /**
   * Read back a region of the displayed image, downscaled to (ow, oh) with mip + 4-tap filtering.
   * Returns top-down RGBA rows.
   */
  readRegion(r: Rect, ow: number, oh: number, H: number): Uint8Array {
    const gl = this.gl;
    const out = new Uint8Array(ow * oh * 4);
    if (ow === r.w && oh === r.h) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(r.x, H - (r.y + r.h), r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return flipRows(out, ow, oh);
    }
    const levels = 1 + Math.floor(Math.log2(Math.max(r.w, r.h)));
    const src = texture(gl, r.w, r.h, gl.RGBA8, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE, levels);
    const srcFb = framebuffer(gl, [src]);
    // copy with a vertical flip so the texture is top-down like the canvas
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, srcFb);
    const gy0 = H - (r.y + r.h);
    gl.blitFramebuffer(r.x, gy0, r.x + r.w, gy0 + r.h, 0, r.h, r.w, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    const dst = texture(gl, ow, oh, gl.RGBA8);
    const dstFb = framebuffer(gl, [dst]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFb);
    gl.viewport(0, 0, ow, oh);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.down.prog);
    bindTex(gl, 0, src);
    gl.uniform2f(this.down.u.uOut, ow, oh);
    gl.uniform1f(this.down.u.uLod, Math.max(0, Math.log2(r.w / ow) - 1));
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.readPixels(0, 0, ow, oh, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    unbindTex(gl, 1);
    gl.deleteFramebuffer(srcFb);
    gl.deleteFramebuffer(dstFb);
    gl.deleteTexture(src);
    gl.deleteTexture(dst);
    return out; // already top-down (texture row 0 = top)
  }
}

function flipRows(px: Uint8Array, w: number, h: number) {
  const row = w * 4, tmp = new Uint8Array(row);
  for (let y = 0; y < h >> 1; y++) {
    const a = y * row, b = (h - 1 - y) * row;
    tmp.set(px.subarray(a, a + row));
    px.copyWithin(a, b, b + row);
    px.set(tmp, b);
  }
  return px;
}
