/**
 * The paint film and the dab engine.
 *
 * Film: 4 RGBA16F targets of premultiplied amounts (pigment.ts says what the latents k0, k1 mean):
 *   F0 = k0.xyz | F1 = k0.w, k1.xy | F2 = k1.zw, S·d | F3 = d, wet·d, gloss·d
 * Alpha of every target is the blend factor of `dst' = src + dst·(1−a)`, so it cannot hold data;
 * that is why 12 values need 4 targets rather than 3. F0–F2 share the pigment displacement,
 * F3 has its own (height scrape), so covering paint does not flatten the relief under it.
 *
 * Per frame: a reservoir scan (per bristle, reads the stroke-start snapshot Ω) works out what each
 * bristle carries at each dab; then ONE instanced draw deposits every dab of the frame.
 */
import { BRUSHES, Shape, type BrushParams } from './brushes';
import type { BrushId } from '../../shared/protocol';
import {
  type GL, type Program, type Rect, type TexSet, program, samplers, texSet, deleteTexSet, clearSet, blitSet,
  bindTex, unbindTex, scissor, VS_QUAD,
} from './gl';
import { HEADER, NOISE } from './glsl';
import { VARY_GLSL, displaceFor, type OwnPaint } from './pigment';
import type { Watercolor } from './watercolor';
import { DAB_STRIDE, DabList, D_FRAC, D_LOAD, D_P, D_R, D_ROW, D_TX, D_TY, D_U, D_X, D_Y } from './stroke';

export const NB = 64; // bristles per brush
const CHUNK = 32; // dabs per scan pass
/** Levelling steps per stroke (even, so the result ends in the film) and rate (explicit scheme: stable below 1/32). */
const LEVEL_STEPS = 10;
const LEVEL_RATE = 0.0135;
/** Share of a hollow that one covering pass fills. */
const FILL = 1;
/** Reservoir volume that counts as a normally (load 0.7) loaded bristle. */
const LOAD_REF = 0.7;

export const VS_DAB = `${HEADER}
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // x, y, tx, ty
layout(location=2) in vec4 iB; // radius, pressure, u, row
layout(location=3) in vec4 iC; // alpha, thick, load, frac
layout(location=4) in vec4 iD; // lift-off 0..1, touch-down 0..1, -, -
uniform vec2 uSize;
uniform float uAspect;
uniform sampler2D uOm3;
uniform int uFillOn;
out vec2 vLocal;
out vec2 vPix;
out float vArc;
flat out vec4 vB;
flat out vec4 vC;
flat out vec4 vD;
flat out float vMean;
void main(){
  vec2 t = iA.zw, n = vec2(-t.y, t.x);
  float r = iB.x;
  vec2 ext = vec2(max(r * uAspect, 0.6), r) + 1.0;
  vec2 local = aCorner * ext;
  vec2 p = iA.xy + t * local.x + n * local.y;
  vLocal = local / vec2(max(r * uAspect, 0.6), r);
  vPix = p;
  // arc position of the pixel, not of the dab: all dabs covering a pixel see the same bristles there
  vArc = iB.z + local.x;
  vB = iB; vC = iC; vD = iD;
  // The level of the paint around this dab, for filling hollows: the higher of the mean under the
  // footprint and the mean on a ring just outside it, so a hollow narrower than the brush cannot pull
  // its own reference down. Read from the stroke-start snapshot.
  vMean = 0.0;
  if (uFillOn == 1) {
    ivec2 hi = ivec2(uSize) - 1;
    float inner = texelFetch(uOm3, clamp(ivec2(iA.xy), ivec2(0), hi), 0).x, outer = 0.0;
    for (int k = 0; k < 8; k++) {
      float ang = float(k) * 0.7854;
      vec2 dir = t * cos(ang) + n * sin(ang);
      inner += texelFetch(uOm3, clamp(ivec2(iA.xy + dir * r * 0.6), ivec2(0), hi), 0).x;
      outer += texelFetch(uOm3, clamp(ivec2(iA.xy + dir * r * 1.5), ivec2(0), hi), 0).x;
    }
    vMean = max(inner / 9.0, outer / 8.0);
  }
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FOOTPRINT = `
uniform int uShape;
uniform float uHard;
float footprint(vec2 q, float rpx, float soft){
  vec2 a = abs(q);
  // soft = 0 keeps only an antialiased rim
  float e = max(mix(0.03, mix(0.45, 0.03, uHard), soft), mix(2.5, 1.2, soft) / max(rpx, 0.5));
  e = min(e, 1.0);
  float r;
  if (uShape == ${Shape.Round}) r = length(q);
  else if (uShape == ${Shape.Flat}) r = pow(pow(a.x, 6.0) + pow(a.y, 6.0), 1.0/6.0);
  else if (uShape == ${Shape.Filbert}) r = pow(pow(a.x, 2.2) + pow(a.y, 2.2), 1.0/2.2) * (1.0 + 0.12*a.y*a.y);
  else if (uShape == ${Shape.Fan}) r = pow(pow(a.x, 3.0) + pow(a.y, 3.0), 1.0/3.0);
  else if (uShape == ${Shape.Knife}) r = max(a.x, a.y);
  else { float d2 = dot(q, q); return exp(-3.2 * d2) * (1.0 - smoothstep(0.85, 1.0, sqrt(d2))); }
  return 1.0 - smoothstep(1.0 - e, 1.0, r);
}`;

const FS_DEPOSIT = `${HEADER}
${NOISE}
${VARY_GLSL}
${FOOTPRINT}
in vec2 vLocal;
in vec2 vPix;
in float vArc;
flat in vec4 vB;
flat in vec4 vC;
flat in vec4 vD;
flat in float vMean;
uniform sampler2D uOm3, uSurf, uProfile, uScan0, uScan1, uScan2;
uniform vec2 uSize;
uniform int uScanMode;              // 1: carried paint from scan rows, 0: own paint (never runs out)
uniform vec4 uOwn0, uOwn1;          // own paint K per unit d (bands 0-3, 4-7)
uniform float uOwnS;
uniform float uT, uDisplace, uWetOnly, uBristle, uStreaks, uGaps, uRidge, uScrape, uGrain, uContact;
uniform float uGloss, uWet, uFill, uSeed, uCoverMul, uRagged, uCover, uLift;
uniform sampler2D uShapeTex, uGrainTex;
uniform int uUseShape, uUseGrain;
uniform float uGrainScale, uGrainDepth, uHueJit, uCrisp, uPool, uScrapePig;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;
layout(location=3) out vec4 o3;

