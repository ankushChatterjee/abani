/**
 * Colour mixing with Mixbox 2.0 (© 2022 Secret Weapons, CC BY-NC 4.0, non-commercial only; THIRD_PARTY.md).
 *
 * The film, brush reservoirs and wet layer only ever add, scale and average premultiplied numbers, and
 * Mixbox latents mix linearly, so every pass works on them directly:
 *   k0 = (c0, c1, c2, c3)·m   concentrations of the four base pigments; they sum to the pigment mass m
 *   k1 = (residual rgb)·m, q  what the base pigments cannot express; q = transparent pigment, glazes like Beer–Lambert
 *   S                          optical depth: how much of what is underneath the paint hides
 */
import mixbox from 'mixbox';
import { Shape, type BrushParams } from './brushes';
import { SRGB } from './glsl';

export type RGB = [number, number, number];

export function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function toHex(rgb: RGB): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
}

const latent = (rgb: RGB): number[] => mixbox.floatRgbToLatent([rgb[0], rgb[1], rgb[2]]);

export interface OwnPaint {
  /** Latents per unit thickness (8) and optical depth. */
  K: Float32Array<ArrayBuffer>;
  S: number;
}

/**
 * How far a pass pushes the old film aside. A thin pass (opacity o) must leave about 1 − o of it: taking
 * away more than it lays down thins the film until the ground shows through the glaze.
 */
export function displaceFor(b: BrushParams, opacity: number): number {
  const keep = opacity < 0.9999 ? Math.log(1 - opacity) / Math.log(1 - Math.min(b.coverage, 0.99)) : Infinity;
  return Math.max(0.02, Math.min(b.displace * Math.min(1, opacity * 1.15), keep));
}

/** What a brush puts down per unit thickness for this colour and opacity (watercolour ignores opacity here). */
export function paintFor(rgb: RGB, b: BrushParams, opacity: number): OwnPaint {
  const z = latent(rgb);
  // a spray builds up over passes; every other medium covers in one
  const o = Math.min(opacity, b.shape === Shape.Soft ? 0.82 : 0.9999);
  let m = 1, S = 0.04, q = 0;
  if (b.kind === 'water') q = 1;
  else {
    // The deposit pass is dst' = src·a + dst·(1 − a·D); over a full pass of coverage A that leaves
    // (1−A)^D of the old paint and adds `laid` units of the new.
    const D = displaceFor(b, opacity);
    const stays = Math.pow(1 - Math.min(b.coverage, 0.99), D);
    const laid = (Math.max(b.thick, 0.05) * (1 - stays)) / D;
    // Hide about `opacity` of the ground, and become about that share of the paint left on the canvas.
    S = -Math.log(1 - o) / laid;
    // Thin media (charcoal, dry brush, spray) and ink are nearly pure pigment, so they tint strongly.
    const full = b.info.medium === 'ink' ? 3 : Math.max(1, 0.6 / Math.max(b.thick, 0.05));
    m = Math.max(0.005, Math.min(full, ((o / (1 - o)) * stays) / laid));
  }
  const K = new Float32Array(8);
  for (let i = 0; i < 7; i++) K[i] = z[i] * m;
  K[7] = q * m;
  return { K, S };
}

/** Ground colour as a latent, for the display pass. */
export const groundLatent = (rgb: RGB): Float32Array<ArrayBuffer> => Float32Array.from([...latent(rgb), 0]);

/** Colour of a mixture by relative volume. */
export function mixSrgb(colors: { rgb: RGB; parts: number }[]): RGB {
  const z = new Array<number>(7).fill(0);
  let sum = 0;
  for (const c of colors) {
    const l = latent(c.rgb);
    for (let i = 0; i < 7; i++) z[i] += l[i] * c.parts;
    sum += c.parts;
  }
  return mixbox.latentToFloatRgb(z.map((v) => v / sum));
}

/** GLSL: vec3 filmColor(k0, k1, S, g0, g1) → linear sRGB of the film over the ground. */
export const FILM_GLSL = `${SRGB}
// the shader only decodes latents; colours are encoded on the CPU, so the lookup table is never bound
#define MIXBOX_LUT(UV) vec4(0.0)
${mixbox.glsl()}
vec3 srgbToLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 pigmentLinear(vec4 c, vec3 r){ return srgbToLin(clamp(mixbox_eval_polynomial(c.xyz) + r, 0.0, 1.0)); }
vec3 filmColor(vec4 k0, vec4 k1, float S, vec4 g0, vec4 g1){
  float m = dot(k0, vec4(1.0));
  if (m < 2e-4) return pigmentLinear(g0, g1.xyz);
  vec4 c = k0 / m; vec3 r = k1.xyz / m;
  // thin paint is mixed with the ground as one more pigment, so there are no halos at its edge
  float a = 1.0 - exp(-max(S, 0.0));
  vec3 lin = pigmentLinear(mix(g0, c, a), mix(g1.xyz, r, a));
  float q = max(k1.w, 0.0) * (1.0 - a);
  if (q > 1e-4) lin *= pow(max(pigmentLinear(c, r), 0.006), vec3(q));
  return lin;
}`;

/**
 * GLSL: small colour variation of carried paint. Done in pigment, as a change of tint strength
 * (pigment against white) and of the warm/cool balance; the pigment mass stays the same.
 */
export const VARY_GLSL = `
void varyPaint(inout vec4 k0, inout vec4 k1, float darker, float hue){
  float m = dot(k0, vec4(1.0));
  float e = 0.16 * darker, w = 0.18 * hue;
  vec3 c = max(k0.xyz * (1.0 + e) * vec3(1.0 - w, 1.0 + 0.5 * w, 1.0 + w), 0.0);
  float t = c.x + c.y + c.z;
  if (t > m) c *= m / t;
  k0 = vec4(c, max(m - dot(c, vec3(1.0)), 0.0));
}
`;
