/** Shared GLSL snippets. */
import { glslAFit } from './pigment';

export const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

export const NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float vnoise1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(hash11(i), hash11(i+1.0), f); }
// gradient noise, roughly -1..1
float gnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  float a = dot(hash22(i)*2.0-1.0, f);
  float b = dot(hash22(i+vec2(1,0))*2.0-1.0, f-vec2(1,0));
  float c = dot(hash22(i+vec2(0,1))*2.0-1.0, f-vec2(0,1));
  float d = dot(hash22(i+vec2(1,1))*2.0-1.0, f-vec2(1,1));
  return 1.6*mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a*gnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
// Worley F1 distance (cell units)
float worley(vec2 p){
  vec2 i = floor(p), f = fract(p); float d = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 o = vec2(x, y); vec2 r = o + hash22(i + o) - f; d = min(d, dot(r, r));
  }
  return sqrt(d);
}
`;

/** Kubelka finite layer over substrate, vec4 = 4 bands. Overflow-free form. */
export const KM = `
${glslAFit()}
vec4 kmOver(vec4 Kd, float Sd, vec4 Rg){
  Sd = max(Sd, 1e-5);
  vec4 a = 1.0 + Kd / Sd;
  vec4 b = max(sqrt(max(a*a - 1.0, 0.0)), 1e-4);
  vec4 e1 = exp(-b * Sd);
  vec4 e2 = e1 * e1;
  vec4 den = (a + b) - (a - b) * e2;
  vec4 R = (1.0 - e2) / den;
  vec4 T = 2.0 * b * e1 / den;
  return R + T * T * Rg / (1.0 - R * Rg);
}
vec3 bandsToLinear(vec4 lo, vec4 hi){ return A_LO * lo + A_HI * hi; }
vec3 linToSrgb(vec3 c){
  c = clamp(c, 0.0, 1.0);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
}
`;
