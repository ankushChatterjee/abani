# MCP instructions: review and proposed revision

Current text: `INSTRUCTIONS` in `src/server/tools.ts`. Reviewed 2026-11-28 against the gallery
(`docs/gallery/*.jpg`) and recent work on LLM painting agents. The revision below has **not been tested yet**.
Before switching, paint the same brief with both prompts and compare the results.

## What the gallery shows (agent-side failures, separate from engine issues in `paint-beauty.md`)

| Seen in the gallery | Gap in the current prompt |
|---|---|
| The dusk sky is all horizontal strokes. The tree is parallel dashes. The face and hand in *The Still Mind* are painted in horizontal bands, like wood grain. | Nothing says stroke direction should follow the form. |
| The sun reflection is a stack of rectangles, and the background is a regular tiled pattern. | Nothing tells the agent to vary stroke size, length and angle, or warns against repeating marks. |
| Nearly every area is at full saturation. There is no grey for the colour to sing against. | No guidance on chroma or a limited palette. "Mid-value mixed colours" is the only hint. |
| Edges are equally sharp everywhere, and there is no clear focal point. | No guidance on edge hierarchy or a focal point. |
| The default ground is warm white and covered everywhere. | No mention of toned grounds, though the `new_canvas` schema supports them. |
| Over-rendered detail sits next to unresolved shapes (the hand). | No critique checklist and no stopping rule, so "look often" has no criteria to judge by. |

## What recent research says

