/** All 12 brushes are parameter sets of one dab engine. */
import type { BrushId, BrushInfo } from '../../shared/protocol';

export const enum Shape {
  Round = 0,
  Flat = 1,
  Filbert = 2,
  Fan = 3,
  Knife = 4,
  Soft = 5,
}

/** How the brush gets its paint. */
export type BrushKind =
  | 'oil' // per-bristle reservoir: picks up wet paint, carries it, depletes
  | 'water' // deposits water + pigment into the watercolour wet layer
  | 'direct'; // never runs dry, never picks up (ink, charcoal, airbrush)

export interface BrushParams {
  info: BrushInfo;
  kind: BrushKind;
  shape: Shape;
  /** Footprint extent along the stroke ÷ across it. */
  aspect: number;
  hardness: number;
  /** Dab spacing as a fraction of diameter. */
  spacing: number;
  /** Coverage of one pass (0..1) and film thickness of one pass (d units, 1 = full stroke). */
  coverage: number;
  thick: number;
  /** 1 = fresh paint pushes the old film away (covers), 0 = pure addition (mixes / glazes). */
  displace: number;
  /** 1 = only wet paint gets displaced (blender must not move dry paint). */
  wetOnly: number;
  /** Bristle streak contrast, streak count across the brush, fraction of missing bristles. */
  bristle: number;
  streaks: number;
  gaps: number;
  /** Fraction of the wet paint under a bristle picked up per diameter travelled. */
  pick: number;
  /** Fraction of carried paint used up per diameter travelled. */
  run: number;
  /** Per-bristle variation of how much paint each bristle holds. */
  clump: number;
  /** Height displacement (knife flattening) and ridge build-up at the footprint rim. */
  scrape: number;
  ridge: number;
  /** How much the surface tooth breaks up the mark (dry media / dry brush). */
  grain: number;
  /** How deep into the tooth a full brush reaches, 0..1 (1 = fills valleys). */
  contact: number;
  gloss: number;
  /** Wetness of what it lays down (0 = dries instantly). */
  wet: number;
  /** Raggedness of the footprint outline. */
  ragged: number;
  /** Taper lengths, in diameters. */
  taperIn: number;
  taperOut: number;
  /** How much of the taper narrows the mark (1) vs only thins the paint (0). */
  taperW: number;
  /** Size at zero pressure as a fraction of full size, and the pressure exponents. */
  minSizeP: number;
  sizeP: number;
  flowP: number;
  /** Colour variety across the bristles when the brush is loaded (0 = every bristle identical). */
  jitter: number;
  /** How unevenly fresh paint mixes with what is already on the brush, per bristle (0 = evenly). */
  unmix: number;
  /** How far the taper thins the mark: 0.45 keeps about half the paint at the ends, 1 fades to nothing. */
  fade: number;
  /** How readily the laid paint levels out after the stroke (0 = every groove stays, 1 = fine combing melts). */
  level: number;
  /** Bristles lift off one by one at the end of a stroke (0 = clean cut-off). */
  lift: number;
  /** Imported (texture) brushes: tip image and grain image URLs, grain size in px and strength. */
  shapeTex?: string;
  grainTex?: string;
  grainScale: number;
  grainDepth: number;
  /** Random rotation of the tip per dab (0..1 of a full turn), sideways scatter (× radius), hue jitter per dab. */
  rotRandom: number;
  scatter: number;
  hueJitter: number;
  /** Watercolour: water per pass, pigment concentration, evaporation /s, granulation. */
  water: number;
  conc: number;
  evap: number;
  gran: number;
}

const base: Omit<BrushParams, 'info'> = {
  kind: 'oil',
  shape: Shape.Round,
  aspect: 1,
  hardness: 0.7,
  spacing: 0.05,
  coverage: 0.93,
  thick: 1.2,
  displace: 0.92,
  wetOnly: 0,
  bristle: 0.6,
  streaks: 1,
  gaps: 0,
  pick: 0.07,
  run: 0.035,
  clump: 0.45,
  scrape: 0.04,
  ridge: 0.1,
  grain: 0,
  ragged: 0.14,
  contact: 1.1,
  gloss: 0.6,
  wet: 1,
  taperIn: 0.25,
  taperOut: 1.2,
  taperW: 1,
  minSizeP: 0.35,
  sizeP: 0.7,
  flowP: 1.1,
  water: 0,
  conc: 0,
  evap: 0,
  gran: 0,
  jitter: 0.4,
  unmix: 0.7,
  lift: 1,
  fade: 0.45,
  level: 1,
  grainScale: 256,
  grainDepth: 0,
  rotRandom: 0,
  scatter: 0,
  hueJitter: 0,
};

