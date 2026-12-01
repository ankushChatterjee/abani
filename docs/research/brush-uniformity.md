# More uniform, more beautiful brushes (with Mixbox)

2026-11-30. Follows `paint-beauty.md`. **Built:** L, R, A, D, H, P, M, X. S and E were dropped (the result is marginally calmer
without them), C and K rejected. `docs/review/brush-uniformity.jpg` is the engine before and after, same seeded strokes.

Uniform should mean **even film, coherent bristles, gradual colour**, not "no texture". Remove texture that comes
from the algorithm (dabs, seams, noise); keep texture that comes from paint (broad ridges, streaks as the brush
empties, dry-brush breakup, knife slabs).

## What makes paintings look uneven now

1. **Zipper edges and grain.** Bristle noise is sampled at each *dab's* arc position, so overlapping dabs disagree
   about the same pixel. The ragged edge is worse: it is indexed by angle inside the dab.
2. **Corduroy.** Wet paint never flows. Every 2-4 px groove survives and is lit at full strength.
3. **Colour snaps.** About 9% of the old wet paint stays under one stroke. Mixbox models tinting strength, so 9% blue
   turns yellow green at once, before the brush has picked anything up.
4. **Pink and cyan fringes.** A soft edge over *dry* paint is stored as a pigment mixture, and Mixbox tints are vivid
   (brown into cream goes through rose). Dry paint cannot mix; a thin edge over it is only partial coverage.
5. **The blender cannot soften along a border.** Each bristle drags in its own lane with no sideways exchange.

## Techniques tested

Luminance noise (std of L*) in flat areas. Each cell is fine (<1.5 px) / mid (1.5-6 px).
Lower fine = calmer surface. These two bands do not measure edges, hue or mixing; judge those on the sheet.

| | Technique | Wall | Table | Dusk sky | Verdict |
|---|---|---|---|---|---|
| - | now | 1.56/1.38 | 1.87/1.67 | 0.83/0.72 | |
| L | Levelling, 8 steps | 0.86/1.33 | 1.35/1.64 | 0.59/0.69 | **adopt** |
| R | Gentler relief lighting | 1.08/1.19 | 1.09/1.18 | 0.63/0.55 | **adopt** |
| A | Stroke-space bristles | 1.68/1.41 | 1.95/1.74 | 0.88/0.76 | **adopt**, removes zipper edges |
| D | Full displacement, more pickup | 1.49/1.52 | 1.80/1.89 | 0.75/0.70 | **adopt**, gradual mixing |
| H | Crisp over dry, soft into wet | 1.57/1.38 | 1.87/1.67 | 0.84/0.72 | **adopt**, needs better antialiasing |
| P | Variation as tint strength | 1.56/1.38 | 1.86/1.60 | 0.84/0.74 | adopt, subtle |
| S | Streaks only as the brush empties | 1.57/1.40 | 1.88/1.70 | 0.83/0.72 | little effect alone |
| E | Broken (bristly) soft edge | 1.59/1.42 | 1.92/1.75 | 0.85/0.73 | subtle |
| M, X | Mop: sideways bristle exchange | not comparable | | | **adopt**, round ends still scallop |
| C | Film thickness ceiling | 2.48/1.66 | 2.86/2.08 | 1.21/1.04 | **reject**, etches grooves |
| K | Knit fresh height into wet height | 1.63/1.52 | 2.05/1.98 | 0.88/0.82 | **reject** |
| | **A S E H L R P D M X** (10 steps) | **0.82/1.33** | **0.93/1.34** | **0.44/0.59** | fine noise -47/-50/-47% |
| | same without R | 0.99/1.55 | 1.47/2.02 | 0.56/0.76 | most of the fine gain is the paint, not the lighting |

Built engine, same areas: 0.77/1.27, 0.91/1.28, 0.46/0.56 (fine noise -51/-51/-45%). The table above is the prototype.
`--bench` at 2048x1536, three runs: p50 3.2/2.8/2.4 ms before, 3.1/2.5/2.5 after; p95 7.2/5.9/5.0 and 7.3/5.6/5.7.

### How each one is built

- **L, levelling** (`PaintPass.level`). After an oil stroke, ten steps of `d -= 0.0135 * level * mobility * lap(lap(d))`.
  Orchard: levelling time goes as wavelength^4 / thickness^3; mobility here is wetness * `smoothstep(0.1, 0.8, d)`, not d^3.
  Drawn only under the stroke (a ribbon, inside the tiles undo saved), ping-ponging F3 with the pickup snapshot. Per brush `level`:
  knife 0.4, dry brush 0.
- **R.** Slope gain 0.9 -> 0.5, shade clamp 0.55-1.45 -> 0.78-1.28, cavity 0.08 -> 0.025. Display only.
- **A.** `vArc` is the pixel's own arc position; all bristle noise and the edge raggedness use it.
- **D.** `COVERS` on round, flat, filbert: coverage 0.975, displace 1, pick 0.12. On its own this broke glazes: a 0.6 pass
  removed more film than it laid and the ground showed through. `displaceFor` now leaves about 1 - opacity of the old film.
- **H.** The footprint's soft rim shrinks to a 2.5 px antialiased one over dry paint (oil brushes only).
- **P.** `varyPaint` changes tint strength and warm/cool balance in the pigment concentrations, mass unchanged.
- **M, X.** Blender: soft low-contrast tip that deposits a Gaussian of neighbouring bristles and fades to nothing at its ends (`fade`).

Checks: `node scripts/dev/compare-mixing.mjs OUT --check` (undo restores the film exactly for every oil brush and the blender;
animated playback gives the same film as instant).

## Not built, worth doing next

- **Separate dry layer** (IMPaSTo: one wet layer over dry layers). The real cure for 4: stroke *ends* still blush pink in
  the new engine because thin flow, not only edge softness, mixes with dry paint. Same change gives true optical glazes.
- **Ridge-only specular** and soft occlusion at impasto scale: the paint feel lost by R comes back as glints.
- **Load-driven tails**: let levelling weaken with load so knife and fully loaded strokes keep crisp ridges.
- **Painter side**: neighbouring strokes share a lean; two or three values per plane; mop across a border, not along it.
  Edges lost in shadow and found at the focus. No engine change removes basketweave from random stroke angles.

## Limits

- Scenes: a scripted still life, `examples/dusk-lake.mjs`, the mixing scenes and the brush sheet. No fresh agent painting.
- Seams where a wet stroke crosses an old ridge are softer but still visible.
- The level step lands when a stroke ends, so at slow playback fine grooves soften at that moment.
- Numbers were tuned by eye on these scenes.

## Sources

- Levelling: Orchard (1963) via https://www.stevenabbott.co.uk/practical-coatings/levelling.php and https://wernerblank.com/equat/leveling2a.htm
- Wet and dry layers: https://gamma.cs.unc.edu/IMPASTO ; pickup from a snapshot: Chu et al. 2010 (both as summarised in
  `paint-simulation.md`; the papers were not re-read here)
- Per-dab flow against whole-stroke opacity: https://docs.krita.org/en/reference_manual/brushes/brush_settings/opacity_and_flow.html
  (already covered by this engine's coverage-per-pass maths)
- Softening selectively: https://the-atelier-of-figurative-arts.kit.com/posts/when-to-blend-and-when-to-leave-it-alone-the-atelier-newsletter
