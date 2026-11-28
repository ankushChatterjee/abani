/**
 * 8-band two-constant Kubelka–Munk pigment model (docs/research/color-mixing.md §7).
 * Basis spectra are spectral.js 3.0.0 (MIT, (c) 2025 Ronald van Wijnen), box-averaged to 8 bands.
 *
 * A paint is an intensive (K[8], S) per unit film thickness. The canvas stores premultiplied
 * amounts K·d and S·d, so mixing is addition and the masstone of any mixture is R∞(ΣK/ΣS).
 */

export const BANDS = 8;

const W8 = [1.0011444, 1.0009311, 1.0006006, 0.9999882, 0.999747, 0.9999604, 1.0002535, 1.0005262];
const C8 = [0.9719803, 0.9839339, 0.9912209, 0.9953211, 0.9910166, 0.9296142, 0.249256, 0.0167832];
const M8 = [0.9901764, 0.9791128, 0.8796041, 0.1350385, 0.0271636, 0.1407131, 0.7566428, 0.968712];
const Y8 = [0.0220498, 0.0426975, 0.1699395, 0.8338203, 0.9827148, 0.9865866, 0.9862521, 0.9848313];
const R8 = [0.0299893, 0.0167514, 0.0089567, 0.0046729, 0.0088774, 0.0697794, 0.7513511, 0.9834442];
const G8 = [0.0100656, 0.021402, 0.1227977, 0.8653612, 0.9724704, 0.8582778, 0.2443406, 0.0317375];
const B8 = [0.9784264, 0.9581391, 0.8320003, 0.1658252, 0.0171903, 0.0134804, 0.0139839, 0.0156188];

/** 8-band reflectance → linear sRGB (least-squares fit, white pinned). Row-major 3×8. */
export const A_FIT = [
  [-0.01685, 0.103076, -0.076531, -0.220615, -0.244215, 0.348731, 0.474853, 0.631067],
  [0.021255, -0.121377, 0.051145, 0.239334, 0.732877, 0.074647, 0.058545, -0.056181],
  [0.340094, 0.483263, 0.233336, 0.069998, -0.084776, -0.019557, -0.01671, -0.006641],
];

export const R_MIN = 1e-3;
export const R_MAX = 1 - 1e-4;

/** Scattering per unit thickness by medium ("hiding power" H). Thickness d=1 is a full stroke. */
export const HIDING = { oil: 30, ink: 2, dry: 14, airbrush: 12, watercolor: 1 } as const;

export type RGB = [number, number, number];

export function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const linearToSrgb = (v: number) => {
  v = Math.min(1, Math.max(0, v));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};

export function toHex(rgb: RGB): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
}

/** sRGB (0..1) → 8-band reflectance via spectral.js's 7-basis decomposition. */
export function srgbToReflectance(srgb: RGB, out = new Float64Array(BANDS)): Float64Array {
  const l = srgb.map(srgbToLinear);
  const w = Math.min(l[0], l[1], l[2]);
  const r = l[0] - w, g = l[1] - w, b = l[2] - w;
  const c = Math.min(g, b), m = Math.min(r, b), y = Math.min(r, g);
  const R = Math.max(0, Math.min(r - b, r - g));
  const G = Math.max(0, Math.min(g - b, g - r));
  const B = Math.max(0, Math.min(b - g, b - r));
  for (let j = 0; j < BANDS; j++) {
    const v = w * W8[j] + c * C8[j] + m * M8[j] + y * Y8[j] + R * R8[j] + G * G8[j] + B * B8[j];
    out[j] = Math.min(R_MAX, Math.max(R_MIN, v));
  }
  return out;
}

export function reflectanceToLinear(rho: ArrayLike<number>): RGB {
  const o: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let s = 0;
    for (let j = 0; j < BANDS; j++) s += A_FIT[i][j] * rho[j];
    o[i] = s;
  }
  return o;
}

export const reflectanceToSrgb = (rho: ArrayLike<number>): RGB =>
  reflectanceToLinear(rho).map(linearToSrgb) as RGB;

export interface Paint {
  /** Absorption per unit thickness, 8 bands. */
  K: Float64Array;
  /** Scattering per unit thickness (spectrally flat). */
  S: number;
  rho: Float64Array;
  /** Luminance of the masstone (linear). */
  Y: number;
}

/**
 * Tinting strength heuristic: dark, strongly absorbing paints (black, phthalo, quinacridone…)
 * dominate mixtures in real life. With S ∝ Y they would barely tint, so boost them.
 */