/**
 * Opaque oil brushes push wet paint almost fully aside and mix through what their bristles pick up.
 * Mixbox models tinting strength: even a tenth of blue left underneath would turn yellow green at once.
 */
const COVERS = { coverage: 0.975, displace: 1, pick: 0.12 };

function b(
  id: BrushId,
  name: string,
  medium: BrushInfo['medium'],
  description: string,
  sizes: [number, number, number],
  p: Partial<Omit<BrushParams, 'info'>>,
): BrushParams {
  return {
    ...base,
    ...p,
    info: { id, name, medium, description, defaultSize: sizes[0], minSize: sizes[1], maxSize: sizes[2] },
  };
}

export const BRUSHES: Record<BrushId, BrushParams> = {
  round: b('round', 'Round bristle', 'oil',
    'General-purpose round hog-bristle oil brush. Visible bristle streaks, picks up and drags wet paint, runs dry on long strokes.',
    [24, 2, 200], COVERS),
  flat: b('flat', 'Flat bristle', 'oil',
    'Flat oil brush held broadside to the stroke: wide blocky strokes with a crisp chisel edge and strong streaks. Width follows stroke direction.',
    [36, 4, 240], { ...COVERS, shape: Shape.Flat, aspect: 0.28, hardness: 0.88, spacing: 0.035, bristle: 0.75, streaks: 1.6, thick: 0.9, ridge: 0.15, scrape: 0.06, taperIn: 0.3, taperOut: 0.8, taperW: 0.12, minSizeP: 0.7 }),
  filbert: b('filbert', 'Filbert', 'oil',
    'Rounded flat oil brush: soft-edged, organic strokes, good for skin, clouds and petals.',
    [30, 4, 200], { ...COVERS, shape: Shape.Filbert, aspect: 0.55, hardness: 0.6, spacing: 0.04, bristle: 0.5, streaks: 1.3, ridge: 0.2, taperIn: 0.5, taperOut: 1.0, taperW: 0.6, minSizeP: 0.5 }),
  fan: b('fan', 'Fan', 'oil',
    'Fan brush with sparse separated bristles: grass, foliage, hair, fur and soft feathered blending.',
    [60, 10, 300], { shape: Shape.Fan, aspect: 0.16, hardness: 0.55, spacing: 0.03, coverage: 0.97, thick: 0.5, bristle: 1, streaks: 0.55, gaps: 0.5, pick: 0.08, run: 0.03, displace: 0.6, ridge: 0.08, gloss: 0.45, taperIn: 0.3, taperOut: 0.6, taperW: 0.2, minSizeP: 0.75 }),
  palette_knife: b('palette_knife', 'Palette knife', 'oil',
    'Steel palette knife: lays thick flat impasto slabs with hard edges and ridges, marbles colours. Nearly empty (load under 0.1) it scrapes paint back off toward the layer beneath.',
    [48, 8, 240], { shape: Shape.Knife, aspect: 0.22, hardness: 1, spacing: 0.025, coverage: 0.995, thick: 2.4, displace: 0.95, bristle: 0.03, streaks: 0.2, pick: 0.35, run: 0.012, clump: 0.03, scrape: 0.5, ridge: 0.35, ragged: 0.1, contact: 0.75, gloss: 0.85, taperIn: 0.1, taperOut: 0.2, taperW: 0, minSizeP: 0.85, sizeP: 0.4, jitter: 0.06, unmix: 0.95, lift: 0.35, level: 0.4 }),
  dry_brush: b('dry_brush', 'Dry brush', 'oil',
    'Nearly dry bristle brush: broken colour that only catches the peaks of the canvas tooth. Scumbling, texture, highlights on rough surfaces.',
    [40, 6, 240], { shape: Shape.Flat, aspect: 0.4, hardness: 0.8, spacing: 0.04, coverage: 0.75, thick: 0.25, bristle: 1, streaks: 1.8, gaps: 0.2, pick: 0.03, run: 0.02, displace: 0.7, ridge: 0, grain: 1, contact: 0.42, gloss: 0.25, taperIn: 0.3, taperOut: 0.8, taperW: 0.15, minSizeP: 0.7, level: 0 }),
  wash: b('wash', 'Watercolour wash', 'watercolor',
    'Large soft watercolour mop: transparent washes that flow, bleed wet-in-wet, granulate and dry with darker edges. Layer washes for glazes.',
    [120, 20, 600], { kind: 'water', shape: Shape.Round, hardness: 0.92, spacing: 0.08, coverage: 0.9, thick: 0, displace: 0, bristle: 0.12, pick: 0, run: 0.004, water: 1.0, conc: 0.85, evap: 0.22, gran: 0.6, gloss: 0, wet: 0, taperIn: 0.3, taperOut: 0.5, minSizeP: 0.6 }),
  watercolor_round: b('watercolor_round', 'Watercolour round', 'watercolor',
    'Pointed watercolour brush: transparent detail strokes with crisp, darkened edges; dries quickly.',
    [22, 2, 120], { kind: 'water', shape: Shape.Round, hardness: 0.9, spacing: 0.07, coverage: 0.9, thick: 0, displace: 0, bristle: 0.2, pick: 0, run: 0.006, water: 0.55, conc: 1.0, evap: 0.4, gran: 0.4, gloss: 0, wet: 0, taperIn: 1.0, taperOut: 2.0, minSizeP: 0.2, sizeP: 1.0 }),
  ink: b('ink', 'Ink pen', 'ink',
    'Ink liner / brush pen: crisp dense line, width tapers with pressure and at the ends. Dries instantly.',
    [4, 0.75, 40], { kind: 'direct', shape: Shape.Round, hardness: 0.96, spacing: 0.08, coverage: 0.995, thick: 1.1, displace: 0.25, bristle: 0, ragged: 0, pick: 0, run: 0, scrape: 0, ridge: 0, contact: 1, gloss: 0.15, wet: 0, taperIn: 2.5, taperOut: 4, minSizeP: 0.15, sizeP: 1.2, flowP: 0.4, lift: 0 }),
  charcoal: b('charcoal', 'Charcoal', 'dry',
    'Charcoal / pencil: grainy dry marks that catch the surface tooth; press harder for darker, fuller marks. Smudge it with the blender.',
    [10, 1, 80], { kind: 'direct', shape: Shape.Round, aspect: 0.8, hardness: 0.45, spacing: 0.09, coverage: 0.55, thick: 0.12, displace: 0.15, bristle: 0.25, streaks: 2.5, pick: 0, run: 0, scrape: 0, ridge: 0, grain: 1, contact: 0.55, gloss: 0, wet: 0.5, taperIn: 0.4, taperOut: 0.8, minSizeP: 0.55, sizeP: 0.6, flowP: 1.4, lift: 0.3 }),
  airbrush: b('airbrush', 'Airbrush', 'oil',
    'Airbrush / soft spray: smooth gradients and glows with no texture; build up gradually.',
    [80, 6, 600], { kind: 'direct', shape: Shape.Soft, hardness: 0, spacing: 0.07, coverage: 0.45, thick: 0.2, displace: 0.45, bristle: 0, ragged: 0, pick: 0, run: 0, scrape: 0, ridge: 0, contact: 1, gloss: 0.1, wet: 0, taperIn: 0, taperOut: 0, minSizeP: 0.8, sizeP: 0.5, flowP: 1.2, lift: 0 }),
  blender: b('blender', 'Blender', 'none',
    'Clean soft blending brush: adds no paint, smears wet paint (and charcoal) along the stroke and softens it sideways; fades out at both ends. Has no effect on dry paint.',
    [36, 4, 240], { shape: Shape.Round, hardness: 0.2, spacing: 0.04, coverage: 0.85, thick: 0, displace: 0.55, wetOnly: 1, bristle: 0.12, streaks: 1.2, pick: 1.4, run: 1.2, clump: 0.2, scrape: 0, ridge: 0.05, ragged: 0.04, taperIn: 0.9, taperOut: 1.2, taperW: 0.25, fade: 1, minSizeP: 0.6, jitter: 0, unmix: 0.3 }),
};

export const BRUSH_IDS = Object.keys(BRUSHES) as BrushId[];
export const BRUSH_INFO: BrushInfo[] = BRUSH_IDS.map((id) => BRUSHES[id].info);

/** Defaults for brushes defined outside this file (imported brush packs). */
export const BRUSH_BASE: Readonly<Omit<BrushParams, 'info'>> = base;

/** Add (or replace) a brush at runtime. Imported ids are plain strings typed as BrushId. */
export function registerBrush(params: BrushParams) {
  const id = params.info.id;
  const known = id in BRUSHES;
  (BRUSHES as Record<string, BrushParams>)[id] = params;
  if (known) {
    const i = BRUSH_INFO.findIndex((b) => b.id === id);
    if (i >= 0) BRUSH_INFO[i] = params.info;
  } else {
    BRUSH_IDS.push(id);
    BRUSH_INFO.push(params.info);
  }
}
