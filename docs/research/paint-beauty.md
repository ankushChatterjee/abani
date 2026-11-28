# Making the paint more beautiful

What makes the current output look digital, and the changes most likely to fix it, in priority order.
Based on the gallery (`docs/gallery/*.jpg`), the brush sheet (`docs/review/sheet-v1.jpg`) and the engine
source as of 2026-11-28. Everything below is a **[design]** recommendation unless a source is cited; all
numbers need tuning by eye against the brush sheet.

---

## 1. What reads as "fake" in the current images

| Symptom (where you see it) | Cause in the engine |
|---|---|
| **Every stroke has the same combed streak pattern** (dusk sky: identical horizontal hairlines from edge to edge; Anand portrait: swirly "worm" texture everywhere) | The bristle profile is one 1D noise texture indexed by across-position and stroke distance (`paintpass.ts:93-97`). Bristles are perfectly parallel to the stroke and never wander, splay, or change with load. Same frequency at every brush size. |
| **Plastic / embossed look, dark outlines around strokes** (Anand oil study most of all) | Relief is strong and uniform: `relief = 1.3` (`display.ts:98`), shade range 0.55–1.45 (`display.ts:48`), cavity darkening on every concavity (`display.ts:49`). Every stroke edge becomes a lit ridge + dark valley, like an emboss filter. Real oil paintings photographed under gallery light show relief mostly as *specular glints*, not as diffuse shading. |
| **Colour inside a stroke is uniform; wet-in-wet blends are smooth gradients** | Mixing is per-pixel addition of KM amounts, so two wet colours average perfectly. Real brushed paint mixes *incompletely*: streaks of each colour survive (marbling). The 64-bristle reservoir exists, but bristle colour variation is damped (`uBristle * mix(0.08, 0.28, …)`, `paintpass.ts:97`). |
| **Everything is opaque on the first pass; the ground never shows** | Oil hiding power `H = 30` (`pigment.ts:30`) with `coverage 0.93`, `thick 1.2` covers in one pass. No transparent pigments in oil, so no glazing glow, no warm ground peeking between strokes — two of the biggest sources of "life" in real paintings. |
| **Every colour behaves the same** | Paints are derived from sRGB with `S ∝ Y` and one tint heuristic. Real pigments differ in transparency, tinting strength and how they shift with white (ultramarine + white stays clean; burnt sienna + white goes pink-grey; phthalo dominates). That "personality" is most of why real palettes look harmonious. |
| **Stroke ends and edges look stamped** (sun reflection blocks in dusk; flat-brush rectangles) | Taper only narrows/thins; it does not break up. A real brush that runs dry or lifts off leaves dry-brush skips, a dragged tail, and a slightly lifted edge ridge. |
| **Soft edges look like airbrush** (dusk clouds) | Blur comes from a soft footprint or the blender, which is a smooth Gaussian falloff. Painted soft edges are *broken* — scumbled, feathered with visible bristle marks. |

## 2. Recommendations, by impact per effort

### P1 — Calm the relief lighting (small, high impact)

The fastest win. The Anand oil study would read far more like a painting with half the diffuse relief.

- Cut diffuse slope shading by ~50–60% (`0.9 → ~0.4`, clamp `0.8–1.2`) and keep relief mostly in the **specular**.
- Remove or heavily reduce cavity darkening at stroke edges (`cav` max `0.08 → 0.02`); it is what draws the dark outlines.
- Specular: make it ridge-driven (high curvature / thick paint), broader lobe for dry paint, sharp for wet. Real dry oil has a soft satin sheen; varnished paintings have small bright glints on ridges only.
- Add an **ambient occlusion at the scale of the impasto** (blur height at ~8–16 px, darken where local height is below it) instead of per-pixel cavity. Soft, not etched.
- Add a "**varnish / view**" switch: a dry painting rendered with a uniform glossy varnish (deeper, more saturated darks — see P3 Saunderson) vs. a matte "studio light" view. `save_artwork` uses varnished.