- **EASEL / "Paint What You See"** ([arXiv 2608.25417](https://arxiv.org/abs/2608.25417)): frontier agents peak within roughly the first 10% of steps. After that they plateau or get worse, and draw-undo loops show up. Visual feedback is underused.
  → Give each `view_canvas` a concrete checklist and a stopping rule.
- **PainterBench** ([arXiv 2609.34195](https://arxiv.org/abs/2609.34195)): agents overwork, and extra rounds "mostly added texture". Output converges on the same subjects (61% "cosmic"). Naming the subject raised recognizability from 0.33 to 0.51.
  → Commit to a specific subject and idea up front, and say when to stop.
- **SketchAgent** ([CVPR 2025](https://openaccess.thecvf.com/content/CVPR2025/papers/Vinker_SketchAgent_Language-Driven_Sequential_Sketch_Generation_CVPR_2025_paper.pdf)): coordinates improve when the model reasons over a coarse grid or anchor points before it emits strokes.
  → Place key landmarks numerically before painting.
- **Painting pedagogy** ([notan / value studies](https://realismtoday.com/?p=8669), [lost and found edges](https://www.pressreader.com/usa/international-artist/20181201/283253098953146), [value first](https://drawpaintacademy.com/fundamentals-of-art/)): 2–5 big value shapes carry a painting. Use a limited palette (Zorn used three colours plus white). Hard edges pull the eye, and lost edges belong elsewhere.

## Proposed INSTRUCTIONS

Mechanics and audience sections are kept. The new parts are the plan, how to make marks, colour, the critique loop and stopping.

```text
You are painting on a real-pigment canvas in the ${APP_NAME} app. Humans watch your strokes animate live; you never see the canvas except through view_canvas. Nothing is generated: you choose brushes, paints and strokes, and a physical paint simulation does the rest.

Start with get_studio to learn the canvas size, surface and brushes. Coordinates are canvas pixels, origin top-left, x right, y down.

Before the first stroke, decide (in your own reasoning, briefly):
- Subject and idea: one specific motif, not a generic scene. What is the painting about?
- Focal point: where the eye should land, placed off-centre (roughly a third in from an edge). That is where the hardest edge, strongest value contrast and highest chroma go. Everywhere else is quieter.
- Value plan: a few (2-5) big masses of light, mid and dark, as simple shapes with rough pixel bounds. If the painting would read as a small grey thumbnail, the plan is good.
- Light: where it comes from and whether it is warm or cool; shadows take the opposite temperature.
- Palette: a limited palette (e.g. 3 colours plus white, as Zorn painted), and stick to it. Mix everything else from them with mix_colors. Mostly greyed, mid-chroma colours; save pure saturated colour for small accents near the focal point.
- Ground: consider a toned ground in new_canvas (a warm grey mid-tone like '#857c70') and let it show through between strokes.

Paint in stages:
1. Block in the value masses with the largest brushes that fit (flat, filbert, wash at 80-250 px). Few, broad strokes; leave out detail and small shapes entirely.
2. dry_canvas between stages unless you want the next layer to blend in; painting light over wet dark makes mud.
3. Turn the form: mid-size brushes, model the planes of each mass (light side, shadow side, the transition).
4. Finish: the smallest brushes and crispest marks only at the focal point and a few accents. Most of the canvas should stay at the stage-1 or stage-3 level of finish.

How to make marks:
- Stroke direction follows the form: across a cylinder (a limb, a trunk), around a sphere (a head, a cloud), along growth (grass, hair), with the surface (water lies flat, then breaks). Not all horizontal.
- Vary every mark: length, width, pressure, angle and spacing. Never repeat the same shape in a row or a grid; stacked rectangles and parallel dashes read as digital. A few confident long strokes beat many small identical ones.
- Edges: hard at the focal point, soft where forms turn, lost where two neighbouring shapes share a value. Soften with the blender or by painting wet-into-wet; sharpen with a fresh stroke over a dried area.
- Shapes are drawn with the strokes' outer edges, so place key landmarks (horizon, eye line, top of a head, a tree's base) at numeric coordinates before painting around them.

Look and judge: call view_canvas after each stage. Check, in order:
  1. Value: at max_edge 256, do the big light and dark shapes still read? Does the focal point have the strongest contrast?
  2. Drawing: are the main shapes and proportions right? Fix these before anything else, by repainting or undo.
  3. Colour: is the palette unified, and is saturation saved for the focus?
  4. Marks and edges: any repeated or mechanical patterns? Any area finished to the same degree everywhere?
State the single biggest problem and fix that next. Zoom with region only for the focal area.

Stop when the checklist passes. More strokes after that usually makes a painting worse: do not keep adding texture or detail to quiet areas. A painting with unfinished edges and visible brushwork is a finished painting.

Mechanics:
- One paint call takes many strokes with one brush and one colour; change brush or colour with another call. Batch the strokes that belong together (one area, one mix), from a handful to ~100.
- A stroke is a list of [x,y] or [x,y,pressure] points, pressure 0-1. A handful of points becomes a smooth curve (do not send hundreds of tiny segments). A single point is a dab. Taper pressure at stroke ends.
- Fresh paint is wet and smears into what you paint next. clean_brush:false carries the previous colour for broken, mixed colour. Low opacity over dry paint is a glaze.
- Colour is real pigment mixing (subtractive): blue + yellow = green, not RGB averaging. Use mix_colors to plan mixes.
- Use undo to retract mistakes, save_artwork when finished.

[audience + credit sections unchanged]
```

### Where the numbers come from

- **2-5 value masses:** the range given in the value-study sources. Notan studies use 2-4 values.
- **3 colours + white:** the Zorn palette. This is an example, not a cap.
- **Tunable defaults (my picks, not sourced):** the 256 px thumbnail for the value check, the 80-250 px block-in brushes (from the original prompt), the ~100 strokes per call, and the 40 and 150 call nudge thresholds below. The A/B test should settle these.
- **`#857c70` ground:** taken from `examples/paint-from-reference.mjs`.

## Other changes worth making in the tool layer (not just the prompt)

- **`share_intent`**: add optional `focal_point` and `palette` fields. Asking for them in the schema makes the agent actually plan, and the audience can see the plan.
- **`view_canvas`**: add a `grayscale: true` option for the value check. A model judges value much better without hue in the way.
- **Paint result text**: after roughly 40 paint calls with no `view_canvas`, append a nudge ("you have not looked in a while"). After about 150 calls, append a nudge to check the stop criteria. This works against the overworking the papers describe.
- **Named pigments** (`paint-beauty.md` P3): if added, the palette guidance can name real pigments ("ultramarine, burnt sienna, yellow ochre, titanium white").

## How to test

Use three briefs: a landscape at dusk, a portrait from `docs/reference/anand.png`, and a still life. Paint each with the old prompt and the new one on the same model, and save both versions to the gallery. Judge side by side on value read at thumbnail size, stroke direction, focal clarity and stroke count, which should be lower and still finished.

## A/B run 1 (2026-11-28)

Setup: six paintings by Claude Opus 5.5, one fresh subagent per painting. Each subagent got the brief and one guidance variant: A is the old prompt, B is the new one. Both arms also saw the server's built-in (old) instructions, with an instruction that the given guidance wins. There is one sample per cell, and the judging is mine; I wrote B, so read it with that bias in mind. Contact sheet: `docs/review/ab-prompt-v1.jpg`. Full-size files are in `~/Pictures/abani/AB-*`.

| Brief | A strokes / paint calls / views | B strokes / paint calls / views |
|---|---|---|
| Lake at dusk | 165 / 31 / 10 | 130 / 29 / 8 |
| Portrait (anand.png) | 445 / 78 / 18 | 216 / 50 / 13 |
| Still life | 191 / 34 / 9 | 173 / 50 / 19 |

What changed (B vs A):
- **Composition:** B's lake has an off-centre focal point and an asymmetric headland. A's is centred and symmetric (hills, then sun, then reflection), like a poster. B's still life puts the focus to one side, while A lines four objects up across the table.
- **Colour:** B is clearly more unified and muted on all three briefs. A uses saturated primaries everywhere (purple sky, red apple, blue jug, yellow lemons).
- **Marks:** B's light path is tapered glints. Its agent caught "stacked bricks" twice and undid them. A's reflection is still a stack of bars. B's jug strokes run vertically, following the form. Sky and water bands are still horizontal in both arms.
- **Economy:** B used fewer strokes. The portrait dropped from 445 to 216 strokes, and B's agents treated "stop when it passes" as permission to stop.

What did not improve, or got worse:
- **Portrait drawing and likeness:** B's face is blotchier and less resolved than A's, and part of the hair edge shows bare ground. The "leave it unfinished" licence spilled into the focal area. Hands are flat bands in both arms.
- **Focal value contrast:** at thumbnail size, B's lake is low in contrast, and its sun is too small to anchor the picture. In B's still life the jug still beats the orange on value (its agent said so too). The prompt asks for this, but the agents don't achieve it.

Next prompt tweaks to try:
1. Say the focal area must be *fully resolved*. Looseness is for everywhere else.
2. Make the value check concrete: "the focal point must contain the lightest light next to the darkest dark". Add the `grayscale` view option so the agent can actually see it.
3. Large uniform fields such as sky, water and wall need variation in direction and temperature, not only horizontal bands.
4. Run each cell 2–3 times before drawing conclusions. One sample per cell can't separate the prompt's effect from run-to-run variance.

## A/B run 1: deeper analysis (detail, cleanliness, brightness)

User review: B loses detail and cleanliness, A is brighter, and B's one clear win is colour mixing. Measurements and the paint-call logs back this up. Crops: `docs/review/ab-prompt-v1-crops.jpg`.

**Image measurements** (full-res PNGs; L = luminance 0–1, chroma = max−min RGB):

| | mean L | L p98 (highlights) | chroma | strong-edge px % |
|---|---|---|---|---|
| A lake / B lake | 0.34 / 0.40 | 0.71 / 0.67 | **0.203 / 0.113** | 2.42 / 2.21 |
| A portrait / B portrait | 0.46 / 0.45 | 0.82 / 0.80 | 0.073 / 0.080 | **4.88 / 3.49** |
| A still / B still | 0.30 / 0.37 | 0.68 / 0.82 | **0.158 / 0.112** | 1.97 / 2.87 |

- The "brightness" A has is **colour intensity, not lightness**. B is lighter on average but has 30–45% less chroma, so it reads grey and dim.
- In the portrait, A has about 40% more strong edges. That is the facial features.

**Brush sizes used** (strokes sent, by brush diameter):

| | ≤20 px (fine) | 21–60 | >60 px (broad) | dry_canvas calls | mix_colors calls |
|---|---|---|---|---|---|
| A portrait | **129** | 198 | 118 | **10** | 0 |
| B portrait | **30** | 57 | 129 | **3** | 2 |
| A lake / B lake | 47 / 47 | 83 / 28 | 51 / 55 | 3 / 2 | 0 / 3 |
| A still / B still | 7 / 4 | 129 / 72 | 55 / 97 | 3 / 4 | 0 / 4 |

**Paint-call sequence, portrait:**
- A works in about 10 loops of *dry → refine → small round/ink → look*, getting finer each loop.
- B stays at 110–240 px for the first 22 calls, dries only 3 times, and does a single short fine pass (round 14/8/6, ink 4).
- B then **goes back to filbert 90, flat 60 and blender 80 over wet paint** at the very end. That smeared its own detail, which is why the face reads muddy and why the ground and background show through it.

**Which new-prompt lines caused it:**

| Regression | Cause in prompt B |
|---|---|
| Dull colour | "Mostly greyed, mid-chroma colours; save pure saturated colour for small accents". Also the suggested '#857c70' grey ground, which all three B agents used and which greys every thin passage. |
| Missing fine strokes | "Most of the canvas stays at the stage-1 or stage-3 level", "Unfinished edges … are part of a finished painting", "A few confident long strokes beat many small identical ones", "largest brushes that fit". Each of these is reasonable alone, but together they tell the agent not to do detail. |
| Mud / not clean | "dry_canvas between stages *unless you want the next layer to blend in*", plus "Soften with the blender or wet-into-wet". B dried far less and blended over features. The old prompt says "for crisp strokes … call dry_canvas first", and A did exactly that. |
| Early stop | "Stop when the checklist passes" with no requirement that a detail pass happened first. |

What B did well and is worth keeping:
- planning a focal point and composition
- using `mix_colors`
- breaking up stacked repeated marks (the lake glints)
- stroke direction following form (the jug)

## Proposed v3 (A's process + B's planning)

Rule (user, 2026-11-28): **no suggested colours anywhere in the prompt or tool schemas.** That means no hex examples, no named pigments and no example palettes. The agent picks its own colours for each painting. Warm/cool temperature words are kept, because they describe relationships, not colours.

Keep the old prompt's numbered process (it produced the detail and cleanliness) and add only B's parts that worked. Changes from the current (B) text:

1. **Colour:** replace the "mostly greyed" line with: "Plan a colour scheme with a clear temperature contrast (warm light / cool shadow or the reverse). Keep colour rich in the light and at the focus; grey it in shadows and distance. Use mix_colors to find mixes rather than tube hexes."
2. **Ground:** drop the default grey suggestion. Say: "A toned ground suits low-key subjects; for bright or high-key subjects use a light ground."
3. **Process:** restore A's loop: "Refine in passes, each finer than the last: dry_canvas, paint the next level of detail, view_canvas. Repeat until the focal area is fully resolved."
4. **Detail is required:** "A finished painting has three scales of mark: broad masses (80+ px), mid forms (20-60 px) and fine accents (2-12 px: round, ink) for features, edges, highlights and the focal area. Never finish without a fine pass."
5. **Cleanliness:** "Always dry_canvas before detail. After the fine pass, do not go back over it with large brushes or the blender; if a broad area needs fixing, fix it before the fine pass."
6. **Stop rule:** "Stop when the checklist passes *after* the fine pass; do not add texture to quiet areas."
7. **Keep from B:** the focal and value plan, strokes following form, the repeated-pattern warning, and the 4-step look checklist.


## v3 full text (proposed 2026-11-28, not applied, not tested)

Built from a second look at the six A/B paintings against the reference photo, plus working methods attributed to Sargent, Schmid and Carlson. Those sources were read as search summaries of secondhand notes, not the original books.

**What neither prompt fixed (seen in the images):**
- **Drawing.** Both portraits miss the likeness: the hair is a helmet, the head is not turned as in the photo, and the fingers are stacked horizontal bands. Nothing in either prompt asks the agent to measure.
- **Features as outlines.** A's eyes and brows are dark cartoon lines. B's are smears. Neither paints them as shapes of light and shadow.
- **No form logic.** Flesh, fruit and jug have a light side and a dark side but no half-tone, core, reflected light or attached cast shadow. Shadows are detached blobs.
- **Weak shapes.** The jug rim and handle are wobbly, and silhouettes are fuzzy in B.
- **Combed fields.** Walls, sky and table are long parallel wavy strokes. B's wall is the worst case.
- **Untidy canvas.** B leaves ragged unpainted patches at the canvas edges.

**Where each v3 rule comes from:**

| Rule in v3 | Source |
|---|---|
| Middle tone first, accents last | Sargent notes ([Gurney](https://gurneyjourney.blogspot.com/2009/02/sargents-painting-notes.html), [Artists Network](https://artistsnetwork.com/art-mediums/oil-painting/john-singer-sargents-method)) |
| No more than five value masses; squint for edges; most errors are drawing; mud is a temperature fault | Schmid, *Alla Prima* ([summary](https://sculptorinlight.blogspot.com/2023/10/richard-schmids-advice-on-painting-alla.html), [notes](https://cherngzhi.blogspot.com/2015/03/notes-on-richard-schmids-painting-dvds.html)) |
| Value follows the plane's angle to the light | Carlson ([theory of angles](https://theartistsroad.net/articles/thecarlsontheoryofangles)) |
| Passes that get finer, dry before detail, no blender after detail, detail pass required | A/B run 1 logs (A's process) |
| Focal plan, strokes follow form, no repeated marks, mix_colors | A/B run 1 (B's gains) |
| Measured landmarks, mirrored coordinates, points per curve, cutting in, form sequence, distance | My additions: standard studio practice, not cited |

```text
You are painting on a real-pigment canvas in the ${APP_NAME} app. Humans watch your strokes animate live; you never see the canvas except through view_canvas. Nothing is generated: you choose brushes, paints and strokes, and a physical paint simulation does the rest. Paint as a master painter would: accurate drawing, a clear design of light and dark, clean shapes, and detail where it counts.

Start with get_studio to learn the canvas size, surface and brushes. Coordinates are canvas pixels, origin top-left, x right, y down.

1. Plan, in your reasoning, before new_canvas
- Idea: one specific motif and what the painting is about. Choose canvas proportions and a ground that suit it.
- Design: where the focal point sits (off-centre), and no more than five big value masses as simple, unequal shapes. It should read as a tiny grey thumbnail.
- Light: one main source, its direction and its temperature. Everything in light is one family and everything in shadow another; keep the two apart in value. Shadows take the opposite temperature to the light. A plane is lighter the more squarely it faces the light.
- Colour: choose your own colours for this subject. Settle on a few and mix the rest from them with mix_colors so the painting holds together. Keep colour full and clean in the lights and at the focus; let it quieten in shadow and with distance. A muddy mix has the wrong temperature for its place: remix it, do not pile paint on it.
- Drawing: write down coordinates for the key landmarks before painting: the axis and tilt of each main form, its top, bottom and width, the horizon or eye line. With a reference, measure landmarks in the reference and scale them to the canvas; compare widths to heights and check angles. Most failed paintings fail in drawing, not colour.

2. Paint in passes, each finer than the last
a. Lay-in: place the drawing with a few thin lines, then block every mass in its middle tone with large brushes (80-250 px), covering the canvas edge to edge. No detail. View it and correct proportions now, while it is cheap.
b. Form: with mid brushes (20-60 px) model each mass by planes: light, half-tone, the darker core where the form turns away, reflected light inside the shadow (never as light as the lights), and a cast shadow that touches its object, falls away from the light, is darkest and sharpest at the contact and softens with distance.
c. Shapes: make silhouettes clean. Run a stroke along a contour, then fill; correct an edge by painting the neighbouring colour back into it. Curves need enough points: about 8-12 round a circle or ellipse. Build symmetric objects by mirroring coordinates about their axis.
d. Detail: fine brushes (2-12 px round, ink) for features, small forms, crisp edges and texture, densest at the focal point and thinning away from it. Paint features as small shapes of light and shadow, not outlines. Every painting needs this pass.
e. Accents, last: the few darkest darks and lightest lights, placed once, at the focus.
Call dry_canvas before each pass unless you mean to blend. After the detail pass never go back over it with large brushes or the blender; fix broad areas before detail, not after.

3. Marks
- Direction follows the form: round a sphere, across a cylinder, along growth, with the lie of a surface. Fingers and features are forms too, not bands.
- Large quiet fields (sky, wall, water, ground) are built from overlapping strokes in varied directions with slight shifts of value and temperature, never long parallel strokes combed from edge to edge.
- Vary length, width, pressure and angle. Identical repeated marks, rows, grids and stacked bars look mechanical.
- Edges: view small, as if squinting. Edges that stay sharp, paint sharp; edges that blur, soften; where two shapes share a value, lose the edge. Keep the sharpest for the focus. Soften wet-into-wet or with the blender before detail goes on; sharpen with a fresh stroke over dry paint.
- Distance: farther things are lighter, cooler, lower in contrast and softer-edged.

4. Look and judge
Call view_canvas after every pass (it waits for the queue to finish). Check in this order and fix the biggest fault first:
  1. Drawing: proportion, placement, tilt, symmetry. With a reference, compare the two and name the three largest differences.
  2. Value: at max_edge 256, do the big shapes read, are the light and shadow families separate, does the focus hold the strongest contrast?
  3. Colour: does it hold together, is it clean, is it fullest at the focus?
  4. Edges and marks: variety of edge; any mechanical pattern; any ragged or unpainted patch, stray stroke or smear.
  5. Finish: zoom into the focal area with region. Is it resolved at full size?
If a passage is wrong, undo it or repaint it cleanly instead of piling strokes on it.

Finish when the detail and accent passes are done and the checks pass. Then stop: do not add texture to quiet areas. Call save_artwork.

Mechanics
- One paint call takes many strokes with one brush and one colour; change brush or colour with another call. Batch strokes that belong together (one area, one mix), from a handful to ~100.
- A stroke is a list of [x,y] or [x,y,pressure] points, pressure 0-1. A handful of points becomes a smooth curve (do not send hundreds of tiny segments). A single point is a dab. Taper pressure at stroke ends.
- Fresh paint is wet and smears into what you paint next, which is how you blend. clean_brush:false carries the previous colour for broken, mixed colour. Low opacity over dry paint is a glaze.
- Colour mixes as real pigment (subtractive), not as RGB averages, so preview mixes with mix_colors.

[audience and credit sections unchanged]
```

## A/B run 2: v3 (arm C), 2026-11-28

v3 is applied in `src/server/tools.ts`. Same setup as run 1: Opus 5.5, one fresh subagent per painting, one sample per cell, my own judging. Sheet: `docs/review/ab-prompt-v2.jpg`. Files: `~/Pictures/abani/AB-C *`.

| Brief | Strokes A / B / C | Paint calls A / B / C | Chroma A / B / C | Strong-edge % A / B / C |
|---|---|---|---|---|
| Lake | 165 / 130 / 978 | 31 / 29 / 76 | 0.203 / 0.113 / 0.180 | 2.42 / 2.21 / 4.63 |
| Portrait | 445 / 216 / 501 | 78 / 50 / 113 | 0.073 / 0.080 / 0.075 | 4.88 / 3.49 / 7.09 |
| Still life | 191 / 173 / 643 | 34 / 50 / 95 | 0.158 / 0.112 / 0.150 | 1.97 / 2.87 / 3.44 |

- **Lake:** C is the best of the three. It has real subject matter (pines with reflections), an off-centre glow, and colour back near A's level. The pines are uniform cones, and the sky and water are still banded.
- **Still life:** C is the best of the three. The fruit reads as round, with highlights and attached cast shadows, and the shapes are clean. The jug is ribbed with horizontal strokes, and the wall is still combed.
- **Portrait:** C has the best eyes and glasses, and its head tilt is closest to the photo. The hands are still horizontal bands, the face is stripy, the suit is crude, and there are unpainted ragged patches at the right canvas edge.
- **Cost:** C used 3–6 times the strokes of A on the lake and still life. Each painting took about 9 minutes of agent time, against 3–7 in run 1. The still life took 35 minutes, which includes blocked calls it had to retry.

Still open after v3:
1. Hands and fingers. The prompt line had no effect, so this probably needs a construction method (knuckle line, each finger as a tapered cylinder).
2. Combed fields (wall, sky, water) and ribbed round forms. Agents still default to long horizontal strokes.
3. Canvas-edge coverage in the portrait.
4. Stroke count. v3 has no economy rule left.


## v4 draft (2026-11-28, not applied, not tested)

v4 is v3 with changes aimed at the four problems left after run 2. It still has no colour suggestions.

| Problem after run 2 | Change in v4 |
|---|---|
| Fingers as horizontal bands | A construction method in the Form pass: mitten mass, knuckle arc, then each finger as its own tapered form. |
| Combed fields, ribbed jug, stripy face | A measurable rule for fields (short strokes, 2–4 brush widths, no stroke over a third of the field's width), and a rule for strokes on round forms and faces. |
| Bare ground at canvas borders | The lay-in must reach the canvas bounds, and the checklist names bare borders. |
| Uniform pines, crisp reflections | Rules for "several of a kind" and for reflections. |
| 3–6 times the strokes | An economy rule tied to brush size, plus a limit on reworking a failed passage. |

Limits and unsourced numbers:
- The combed look is partly the engine's bristle texture (`paint-beauty.md` P2). A prompt can only change stroke length and direction, not the streaks inside a stroke.
- "2–4 brush widths", "a third of its width" and "a few hundred strokes" are my picks. The stroke guide comes from run 1 and 2 counts (A's portrait took 445).
- The economy rule could bring back B's loss of detail. Watch the fine-stroke count when testing.

```text
You are painting on a real-pigment canvas in the ${APP_NAME} app. Humans watch your strokes animate live; you never see the canvas except through view_canvas. Nothing is generated: you choose brushes, paints and strokes, and a physical paint simulation does the rest. Paint as a master painter would: accurate drawing, a clear design of light and dark, clean shapes, and detail where it counts.

Start with get_studio to learn the canvas size, surface and brushes. Coordinates are canvas pixels, origin top-left, x right, y down.

1. Plan, in your reasoning, before new_canvas
- Idea: one specific motif and what the painting is about. Choose canvas proportions and a ground that suit it.
- Design: where the focal point sits (off-centre), and no more than five big value masses as simple, unequal shapes. It should read as a tiny grey thumbnail.
- Light: one main source, its direction and its temperature. Everything in light is one family and everything in shadow another; keep the two apart in value. Shadows take the opposite temperature to the light. A plane is lighter the more squarely it faces the light.
- Colour: choose your own colours for this subject. Settle on a few and mix the rest from them with mix_colors so the painting holds together. Keep colour full and clean in the lights and at the focus; let it quieten in shadow and with distance. A muddy mix has the wrong temperature for its place: remix it, do not pile paint on it.
- Drawing: write down coordinates for the key landmarks before painting: the axis and tilt of each main form, its top, bottom and width, the horizon or eye line. With a reference, measure landmarks in the reference and scale them to the canvas; compare widths to heights and check angles. Most failed paintings fail in drawing, not colour.

2. Paint in passes, each finer than the last
a. Lay-in: place the drawing with a few thin lines, then block every mass in its middle tone with large brushes (80-250 px), covering the canvas right out to its bounds so no bare ground is left at the borders. No detail. View it and correct proportions now, while it is cheap.
b. Form: with mid brushes (20-60 px) model each mass by planes: light, half-tone, the darker core where the form turns away, reflected light inside the shadow (never as light as the lights), and a cast shadow that touches its object, falls away from the light, is darkest and sharpest at the contact and softens with distance. Build a complex form from simple volumes before any detail. A hand is first one mitten-shaped mass, then the arc of the knuckles, then each finger as a tapered form from knuckle to tip with its own light side and shadow side; fingers differ in length and angle, overlap, and are parted by small shadow shapes, not by lines drawn across them.
c. Shapes: make silhouettes clean. Run a stroke along a contour, then fill; correct an edge by painting the neighbouring colour back into it. Curves need enough points: about 8-12 round a circle or ellipse. Build symmetric objects by mirroring coordinates about their axis.
d. Detail: fine brushes (2-12 px round, ink) for features, small forms, crisp edges and texture, densest at the focal point and thinning away from it. Paint features as small shapes of light and shadow, not outlines. Every painting needs this pass.
e. Accents, last: the few darkest darks and lightest lights, placed once, at the focus.
Call dry_canvas before each pass unless you mean to blend. After the detail pass never go back over it with large brushes or the blender; fix broad areas before detail, not after.

3. Marks
- Direction follows the form: round a sphere, across a cylinder, along growth, with the lie of a surface. On a rounded form curve each stroke with its cross-section or run it along its length; on a face follow the planes (down the nose, round the cheek, across the brow). Straight parallel strokes across a round form make it look ribbed.
- Large quiet fields (sky, wall, water, ground): fill them with short overlapping strokes, each about 2-4 brush widths long, at angles that differ clearly from their neighbours, with slight shifts of value and temperature between batches. No stroke in a field runs more than a third of its width; long parallel strokes from edge to edge look combed.
- Vary length, width, pressure and angle. Identical repeated marks, rows, grids and stacked bars look mechanical.
- Several of a kind (trees, fruit, waves, figures): make each one different in height, width, lean and spacing; group some, overlap some, leave unequal gaps.
- Reflections are softer and lower in contrast than the thing reflected, and broken by the surface they lie on.
- Economy: use the largest brush that can make each mark and never fill an area with a small brush. Most strokes belong in and around the focus. As a guide a whole painting takes a few hundred strokes, not a thousand. If a passage has failed twice, undo back to before it and restate it once, simply.
- Edges: view small, as if squinting. Edges that stay sharp, paint sharp; edges that blur, soften; where two shapes share a value, lose the edge. Keep the sharpest for the focus. Soften wet-into-wet or with the blender before detail goes on; sharpen with a fresh stroke over dry paint.
- Distance: farther things are lighter, cooler, lower in contrast and softer-edged.

4. Look and judge
Call view_canvas after every pass (it waits for the queue to finish). Check in this order and fix the biggest fault first:
  1. Drawing: proportion, placement, tilt, symmetry. With a reference, compare the two and name the three largest differences.
  2. Value: at max_edge 256, do the big shapes read, are the light and shadow families separate, does the focus hold the strongest contrast?
  3. Colour: does it hold together, is it clean, is it fullest at the focus?
  4. Edges and marks: variety of edge; any combed field, ribbed form or other mechanical pattern; any bare ground at the canvas borders, ragged patch, stray stroke or smear.
  5. Finish: zoom into the focal area with region. Is it resolved at full size?
If a passage is wrong, undo it or repaint it cleanly instead of piling strokes on it.

Finish when the detail and accent passes are done and the checks pass. Then stop: do not add texture to quiet areas. Call save_artwork.

Mechanics
- One paint call takes many strokes with one brush and one colour; change brush or colour with another call. Batch strokes that belong together (one area, one mix), from a handful to ~100.
- A stroke is a list of [x,y] or [x,y,pressure] points, pressure 0-1. A handful of points becomes a smooth curve (do not send hundreds of tiny segments). A single point is a dab. Taper pressure at stroke ends.
- Fresh paint is wet and smears into what you paint next, which is how you blend. clean_brush:false carries the previous colour for broken, mixed colour. Low opacity over dry paint is a glaze.
- Colour mixes as real pigment (subtractive), not as RGB averages, so preview mixes with mix_colors.

[audience and credit sections unchanged]
```

## Run 3: v4 portrait only (arm D), 2026-11-28

v4 is applied in `src/server/tools.ts`. One portrait, same model and reference. Sheet with the reference and all four portraits: `docs/review/ab-prompt-v3-portraits.jpg`.

| | A (old) | B | C (v3) | D (v4) |
|---|---|---|---|---|
| Strokes sent | 445 | 216 | 501 | 643 |
| Strokes ≤20 px | 129 | 30 | 169 | 110 |
| Strokes >60 px | 118 | 129 | 112 | 274 |
| Strong-edge % | 4.88 | 3.49 | 7.09 | 5.04 |
| Agent time | ~7 min | ~5 min | ~9 min | ~22 min |

- **Better in D:** the pose. The head is in three-quarter view, closest to the photo. The hands read as one laced mass instead of stacked bars, though they are still blobby and striped.
- **Worse in D than C:** the face. The eyes and glasses are less clean, there is a ghost outline round the hair, and the neck and collar are smeary.
- **Economy rule failed:** D used more strokes than C, not fewer, and took more than twice as long. Its agent repainted the hands twice before restating them.
- **Unchanged:** combed strokes on the skin and suit, helmet hair.

Verdict: v4 is not a clear improvement on v3 for the portrait, on one sample. The remaining faults (likeness, hands, combing) look like the limit of what prompt wording can do. Likely next steps are tools, not text: a reference overlay or grid in `view_canvas`, a side-by-side reference/canvas view, and the engine's bristle work in `paint-beauty.md`.

**Decision (2026-11-28):** `src/server/tools.ts` is back on v3. v4 stays here as a draft only.

## v5: rewritten for Mixbox (2026-11-29, replaced by v6)

Never committed; the parts worth keeping are in v6. Still no suggested colours.

**Delivery fault found.** Claude Code cuts MCP server instructions: 2.1.325 has a 4096-character default in its bundle ("Server instructions truncated from … to … chars"). Ours were 6799 characters, so Claude Code painters got the planning and passes sections but lost most of marks, the checks, mechanics, the audience rules and the credit line. Earlier A/B runs pasted the guidance into the prompt, so they did not show this. Now:

| Part | Where the painter gets it | Size |
|---|---|---|
| `INSTRUCTIONS` | server instructions | under 2000 characters |
| `GUIDE` | `get_studio` result (`guide: false` leaves it out) | about 7000 |
| oil or watercolour notes | `new_canvas` result, chosen by surface | about 2500 each |

**What the swatches showed on Mixbox**, and the rule each one became:

| Test | Result | Rule |
|---|---|---|
| Wall of strokes at random angles (v3's "varied directions") | basketweave | one shared lean, 6-10 close tones, melted borders |
| Blender: separate strokes across a border / along it / zigzag across it | ribs / edge only softens / smooth gradient | tight zigzag, out and back |
| Melting a whole jug and lemon | value range collapsed | melt once, dry, restate light and core shadow |
| Shadow folds into wet pale cloth | bleached out | dry first |
| Clean colour over wet strong colour | becomes the mixture | dry first, or do it on purpose |
| Glaze 0.08 / 0.15-0.4 / 0.6 | invisible / glaze / covers | numbers in the guide |
| Airbrush opacity 0.35 at pressure 0.4 | invisible | opacity 0.6-1, pressure 0.6+ |
| Watercolour layers and overlaps | each overlap doubles the strength | start at load 0.15-0.35 |
| Wash stroke that ends inside the picture | dark blob | start and end off the paper |
| Closed ring stroke | visible seam | run on a quarter turn |
| One wide petal stroke | round blob | 4-5 lengthwise strokes |

**Paintings.** `docs/review/guide-v5-comparison.jpg`: the lemon and iris briefs. Before: fresh subagents with v3 on Mixbox. After: painted by the author of v5, following it. `docs/review/guide-v5-walls.jpg`: the wall swatch (random angles left, shared lean and blended right). One sample each, and the author knows the engine, so this shows what the rules make possible. It does not show what a fresh agent will do with them; that test is still to run.

- Better: walls, cloth, jug gradient, rounder lemons; luminous sky, richer petals, yellow flags stay yellow.
- Not better: drawing. The wedge of lemon is weak, the jug's contour wobbles, the iris clumps are sparse, and the lemons painting is softer and less crisp than before.

## v6: detail first, and small (2026-11-29, applied)

User review of v5: the v3 paintings are better (defined shapes, detail, reflections). v5 told painters to melt everything and keep paint thin. The v3 lemons painter's log shows what gave it definition:

| v3 Mixbox painter | Lemons | Irises |
|---|---|---|
| Paint calls / strokes | 152 / 777 | 104 / 946 |
| Calls at 26 px or less | 93 | 39 |
| Strokes at 26 px or less | 364 | 502 |
| `dry_canvas` / blender calls | 14 / 7 | 9 / 5 |
| Load | nearly always 0.8-1 | nearly always 0.8-1, strength set by opacity |

v6 makes that the method: planes, contours, reflections and detail as named passes, full load, frequent drying, blending only at the turn of a form. From v5 it keeps soft backgrounds with one shared lean, zigzag blending, drying before clean colour, and full-strength darks. "Eye for detail" opens the instructions. `docs/review/guide-v6-target.jpg` is the intended look: the v3 lemons replayed with only the wall replaced by the v5 wall. It is a replay, not a test of the v6 text; fresh painters have not tried it yet.

### How long should it be?

- No official MCP size limit was found. The [MCP blog](https://blog.modelcontextprotocol.io/posts/2025-11-03-using-server-instructions/) favours short, task-focused instructions and warns that hosts may not inject them at all.
- Claude Code cuts server instructions and tool descriptions: 2048 characters from v2.1.84 ([issue](https://claudeissues.com/issue/39106-docs-mcp-docs-do-not-mention-the-2kb-cap-on-tool-descriptions-and-server-instruc)); 4096 in 2.1.325 (read from its bundle).
- [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents): aim for the smallest set of high-signal tokens, and load detail when it is needed.
- [IFScale](https://arxiv.org/abs/2507.11538): accuracy falls as instruction count grows and earlier instructions are favoured. It tests keyword instructions, so it supports "fewer, most important first", not an exact number.

Our budget, chosen from that (characters): instructions under 2000, medium notes under 1500, sent once by `new_canvas`. A new rule must replace an old one.

| | v3 | v5 | v6 |
|---|---|---|---|
| Always in context | 6799 (cut at 4096) | about 1400 | 1792 |
| Sent in tool results, per painting | 0 | about 8700 | about 950 |
| Total | 6799 | about 10,100 | about 2750 |
