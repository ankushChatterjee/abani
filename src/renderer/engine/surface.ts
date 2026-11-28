/** Procedural painting surfaces, baked once per canvas into an RG16F texture: r = height 0..1, g = absorbency. */
import type { SurfaceId } from '../../shared/protocol';
import { type GL, type Program, program, texture, framebuffer, VS_QUAD } from './gl';
import { HEADER, NOISE } from './glsl';

export const SURFACES: SurfaceId[] = ['linen', 'cotton', 'cold_press', 'hot_press', 'smooth'];

export interface SurfaceLook {
  index: number;
  /** Relief of the tooth for lighting, in height units comparable to paint thickness. */
  tooth: number;
  /** Paint thickness at which the tooth is mostly filled in. */
  fill: number;
}

export const SURFACE_LOOK: Record<SurfaceId, SurfaceLook> = {
  linen: { index: 0, tooth: 0.3, fill: 0.45 },
  cotton: { index: 1, tooth: 0.28, fill: 0.4 },
  cold_press: { index: 2, tooth: 0.5, fill: 0.6 },
  hot_press: { index: 3, tooth: 0.14, fill: 0.4 },
  smooth: { index: 4, tooth: 0.06, fill: 0.3 },
};

const FS = `${HEADER}
${NOISE}
uniform int uKind;
uniform float uSeed;
out vec4 o;

float threadProfile(float f, float width){
  float x = (f - 0.5) * 2.0 / width;
  return sqrt(max(0.0, 1.0 - x*x));
}

// Plain weave. period in px; wobble = thread wander; slub = thickness variation along threads.
float weave(vec2 p, float period, float wobble, float slub){
  vec2 q = p / period;
  q.x += wobble * (0.55*gnoise(vec2(p.y*0.013, uSeed)) + 0.2*gnoise(vec2(p.y*0.07, uSeed+3.0)));
  q.y += wobble * (0.55*gnoise(vec2(p.x*0.013, uSeed+7.0)) + 0.2*gnoise(vec2(p.x*0.07, uSeed+9.0)));
  vec2 cell = floor(q), f = fract(q);
  float warpW = clamp(0.86 + slub*(vnoise1(cell.x*7.31 + q.y*0.11 + uSeed) - 0.5)*1.4, 0.45, 1.0);
  float weftW = clamp(0.86 + slub*(vnoise1(cell.y*5.17 + q.x*0.11 + uSeed*1.7 + 40.0) - 0.5)*1.4, 0.45, 1.0);
  float warp = threadProfile(f.x, warpW);
  float weft = threadProfile(f.y, weftW);
  float archY = 0.55 + 0.45*sin(3.14159*f.y);
  float archX = 0.55 + 0.45*sin(3.14159*f.x);
  bool warpTop = mod(cell.x + cell.y, 2.0) < 1.0;
  float h = warpTop ? max(warp*archY, weft*0.42) : max(weft*archX, warp*0.42);
  // fibres twisted in each thread
  float twist = warpTop ? gnoise(vec2(q.x*9.0, q.y*2.2 + q.x*3.0)) : gnoise(vec2(q.x*2.2 + q.y*3.0, q.y*9.0));
  return h + 0.07*twist;
}

void main(){
  vec2 p = gl_FragCoord.xy;
  float h, cap;
  if (uKind == 0) {            // linen: fine, irregular, slubby
    h = weave(p, 5.2, 0.55, 1.3);
    h = mix(h, 0.55, 0.3) + 0.07*fbm(p*0.35) + 0.08*fbm(p*0.08);   // gesso fills a little; uneven priming
    h += 0.05*gnoise(p*0.012);
    cap = 0.5 + 0.25*fbm(p*0.05);
  } else if (uKind == 1) {     // cotton duck: coarser, regular
    h = weave(p, 6.5, 0.12, 0.25);
    h = mix(h, 0.55, 0.35) + 0.06*fbm(p*0.4) + 0.06*fbm(p*0.08);
    cap = 0.5 + 0.2*fbm(p*0.05);
  } else if (uKind == 2) {     // cold-press watercolour paper
    float w1 = 1.0 - smoothstep(0.0, 1.0, worley(p / 13.0 + uSeed));
    float w2 = 1.0 - smoothstep(0.0, 1.0, worley(p / 5.5 + 17.0));
    float f = fbm(p / 2.6);
    float fib = gnoise(vec2(p.x*0.5, p.y*0.07)) * 0.5 + gnoise(vec2(p.x*0.07, p.y*0.5)) * 0.5;
    h = 0.42*w1 + 0.26*w2 + 0.2*f + 0.08*fib + 0.15;
    cap = 0.45 + 0.35*fbm(p*0.03 + 5.0) + 0.15*(0.5 - h);
  } else if (uKind == 3) {     // hot-press: smooth, fine felt
    float f = fbm(p / 2.2);
    float w2 = 1.0 - smoothstep(0.0, 1.0, worley(p / 7.0 + 3.0));
    h = 0.5 + 0.22*f + 0.18*(w2 - 0.5);
    cap = 0.5 + 0.25*fbm(p*0.04 + 2.0);
  } else {                     // smooth gesso panel: faint sanded brush marks
    h = 0.5 + 0.15*gnoise(vec2(p.x*0.004, p.y*0.06)) + 0.12*fbm(p*0.6);
    cap = 0.5 + 0.1*fbm(p*0.03);
  }
  o = vec4(clamp(h, 0.0, 1.0), clamp(cap, 0.05, 1.0), 0.0, 1.0);
}`;

export class SurfaceBaker {
  private prog: Program;
  constructor(private gl: GL, private quad: WebGLVertexArrayObject) {
    this.prog = program(gl, VS_QUAD, FS, 'surface');
  }

  bake(id: SurfaceId, w: number, h: number, seed: number): WebGLTexture {
    const gl = this.gl;
    const tex = texture(gl, w, h, gl.RG16F, gl.LINEAR);
    const fb = framebuffer(gl, [tex]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.prog.prog);
    gl.uniform1i(this.prog.u.uKind, SURFACE_LOOK[id].index);
    gl.uniform1f(this.prog.u.uSeed, seed);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    return tex;
  }
}