void main(){
  float rpx = vB.x;
  // ragged bristle-tip edge
  float edgeN = texture(uProfile, vec2(uSeed + (vLocal.y > 0.0 ? 0.37 : 0.0), vArc * 0.0035)).r;
  ivec2 ip = clamp(ivec2(vPix), ivec2(0), ivec2(uSize) - 1);
  vec4 om = texelFetch(uOm3, ip, 0);
  float dOld = om.x;
  float wf = dOld > 1e-3 ? clamp(om.y / dOld, 0.0, 1.0) : 0.0;
  float m;
  if (uUseShape == 1) {
    // imported tip image (white = paint), turned by the dab's own rotation
    float cr = cos(vD.z), sr = sin(vD.z);
    vec2 st = mat2(cr, sr, -sr, cr) * vLocal * 0.5 + 0.5;
    m = (any(lessThan(st, vec2(0.0))) || any(greaterThan(st, vec2(1.0)))) ? 0.0 : texture(uShapeTex, st).r;
  } else {
    // Dry paint cannot mix, so a soft edge over it would only be a thin tint of both colours (a pink or
    // cyan fringe). Edges of oil brushes are crisp over dry paint and soften into wet paint.
    m = footprint(vLocal * (1.0 + (edgeN - 0.5) * uRagged), rpx, mix(1.0, wf, uCrisp));
  }
  // imported grain, fixed to the canvas like a paper texture
  if (uUseGrain == 1) m *= mix(1.0, texture(uGrainTex, vPix / uGrainScale).r, uGrainDepth);
  if (m < 0.004) discard;
  // Bristles are not rails: they drift sideways along the stroke and splay with pressure, so the
  // streaks wander and the colour bands they carry wander with them.
  float splay = 0.05 + 0.07 * clamp(vB.y, 0.0, 1.2);
  float wob = gnoise(vec2(vArc / (rpx * 2.2 + 6.0) + uSeed * 31.0, vLocal.y * 1.6 + uSeed * 23.0)) * splay * step(0.2, uBristle);
  float yb = vLocal.y + wob;
  float across = clamp(yb * 0.5 + 0.5, 0.0, 1.0);
  // Streak texture coordinate: bristles are a fixed-ish pixel width (bigger brush = a few coarser bristles).
  float bristlePx = 0.55 + 0.11 * sqrt(rpx);
  float ax = yb * rpx / bristlePx / 256.0 * uStreaks + uSeed;
  float prof = texture(uProfile, vec2(ax, vArc * 0.0022 + uSeed * 1.7)).r;
  // Each bristle (well, clump) has its own moment of leaving the canvas at the end of the stroke
  // and of touching down at the start: ragged, streaky ends instead of a stamped edge.
  float bh = texture(uProfile, vec2(ax * 0.5 + 0.37, uSeed * 2.3 + 0.5)).r;
  float liftE = vD.x * uLift * 1.25, liftS = vD.y * uLift * 0.6;
  m *= 1.0 - smoothstep(bh * 0.85 + 0.05, bh * 0.85 + 0.25, liftE);
  m *= 1.0 - smoothstep(bh * 0.9 + 0.1, bh * 0.9 + 0.3, liftS);
  if (m < 0.004) discard;

  vec4 K0, K1; float S, loadF;
  if (uScanMode == 1) {
    // blend the two nearest bristles: one flat colour per bristle shows as lanes in a wide stroke
    float bx = clamp(across * ${NB}.0 - 0.5, 0.0, ${NB - 1}.0);
    int bi = int(bx), bj = min(bi + 1, ${NB - 1});
    float bf = smoothstep(0.0, 1.0, bx - float(bi));
    int row = int(vB.w + 0.5);
    vec4 c0 = mix(texelFetch(uScan0, ivec2(bi, row), 0), texelFetch(uScan0, ivec2(bj, row), 0), bf);
    vec4 c1 = mix(texelFetch(uScan1, ivec2(bi, row), 0), texelFetch(uScan1, ivec2(bj, row), 0), bf);
    vec4 c2 = mix(texelFetch(uScan2, ivec2(bi, row), 0), texelFetch(uScan2, ivec2(bj, row), 0), bf);
    if (uT <= 0.0) {
      // A mop's soft hairs share paint sideways; without this every bristle smears in its own lane
      // and nothing softens across the stroke.
      c0 = c1 = c2 = vec4(0.0);
      float ws = 0.0;
      for (int t = -4; t <= 4; t++) {
        float w = exp(-float(t * t) / 7.0);
        ivec2 q = ivec2(clamp(bi + t * 7, 0, ${NB - 1}), row);
        c0 += w * texelFetch(uScan0, q, 0);
        c1 += w * texelFetch(uScan1, q, 0);
        c2 += w * texelFetch(uScan2, q, 0);
        ws += w;
      }
      c0 /= ws; c1 /= ws; c2 /= ws;
    }
    float vol = max(c2.y, 1e-6);
    K0 = c0 / vol; K1 = c1 / vol; S = c2.x / vol;
    loadF = c2.y / ${LOAD_REF};
  } else {
    K0 = uOwn0; K1 = uOwn1; S = uOwnS; loadF = vC.z / ${LOAD_REF};
  }
  if (uHueJit > 0.0) {
    float hj = (hash11(vB.z * 0.37 + uSeed * 91.0) - 0.5) * 2.0 * uHueJit;
    varyPaint(K0, K1, 0.0, hj);
  }
  // A full brush lays a smooth body of paint; streaks open up as it empties.
  float hungry = 1.0 - smoothstep(0.35, 1.0, loadF);
  float bristle = mix(1.0, smoothstep(0.05, 0.75, prof), uBristle * mix(0.08, 0.28, uCover) * (0.6 + 1.6 * hungry));
  if (uGaps > 0.0) bristle *= smoothstep(uGaps - 0.06, uGaps + 0.06, prof);
  float sAmt = uBristle * (0.35 + 1.1 * hungry);
  // uneven loading along the stroke: paint goes on thicker and thinner in long slow waves
  float lf = vnoise1(vArc / (rpx * 5.0 + 24.0) + uSeed * 50.0 + across * 1.7);

  // Contact with the tooth: the brush reaches down to 1-depth; existing paint fills valleys.
  vec2 uv = vPix / uSize;
  float paper = texture(uSurf, uv).r;
  float surfH = paper * exp(-dOld / uFill) + min(dOld, 1.0) * 0.6;
  float press = pow(clamp(vB.y / 0.7, 0.0, 1.4), 0.8);
  float depth = uContact * press * mix(0.45, 1.0, clamp(loadF * 1.6, 0.0, 1.0));
  float th = 1.0 - depth;
  float grainN = uGrain > 0.0 ? hash12(floor(vPix * 1.3) + uSeed * 91.0) : 0.5;
  // irregular tooth: weave + soft noise, so dry-brush breakup never reads as a lattice
  float tooth = gnoise(vPix * 0.17 + uSeed * 13.0) * 0.45 + gnoise(vPix * 0.45) * 0.25;
  float surfMix = mix(surfH, 0.5 + tooth, 0.45);
  float tex = mix(surfMix, prof, 0.4 * uBristle * uGrain) + 0.18 * (prof - 0.5) * sAmt + uGrain * 0.15 * (grainN - 0.5);
  float contact = smoothstep(th - 0.38, th + 0.12, tex);

  // the blender only lays down what it has just lifted, so its smear fades fast
  float flowL = uT <= 0.0 ? smoothstep(0.15, 0.9, loadF) : smoothstep(0.0, 0.3, loadF);
  float a = clamp(vC.x * m * bristle * contact * flowL * uCoverMul, 0.0, 1.0);
  float tgt = uT * clamp(loadF, 0.0, 1.45) * (1.0 + sAmt * 0.5 * (prof - 0.5)) * (0.82 + 0.36 * lf);
  float disp = a * uDisplace * mix(1.0, wf, uWetOnly);
  // Blender (uT == 0) lays down what it carries at the volume it carries.
  if (uT <= 0.0) tgt = 0.85 * clamp(loadF, 0.0, 1.2);
  vec4 P0 = K0 * tgt, P1 = K1 * tgt; float PS = S * tgt;
  // Scraping: soft at the sides, so it never cuts a walled trench. A nearly empty knife scrapes paint
  // off, pigment and all, back toward what lies beneath (real "scraping back").
  float ms = m * (1.0 - smoothstep(0.5, 1.0, abs(vLocal.y)));
  float scr = clamp(uScrape * ms * press, 0.0, 0.95);
  disp = 1.0 - (1.0 - disp) * (1.0 - scr * uScrapePig * (1.0 - smoothstep(0.15, 0.6, loadF)));
  o0 = vec4(P0.xyz * a, disp);
  o1 = vec4(P0.w * a, P1.xy * a, disp);
  o2 = vec4(P1.zw * a, PS * a, disp);

  // Relief: bristle grooves, rim ridges where paint is pushed aside, knife flattening.
  float side = vLocal.y > 0.0 ? 1.0 : 0.0;
  float rimVar = 0.35 + 1.3 * vnoise1(vArc * 0.045 + side * 17.0 + uSeed * 40.0);
  float rim = smoothstep(0.7, 0.97, abs(vLocal.y)) * m * rimVar;
  // dabs overlap more at the centre line of a round footprint; divide by the chord so the top is flat
  float chord = (uShape == ${Shape.Flat} || uShape == ${Shape.Knife}) ? 1.0 : sqrt(max(1.0 - vLocal.y * vLocal.y, 0.12));
  float add = vC.y * m * bristle * contact * flowL * (1.0 + 0.3 * sAmt * (prof - 0.5)) * (0.85 + 0.3 * lf) * mix(1.0, min(loadF, 1.45), 0.3) / chord;
  add += uRidge * vC.y * rim * contact * min(loadF, 1.5) * 2.0;
  // Fresh paint runs into hollows before it sets: a loaded, covering stroke brings dips (a scrape, a seam,
  // an old groove) part of the way up to the level around them. Per pass this adds ~uPool of the deficit.
  add += uPool * max(vMean - dOld, 0.0) * (vC.y / max(uT, 1e-3)) * m * flowL * min(loadF, 1.0) / chord;
  // brushing through wet paint moves it around rather than piling it up
  float a3 = clamp(scr + 0.5 * a * wf * (1.0 - uWetOnly), 0.0, 0.95);
  float slab = uT * clamp(loadF, 0.0, 1.5) * 0.7 * (0.7 + 0.6 * vnoise1(vArc * 0.02 + across * 3.0 + uSeed * 9.0));
  float dSrc = add + a3 * slab * (1.0 - rim);
  o3 = vec4(dSrc, dSrc * uWet, dSrc * uGloss, a3);
}`;

/**
 * Levelling: fresh paint flows under surface tension before it sets. Thin-film flow damps a ripple by
 * wavelength^-4 (Orchard), so 2-4 px combing melts while broad ridges and knife slabs stay.
 * Drawn as a ribbon along the stroke, ping-ponging F3 between the film and Ω. The quads do not blend:
 * wherever they overlap they write (almost) the same value.
 */
const VS_LEVEL = `${HEADER}
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // x, y, tx, ty
layout(location=2) in vec4 iB; // radius, half length, -, -
uniform vec2 uSize;
out float vSide;
void main(){
  vec2 t = iA.zw, n = vec2(-t.y, t.x);
  vSide = aCorner.y;
  gl_Position = vec4((iA.xy + t * aCorner.x * iB.y + n * aCorner.y * iB.x) / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_LEVEL = `${HEADER}
uniform sampler2D uF3;
uniform vec2 uSize;
uniform float uRate;
in float vSide;
out vec4 o;
float H(ivec2 p){ return texelFetch(uF3, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).x; }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 f = texelFetch(uF3, p, 0);
  o = f;
  if (f.x < 1e-3 || f.y < 1e-3) return;
  const ivec2 X = ivec2(1, 0), Y = ivec2(0, 1);
  float bih = 20.0 * f.x - 8.0 * (H(p+X) + H(p-X) + H(p+Y) + H(p-Y))
    + 2.0 * (H(p+X+Y) + H(p+X-Y) + H(p-X+Y) + H(p-X-Y))
    + H(p+2*X) + H(p-2*X) + H(p+2*Y) + H(p-2*Y);
  float mob = clamp(f.y / f.x, 0.0, 1.0) * smoothstep(0.1, 0.8, f.x) * (1.0 - smoothstep(0.8, 1.0, abs(vSide)));
  float d = max(f.x - uRate * mob * bih, 0.35 * f.x);
  o.xyz = f.xyz * (d / f.x);
}`;

const FS_SCAN = `${HEADER}
${NOISE}
${VARY_GLSL}
uniform sampler2D uRes0, uRes1, uRes2, uOm0, uOm1, uOm2, uOm3;
uniform vec4 uDab[${CHUNK * 2}];
uniform int uCount, uRow0;
uniform float uFirst, uKeep, uDip, uClump, uPick, uRun, uSeed, uJit, uUnmix;
uniform vec4 uOwn0, uOwn1;
uniform float uOwnS;
uniform vec2 uSize;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
layout(location=2) out vec4 o2;
void main(){
  int b = int(gl_FragCoord.x);
  int k = int(gl_FragCoord.y) - uRow0;
  vec4 r0 = texelFetch(uRes0, ivec2(b, 0), 0);
  vec4 r1 = texelFetch(uRes1, ivec2(b, 0), 0);
  vec4 r2 = texelFetch(uRes2, ivec2(b, 0), 0);
  float cap = 1.0 + uClump * (hash11(float(b) * 7.13 + uSeed * 13.0) - 0.5) * 2.0;
  if (uFirst > 0.5) {
    float dv = uDip * cap;
    // Paint on a real brush is never one flat colour: clumps of bristles carry slightly lighter,
    // darker, warmer or cooler paint. Neighbouring bristles are correlated (value noise over the
    // bristle index) so this reads as colour bands, not per-pixel noise.
    float bn = (float(b) + 0.5) / ${NB}.0;
    float cv = vnoise1(bn * 9.0 + uSeed * 31.0) * 0.75 + hash11(float(b) * 3.7 + uSeed * 5.0) * 0.25 - 0.5;
    float hv = vnoise1(bn * 5.0 + uSeed * 57.0 + 11.0) - 0.5;
    vec4 own0 = uOwn0, own1 = uOwn1;
    varyPaint(own0, own1, uJit * cv * 1.3, uJit * hv);
    // and fresh paint does not mix evenly into what the brush already holds
    float keep = uKeep * clamp(1.0 - uUnmix * vnoise1(bn * 6.0 + uSeed * 71.0 + 3.0) * 1.2 + uUnmix * 0.35, 0.0, 1.0);
    r0 = r0 * keep + own0 * dv;
    r1 = r1 * keep + own1 * dv;
    r2 = vec4(r2.x * keep + uOwnS * dv, r2.y * keep + dv, 0.0, 0.0);
    float lim = 1.6 * cap;
    if (r2.y > lim) { float s = lim / r2.y; r0 *= s; r1 *= s; r2.xy *= s; }
  }
  float vb = ((float(b) + 0.5) / ${NB}.0) * 2.0 - 1.0;
  for (int j = 0; j < ${CHUNK}; j++) {
    if (j >= uCount || j > k) break;
    vec4 A = uDab[j * 2], B = uDab[j * 2 + 1]; // (x,y,tx,ty), (r, pressure, frac, load)
    vec2 pos = A.xy + vec2(-A.w, A.z) * vb * B.x * 0.92;
    ivec2 ip = clamp(ivec2(pos), ivec2(0), ivec2(uSize) - 1);
    vec4 f3 = texelFetch(uOm3, ip, 0);
    float press = clamp(B.y / 0.7, 0.2, 1.4);
    if (uPick > 0.0 && f3.x > 1e-3 && f3.y > 1e-3) {
      float room = clamp(1.5 - r2.y / cap, 0.1, 1.0);
      float pv = uPick * B.z * press * room * min(f3.y, 2.0);
      float kk = pv / f3.x;
      vec4 f0 = texelFetch(uOm0, ip, 0), f1 = texelFetch(uOm1, ip, 0), f2 = texelFetch(uOm2, ip, 0);
      r0 += vec4(f0.xyz, f1.x) * kk;
      r1 += vec4(f1.yz, f2.xy) * kk;
      r2.x += f2.z * kk;
      r2.y += pv;
    }
    if (j == k) break;
    float keep = 1.0 - clamp(uRun * B.z * press, 0.0, 0.5);
    r0 *= keep; r1 *= keep; r2.xy *= keep;
  }
  o0 = r0; o1 = r1; o2 = r2;
}`;

/** 256×256 streak texture: fine bristles across x, clumps, slow evolution along y. */
function profileData(): Uint8Array {
  const N = 256, out = new Uint8Array(N * N);
  let s = 1234567;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const lattice = (n: number) => Float32Array.from({ length: n }, rnd);
  const fine = [lattice(N * 8), lattice(N * 8)];
  const clump = lattice(64 * 8);
  const gap = lattice(32 * 8);
  const sm = (t: number) => t * t * (3 - 2 * t);
  const vn2 = (lat: Float32Array, w: number, hgt: number, x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
    const g = (a: number, b: number) => lat[(((b % hgt) + hgt) % hgt) * w + (((a % w) + w) % w)];
    const v0 = g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx, v1 = g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx;
    return v0 * (1 - fy) + v1 * fy;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const f = vn2(fine[0], N, 8, x, y / 32) * 0.65 + vn2(fine[1], N, 8, x * 0.5, y / 32 + 3) * 0.35;
      const c = vn2(clump, 64, 8, x / 4, y / 32);
      let v = 0.55 * f + 0.45 * c;
      v = (v - 0.5) * 1.35 + 0.5;
      // a few bristle gaps cut deeper than the rest, so streaks read as paint, not corduroy
      const g = vn2(gap, 32, 8, x / 8, y / 32);
      if (g < 0.22) v -= (0.22 - g) * 2.2;
      v = Math.min(1, Math.max(0, v));
      out[y * N + x] = Math.round(v * 255);
    }
  }
  return out;
}

export interface StrokeUniforms {
  brush: BrushParams;
  own: OwnPaint;
  /** Multiplier on coverage / displacement (opacity). */
  cover: number;
  seed: number;
  /** Re-dip at stroke start: share of old reservoir kept, and fresh load added. */
  keep: number;
  dip: number;
}

export class PaintPass {
  film!: TexSet;
  omega!: TexSet;
  scan: TexSet;
  reservoirs = new Map<BrushId, TexSet>();
  maxFrameDabs: number;
  private depProg: Program;
  private scanProg: Program;
  private levelProg: Program;
  private ribbon = new Float32Array(DAB_STRIDE * 64);
  private vao: WebGLVertexArrayObject;
  private inst: WebGLBuffer;
  private profile: WebGLTexture;
  private brushTex = new Map<BrushId, { shape: WebGLTexture | null; grain: WebGLTexture | null }>();
  private dabU = new Float32Array(CHUNK * 8);
  W = 0;
  H = 0;

  constructor(private gl: GL, private quad: WebGLVertexArrayObject) {
    this.maxFrameDabs = Math.min(4095, (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) - 1);
    this.depProg = program(gl, VS_DAB, FS_DEPOSIT, 'deposit');
    samplers(gl, this.depProg, ['uOm3', 'uSurf', 'uProfile', 'uScan0', 'uScan1', 'uScan2', 'uShapeTex', 'uGrainTex']);
    this.scanProg = program(gl, VS_QUAD, FS_SCAN, 'scan');
    samplers(gl, this.scanProg, ['uRes0', 'uRes1', 'uRes2', 'uOm0', 'uOm1', 'uOm2', 'uOm3']);
    this.levelProg = program(gl, VS_LEVEL, FS_LEVEL, 'level');
    samplers(gl, this.levelProg, ['uF3']);
    this.scan = texSet(gl, 3, NB, this.maxFrameDabs + 1, gl.RGBA32F);
    for (const id of Object.keys(BRUSHES) as BrushId[]) if (BRUSHES[id].kind === 'oil') this.reservoir(id);

    this.profile = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.profile);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, profileData());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, this.maxFrameDabs * DAB_STRIDE * 4, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, DAB_STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
  }

  /** Per-brush reservoir (oil brushes), created on first use so runtime-registered brushes get one too. */
  private reservoir(id: BrushId): TexSet {
    let r = this.reservoirs.get(id);
    if (!r) {
      r = texSet(this.gl, 3, NB, 1, this.gl.RGBA32F);
      clearSet(this.gl, r);
      this.reservoirs.set(id, r);
    }
    return r;
  }

  /** Upload tip and grain images for an imported brush (red channel is used; mipmapped). */
  setBrushTextures(id: BrushId, shape: TexImageSource | null, grain: TexImageSource | null) {
    const gl = this.gl;
    const up = (img: TexImageSource, wrap: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return t;
    };
    const old = this.brushTex.get(id);
    if (old?.shape) gl.deleteTexture(old.shape);
    if (old?.grain) gl.deleteTexture(old.grain);
    this.brushTex.set(id, {
      shape: shape ? up(shape, gl.CLAMP_TO_EDGE) : null,
      grain: grain ? up(grain, gl.REPEAT) : null,
    });
  }

  resize(W: number, H: number) {
    const gl = this.gl;
    deleteTexSet(gl, this.film);
    deleteTexSet(gl, this.omega);
    this.film = texSet(gl, 4, W, H, gl.RGBA16F);
    this.omega = texSet(gl, 4, W, H, gl.RGBA16F);
    clearSet(gl, this.film);
    clearSet(gl, this.omega);
    for (const r of this.reservoirs.values()) clearSet(gl, r);
    this.W = W;
    this.H = H;
  }

  /**
   * Chu et al.: pickup reads a snapshot of the film from before the stroke, never the live film.
   * Copied lazily per tile, the first time the stroke reaches it.
   */
  snapshotOmega(r: Rect) {
    blitSet(this.gl, this.film, this.omega, r);
  }

  /** Bind the film MRT with the deposit blend: dst' = src + dst·(1−a). */
  bindFilmBlend() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.film.fbo);
    gl.viewport(0, 0, this.W, this.H);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Paint dabs [k0, k1) of a stroke: scan passes (oil brushes) then one instanced deposit draw. */
  draw(
    dabs: DabList, k0: number, k1: number, su: StrokeUniforms, first: boolean,
    surf: WebGLTexture, fill: number, dirty: Rect, wet: Watercolor, simTime: number,
  ) {
    const gl = this.gl;
    const n = k1 - k0;
    if (n <= 0) return;
    const d = dabs.data;
    for (let i = 0; i < n; i++) d[(k0 + i) * DAB_STRIDE + D_ROW] = i;
    const br = su.brush;
    const scanMode = br.kind === 'oil';
    if (scanMode) this.runScan(dabs, k0, n, su, first);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, k0 * DAB_STRIDE, n * DAB_STRIDE);
    if (br.kind === 'water') {
      wet.drawDabs(this.vao, n, su, dirty, simTime);
      return;
    }

    this.bindFilmBlend();
    scissor(gl, dirty);
    const p = this.depProg, u = p.u;
    gl.useProgram(p.prog);
    bindTex(gl, 0, this.omega.tex[3]);
    bindTex(gl, 1, surf);
    bindTex(gl, 2, this.profile);
    bindTex(gl, 3, this.scan.tex[0]);
    bindTex(gl, 4, this.scan.tex[1]);
    bindTex(gl, 5, this.scan.tex[2]);
    gl.uniform2f(u.uSize, this.W, this.H);
    gl.uniform1f(u.uAspect, br.aspect);
    gl.uniform1i(u.uShape, br.shape);
    gl.uniform1f(u.uHard, br.hardness);
    gl.uniform1i(u.uScanMode, scanMode ? 1 : 0);
    const K = su.own.K;
    gl.uniform4f(u.uOwn0, K[0], K[1], K[2], K[3]);
    gl.uniform4f(u.uOwn1, K[4], K[5], K[6], K[7]);
    gl.uniform1f(u.uOwnS, su.own.S);
    gl.uniform1f(u.uT, br.thick);
    gl.uniform1f(u.uDisplace, displaceFor(br, su.cover));
    gl.uniform1f(u.uWetOnly, br.wetOnly);
    gl.uniform1f(u.uBristle, br.bristle);
    gl.uniform1f(u.uStreaks, br.streaks);
    gl.uniform1f(u.uGaps, br.gaps);
    gl.uniform1f(u.uRidge, br.ridge);
    gl.uniform1f(u.uScrape, br.scrape);
    gl.uniform1f(u.uGrain, br.grain);
    gl.uniform1f(u.uContact, br.contact);
    gl.uniform1f(u.uGloss, br.gloss);
    gl.uniform1f(u.uWet, br.wet);
    gl.uniform1f(u.uFill, fill);
    gl.uniform1f(u.uSeed, su.seed);
    gl.uniform1f(u.uCoverMul, 1);
    gl.uniform1f(u.uRagged, br.ragged);
    gl.uniform1f(u.uCover, su.cover);
    gl.uniform1f(u.uLift, br.lift);
    const bt = this.brushTex.get(br.info.id);
    bindTex(gl, 6, bt?.shape ?? this.profile);
    bindTex(gl, 7, bt?.grain ?? this.profile);
    gl.uniform1i(u.uUseShape, bt?.shape ? 1 : 0);
    gl.uniform1i(u.uUseGrain, bt?.grain ? 1 : 0);
    gl.uniform1f(u.uGrainScale, br.grainScale);
    gl.uniform1f(u.uGrainDepth, br.grainDepth);
    gl.uniform1f(u.uHueJit, br.hueJitter);
    // only a covering oil pass pools into hollows; glazes and thin passes follow the surface
    const cover = Math.min(1, Math.max(0, (su.cover - 0.4) / 0.5));
    gl.uniform1f(u.uPool, scanMode && br.thick > 0 && br.wetOnly < 0.5 ? FILL * cover * cover * (3 - 2 * cover) : 0);
    gl.uniform1i(u.uFillOn, scanMode && br.thick > 0 ? 1 : 0);
    gl.uniform1f(u.uScrapePig, br.scrape >= 0.3 ? 1 : 0);
    gl.uniform1f(u.uCrisp, scanMode && br.wetOnly < 0.5 ? 1 : 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    unbindTex(gl, 8);
  }

  private runScan(dabs: DabList, k0: number, n: number, su: StrokeUniforms, first: boolean) {
    const gl = this.gl;
    const res = this.reservoir(su.brush.info.id);
    const p = this.scanProg, u = p.u;
    gl.useProgram(p.prog);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.uniform2f(u.uSize, this.W, this.H);
    const K = su.own.K;
    gl.uniform4f(u.uOwn0, K[0], K[1], K[2], K[3]);
    gl.uniform4f(u.uOwn1, K[4], K[5], K[6], K[7]);
    gl.uniform1f(u.uOwnS, su.own.S);
    gl.uniform1f(u.uKeep, su.keep);
    gl.uniform1f(u.uDip, su.dip);
    gl.uniform1f(u.uClump, su.brush.clump);
    gl.uniform1f(u.uPick, su.brush.pick);
    gl.uniform1f(u.uRun, su.brush.run);
    gl.uniform1f(u.uSeed, su.seed);
    gl.uniform1f(u.uJit, su.brush.jitter);
    gl.uniform1f(u.uUnmix, su.brush.unmix);
    bindTex(gl, 0, res.tex[0]);
    bindTex(gl, 1, res.tex[1]);
    bindTex(gl, 2, res.tex[2]);
    for (let i = 0; i < 4; i++) bindTex(gl, 3 + i, this.omega.tex[i]);
    gl.bindVertexArray(this.quad);
    const d = dabs.data, du = this.dabU;
    for (let c = 0; c < n; c += CHUNK) {
      const cn = Math.min(CHUNK, n - c);
      for (let j = 0; j < cn; j++) {
        const o = (k0 + c + j) * DAB_STRIDE;
        du[j * 8] = d[o + D_X]; du[j * 8 + 1] = d[o + D_Y]; du[j * 8 + 2] = d[o + D_TX]; du[j * 8 + 3] = d[o + D_TY];
        du[j * 8 + 4] = d[o + D_R]; du[j * 8 + 5] = d[o + D_P]; du[j * 8 + 6] = d[o + D_FRAC]; du[j * 8 + 7] = d[o + D_LOAD];
      }
      gl.uniform4fv(u.uDab, du, 0, cn * 8);
      gl.uniform1i(u.uCount, cn);
      gl.uniform1i(u.uRow0, c);
      gl.uniform1f(u.uFirst, first && c === 0 ? 1 : 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scan.fbo);
      gl.viewport(0, c, NB, cn + 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // final state row -> reservoir (so the next chunk / frame continues from it)
      for (let i = 0; i < 3; i++) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scan.single[i]);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, res.single[i]);
        gl.blitFramebuffer(0, c + cn, NB, c + cn + 1, 0, 0, NB, 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    gl.bindVertexArray(null);
    unbindTex(gl, 7);
  }

  /**
   * Let the wet paint of a finished stroke level. `r` is everything the stroke touched; only pixels
   * under the stroke itself change. Uses Ω's F3 as the second buffer, so call it between strokes only.
   */
  level(dabs: DabList, br: BrushParams, r: Rect) {
    if (br.level <= 0 || dabs.count === 0 || r.w <= 0 || r.h <= 0) return;
    const gl = this.gl, d = dabs.data;
    // thin the dabs out to a ribbon of quads about half a radius apart
    let n = 0, last = -Infinity;
    const out = (k: number) => {
      if (n >= this.maxFrameDabs) return;
      const s = k * DAB_STRIDE, rad = d[s + D_R];
      if ((n + 1) * DAB_STRIDE > this.ribbon.length) {
        const g = new Float32Array(this.ribbon.length * 2);
        g.set(this.ribbon);
        this.ribbon = g;
      }
      const o = n * DAB_STRIDE;
      this.ribbon[o] = d[s + D_X]; this.ribbon[o + 1] = d[s + D_Y]; this.ribbon[o + 2] = d[s + D_TX]; this.ribbon[o + 3] = d[s + D_TY];
      this.ribbon[o + 4] = rad;
      this.ribbon[o + 5] = Math.min(rad * Math.max(1, br.aspect), Math.max(rad * br.aspect, 0.4 * rad + 1));
      last = d[s + D_U];
      n++;
    };
    const step = dabs.press ? Infinity : 0.5;
    for (let k = 0; k < dabs.count; k++) {
      if (k === 0 || k === dabs.count - 1 || d[k * DAB_STRIDE + D_U] - last >= step * d[k * DAB_STRIDE + D_R]) out(k);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.film.single[3]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.omega.single[3]);
    gl.blitFramebuffer(r.x, r.y, r.x + r.w, r.y + r.h, r.x, r.y, r.x + r.w, r.y + r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ribbon, 0, n * DAB_STRIDE);
    const p = this.levelProg;
    gl.useProgram(p.prog);
    gl.uniform2f(p.u.uSize, this.W, this.H);
    gl.uniform1f(p.u.uRate, LEVEL_RATE * br.level);
    gl.viewport(0, 0, this.W, this.H);
    scissor(gl, r);
    gl.bindVertexArray(this.vao);
    for (let i = 0; i < LEVEL_STEPS; i++) {
      const toFilm = i % 2 === 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, (toFilm ? this.film : this.omega).single[3]);
      bindTex(gl, 0, (toFilm ? this.omega : this.film).tex[3]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      unbindTex(gl, 1);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Mark all paint dry (wetness channel of F3 → 0). */
  dryAll() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.film.single[3]);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(false, true, false, false);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  cleanReservoir(id: BrushId) {
    const r = this.reservoirs.get(id);
    if (r) clearSet(this.gl, r);
  }
}
