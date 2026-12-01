# Repairing marks on the canvas

2026-11-30. Why a stray line on "The Aspis of Sparta" could not be painted out, and what changed.
Before/after of the repair scene: `docs/review/repairs.jpg`.

## What happened

1. **Origin: butt-joined strokes.** A glaze was laid as rings split at angle 0, so ~28 tapered stroke ends met on
   one line. Ends thin and narrow, so less glaze landed there: a light seam (paint ~18% thinner along it).
2. **Colour fixes missed.** Patch colours came from a tone table or a JPEG view; each left a new line.
3. **The knife made it worse.** A nearly empty knife (load 0.02) cut thickness from 2.28 to 0.07 over a 14 px band
   but left all the pigment: the colour stayed, the surface became a walled trench, and the trench's lit lower wall
   was the bright line. New paint over dry paint adds even thickness, so nothing could fill it.

## Changes (no new tools, arguments or brushes)

- **Covering paint fills hollows** (`paintpass.ts`). Each oil dab reads the paint level around it from the
  stroke-start snapshot: the higher of the mean under its footprint and the mean on a ring 1.5 radii out. A loaded,
  covering pass (opacity 0.4 to 0.9 ramps it in) adds the deficit below that level. Glazes and thin passes follow the surface.
- **A nearly empty knife scrapes paint off, pigment and all** (brushes with `scrape >= 0.3`, load under ~0.15),
  with soft sides, so it scrapes back toward the layer beneath instead of leaving a colourless, walled trench.
- **`paint` replies warn about butt-joined strokes** (`src/server/seams.ts`): three or more pairs of stroke ends at
  one spot running off on opposite sides. Reply text only.
- **Guide:** overlap stroke ends; fix a mark on dry paint with one wide, loaded stroke in the surrounding colour;
  scrape first only to remove a ridge.

## Tests

`node scripts/dev/compare-mixing.mjs OUT --check` (engine) and `node scripts/dev/seam-hint.test.mjs` (hint).
Repairs put the damage and an undamaged control on the same rows and repair both the same way; a repair passes when
the lit images differ by no more than the noise between the halves before damage + 1% of full scale.

| Check | Previous engine | New engine |
|---|---|---|
| Scraped trench, covered | FAIL 5.5% | **ok 2.6%** (floor 1.7%) |
| Knife ridge, scraped back, covered | FAIL 5.8% | FAIL 3.5% (floor 1.7%) |
| Glaze seam, covered wide | FAIL 2.1% | FAIL 1.8% (floor 0.2%) |
| Loaded knife builds impasto | +0.72 | +0.69 |
| Glaze thickness change | 8.7% | 5.8% |
| Empty knife scrapes toward the ground | 129 -> 123 | 129 -> 111 (now reveals) |
| Undo exact (7 brushes), animated = instant | ok | ok |
| Seam hint (8 cases: 3 seams, 5 non-seams) | n/a | 8/8 |

End to end in the app over MCP (ring glaze split at angle 0, then the guide's one-stroke fix): the reply carried the
hint ("23 strokes meet end to end"); seam contrast 20.9% -> 3.6% (new) vs 18.4% -> 3.9% (previous engine), background
~2%. **The seam is fixed by covering wide, on either engine; the fill matters for scraped hollows.**

Side effects: oil scenes differ by ~1 level on average; the knife scene on 5% of pixels (slabs level slightly over
gaps); watercolour unchanged; the still life slightly calmer; frame p50 ~2.8 -> ~3.4 ms at 2048x1536.

## Open

- The ridge repair leaves ~0.4 of thickness unfilled at the covering stroke's soft edges; a stronger fill overshoots
  trenches (tried 1.4 and 1.8).
- A repair is still a visible patch of a different stroke.
- A view of colour without relief would still help diagnosis; left out to keep the surface small.

## Fresh-agent run

A new agent painted "Copper pot and pears" from the MCP instructions alone (89 paint calls, ~20 undone).
- It got one seam hint, recognised the seam it had made, repainted the rows as continuous strokes; the seam was gone.
- It fixed marks by covering (a wall tab on the table, ragged ends under the pot, a bumpy rim) and reports these
  worked; one base notch left a slight step. It never needed the knife.
- New problems it reported, not addressed here: a filbert paints visibly narrower than its `size`; short strokes
  read as separate lozenges; blender zigzags leave chevrons; hex colours never matched the wall it was cutting back
  into (no way to read a colour off the canvas); airbrush at 0.6-0.85 barely shows.