export function autoTint(srgb: RGB): number {
  const lin = srgb.map(srgbToLinear);
  const Y = 0.2126729 * lin[0] + 0.7151522 * lin[1] + 0.072175 * lin[2];
  const t = Math.min(1, Math.max(0, (0.12 - Y) / 0.12));
  const mx = Math.max(lin[0], lin[1], lin[2]), mn = Math.min(lin[0], lin[1], lin[2]);
  const chroma = mx > 0 ? (mx - mn) / mx : 0;
  // Neutral darks (blacks, umbers) get the strongest boost; saturated darks a moderate one.
  return 1 + t * t * (0.5 + 1.5 * (1 - chroma));
}

export function paintFromSrgb(srgb: RGB, H: number = HIDING.oil, T: number = autoTint(srgb)): Paint {
  const rho = srgbToReflectance(srgb);
  const lin = reflectanceToLinear(rho);
  const Y = Math.max(1e-3, 0.2126729 * lin[0] + 0.7151522 * lin[1] + 0.072175 * lin[2]);
  const S = H * T * T * Y;
  const K = new Float64Array(BANDS);
  for (let j = 0; j < BANDS; j++) K[j] = (S * (1 - rho[j]) ** 2) / (2 * rho[j]);
  return { K, S, rho, Y };
}

/**
 * Transparent paint (watercolour, ink dye): Beer–Lambert absorption chosen so that one unit of
 * pigment over white shows the requested colour; scattering is nearly nil, so it glazes.
 */
export function transparentFromSrgb(srgb: RGB, S0 = 0.04): Paint {
  const rho = srgbToReflectance(srgb);
  const lin = reflectanceToLinear(rho);
  const Y = Math.max(1e-3, 0.2126729 * lin[0] + 0.7151522 * lin[1] + 0.072175 * lin[2]);
  const K = new Float64Array(BANDS);
  for (let j = 0; j < BANDS; j++) K[j] = -Math.log(rho[j]) / 2;
  return { K, S: S0 * Y, rho, Y };
}

/** R∞ for given K/S per band. */
export function masstone(K: ArrayLike<number>, S: number, out = new Float64Array(BANDS)): Float64Array {
  for (let j = 0; j < BANDS; j++) {
    const ks = K[j] / Math.max(S, 1e-9);
    out[j] = 1 + ks - Math.sqrt(ks * ks + 2 * ks);
  }
  return out;
}

/** Finite film (amounts Kd, Sd) over substrate reflectance Rg, per band. */
export function filmOver(Kd: ArrayLike<number>, Sd: number, Rg: ArrayLike<number>, out = new Float64Array(BANDS)) {
  const s = Math.max(Sd, 1e-6);
  for (let j = 0; j < BANDS; j++) {
    const a = 1 + Kd[j] / s;
    const b = Math.max(Math.sqrt(Math.max(a * a - 1, 0)), 1e-4);
    const x = b * s;
    const e1 = Math.exp(-x), e2 = e1 * e1;
    const den = a + b - (a - b) * e2;
    const R = (1 - e2) / den, T = (2 * b * e1) / den;
    out[j] = R + (T * T * Rg[j]) / (1 - R * Rg[j]);
  }
  return out;
}

/** Masstone of a pigment mixture by relative volume. */
export function mixSrgb(colors: { rgb: RGB; parts: number }[], tint?: (c: RGB) => number): RGB {
  const K = new Float64Array(BANDS);
  let S = 0;
  for (const c of colors) {
    const p = paintFromSrgb(c.rgb, HIDING.oil, tint ? tint(c.rgb) : autoTint(c.rgb));
    for (let j = 0; j < BANDS; j++) K[j] += p.K[j] * c.parts;
    S += p.S * c.parts;
  }
  return reflectanceToSrgb(masstone(K, S));
}

/** Float32 uniforms for a paint: [K0..K7, S]. */
export function paintUniforms(p: Paint, scale = 1, out = new Float32Array(9)): Float32Array {
  for (let j = 0; j < BANDS; j++) out[j] = p.K[j] * scale;
  out[8] = p.S * scale;
  return out;
}

/** GLSL: band→linear sRGB matrices as two mat4x3 (column = band). */
export function glslAFit(): string {
  const col = (j: number) => `vec3(${A_FIT[0][j].toFixed(6)},${A_FIT[1][j].toFixed(6)},${A_FIT[2][j].toFixed(6)})`;
  return (
    `const mat4x3 A_LO = mat4x3(${[0, 1, 2, 3].map(col).join(',')});\n` +
    `const mat4x3 A_HI = mat4x3(${[4, 5, 6, 7].map(col).join(',')});\n`
  );
}