### P2 — Living bristles (medium effort, highest impact on texture)

Krita's bristle engine and Rebelle both get their character from bristles that are not a static texture
([Krita bristle engine](https://docs.krita.org/reference_manual/brushes/brush_engines/bristle_engine.html), already cited in `paint-simulation.md`).

- **Per-stroke bristle set**: random seed per stroke picks bristle widths, spacing jitter and which bristles are "stray" (a few bristles 5–15% outside the footprint). Different strokes must not share a pattern.
- **Splay with pressure and curvature**: bristle offsets grow with pressure, and on curves the outer bristles lag (draw each bristle's lateral offset as a low-frequency noise of stroke distance, amplitude ∝ pressure). Breaks the perfectly parallel comb.
- **Load-dependent breakup**: as reservoir load drops, bristles drop out individually (per-bristle load already exists in the scan — use it directly as per-bristle coverage instead of the averaged `flowL`). Gives natural dry-brush tails and scumbled ends.
- **Streak scale ≠ texture scale**: streak count should scale with brush width but streak *contrast* should fall with load (full brush = smooth, depleted = streaky). Today contrast is a constant per brush.
- **Profile from real scans** (RealBrush lesson, `paint-simulation.md` A1): a handful of scanned single-stroke textures (own photos, so no licence issues) as profile sources rather than pure noise.

### P3 — Pigment personality and a real palette (medium effort, big colour payoff)

- **Named pigment presets** the agent can use (`"ultramarine"`, `"burnt_sienna"`, `"cad_yellow"`, `"titanium_white"`, `"phthalo_blue"`, `"alizarin"`, `"yellow_ochre"`, `"ivory_black"` …), each with its own **H (scattering / opacity)** and **tint strength**, not one `HIDING.oil` for all. Transparent pigments (ultramarine, alizarin, phthalos, transparent oxides) ≈ H 3–8; earths ≈ 15–25; cadmiums / white ≈ 40–60. Hex colours keep working as "convenience mixes".
- **Spectral shapes**: where possible fit 8-band K/S from measured data instead of the sRGB basis decomposition. The research doc noted RIT data needs permission; open alternatives worth checking for licence: the [Bath paint-mixture spectra (CC BY 4.0)](https://researchdata.bath.ac.uk/183/), the [Cornell paint reflectance data](https://w1.graphics.cornell.edu/pubs/2006/BGM06.pdf), [INFRA-ART W&N watercolour/gouache spectra](https://blog.infraart.inoe.ro/2025/10/22/infra-art-spectral-data-collections-watercolors) (licence unstated), [Zenodo oil paint library](https://zenodo.org/records/13359559). Even 10–12 well-fit pigments give mixtures that "feel right" in a way sRGB-derived paints can't.
- **Saunderson surface correction** (already flagged as optional in `color-mixing.md` §1.5): `R_obs = k1 + (1-k1)(1-k2)R / (1 - k2 R)`. With a gloss-dependent `k1` it makes wet/varnished darks deep and rich and dry/matte darks slightly hazy — exactly the wet-vs-dry difference painters see. Cheap: one line in the display shader. See also [Lu et al., RealPigment](https://gfx.cs.princeton.edu/pubs/Lu_2014_RPC/realpig.pdf).
- **Soft gamut clip in OKLab** instead of hard clamp (open item in `color-mixing.md` §7.10): saturated mixes currently clip flat.

### P4 — Incomplete mixing (medium effort)

- When the brush picks up wet paint, keep it **per bristle** and deposit it per bristle without re-averaging (the scan already has 64 bristles; let colour variation through at full strength rather than the 8–28% damping at `paintpass.ts:97`). Two-colour pickups then leave streaks of both colours that blend gradually over the stroke length — marbling.
- Pickup **from the snapshot only at stroke start** for most brushes (Chu et al., already the design) so a stroke over wet paint drags a *streak* of the under colour rather than smoothly tinting.
- Add a per-brush `mixing` parameter (knife: low = marbled; filbert/blender: high = smooth).

### P5 — Let the ground and under-layers breathe (small)

- Lower first-pass coverage for thin, low-pressure strokes (coverage ∝ pressure·load, minimum ~0.5) so **toned grounds and under-painting show through** at stroke edges and between bristles.
- With P3 transparent pigments, glazes over dry paint become luminous instead of filmy.
- Encourage a toned ground by default (`paint-from-reference` already uses `#857c70`); offer `new_canvas` grounds like "burnt sienna imprimatura" and "grey".

### P6 — Painted edges (small–medium)

- **Lost-and-found edges**: modulate footprint edge softness along the stroke with low-frequency noise so an edge goes crisp→soft→crisp.
- **Lift-off**: at the end of a stroke, a short drag tail plus a small paint ridge where the brush lifted (ArtRage/Rebelle-style).
- **Scumble-soft instead of Gaussian-soft**: replace the airbrush-like falloff for oil brushes with dry-brush breakup in the falloff zone (coverage threshold against tooth+bristle noise), so soft edges stay textured.

### P7 — Subtle film-level variation (small)

- Very low-frequency (≈100–300 px) variation of film thickness and pigment concentration (±3–5%) baked per stroke, imitating uneven loading. Kills the "vector fill" flatness in big passages like the dusk sky.
- Slight pigment flocculation/granulation for earth pigments in oil too (not just watercolour), at small amplitude.

## 3. Outside the engine: how strokes are chosen

Part of the "filter" look in `anand-study-in-oil.jpg` comes from `examples/paint-from-reference.mjs`: many small strokes of similar size, all following the gradient, everywhere. Painterly results come from **economy**: big flat planes, few decisive strokes in focal areas, unresolved edges elsewhere. Worth trying: (a) quantise to 5–7 values and a limited palette before stroking; (b) cap stroke count per layer and grow minimum stroke length; (c) leave areas outside the focus at the coarse layer. The MCP instructions could also nudge agents toward a limited palette and value-first painting.

## 4. How to evaluate

- Extend `scripts/dev/brush-sheet.mjs` with: two-colour wet drag (marbling), glaze of transparent over opaque, toned ground with thin scrub, long stroke to dry-out, big-sky passage. Render before/after for each P-step.
- Keep a small folder of photographed real swatches (own photos) next to the sheet for side-by-side.
- Check every change at three zooms: full canvas, 1:1, and the 1024 px `view_canvas` JPEG the agent sees — relief that looks good at 1:1 can turn to noise downscaled.

## 5. Suggested order

1. **P1** relief calming + Saunderson (a day; immediately visible on existing paintings since display re-renders from the film).
2. **P2** living bristles + load-based breakup.
3. **P3** named pigments with per-pigment H/tint.
4. **P4/P5** incomplete mixing and thinner first passes.
5. **P6/P7** edges and film variation.
6. Rework `paint-from-reference` for economy.

## Sources

- Escape Motions on digital impasto in Rebelle: https://www.escapemotions.com/blog/impasto-trends-2026 , https://www.escapemotions.com/blog/rebelle-master-series-embracing-texture-and-energy-like-nikolai-fechin
- Lu et al., "RealPigment" (2014): https://gfx.cs.princeton.edu/pubs/Lu_2014_RPC/realpig.pdf
- Sochorová & Jamriška, Mixbox (2021): https://dcgi.fel.cvut.cz/wp-content/wpallimport-dist/publications/pdf/publications-2021-sochorova-tog-pigments-paper.pdf
- Gloss/colour/topography scanning of paintings: https://arxiv.org/pdf/1910.10836
- Spectral data candidates: https://researchdata.bath.ac.uk/183/ , https://w1.graphics.cornell.edu/pubs/2006/BGM06.pdf , https://blog.infraart.inoe.ro/2025/10/22/infra-art-spectral-data-collections-watercolors , https://zenodo.org/records/13359559
- Earlier repo research: `docs/research/paint-simulation.md`, `docs/research/color-mixing.md`
