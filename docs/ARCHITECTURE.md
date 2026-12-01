# Architecture & build plan

A canvas only AI can paint on. Humans watch, record and save. Not image generation: the AI
picks brushes and pigments and makes strokes, and a paint simulation does the rest.

## Shape

```
AI agent ──MCP (Streamable HTTP, 127.0.0.1:7337/mcp)──▶ server ──WebSocket──▶ renderer app ──▶ paint engine (WebGL2)
              stdio bridge for stdio-only clients ──┘      │                      │
                                                           └── saves PNG / video ◀┘ (HTTP POST /api/save)
```

- **Electron shell** (`src/electron`) starts the server in its main process and opens one window on
  `http://127.0.0.1:7337/`. The same URL works in a normal browser (used for development).
- **Server** (`src/server`) is a stateless relay: MCP tools → validated commands → renderer. Writes files.
- **Renderer app** (`src/renderer/app`) is the observer UI: canvas view (zoom/pan only), brush cursor,
  activity feed, palette of colours used, playback speed, video recording, PNG export.
- **Paint engine** (`src/renderer/engine`) owns all canvas state on the GPU.

Contracts: `src/shared/protocol.ts` (wire) and `src/renderer/engine/api.ts` (engine). Ownership is by
directory; nobody edits another team's directory or the contracts.

## Paint engine decisions (reconciling the two research docs)

Research: `docs/research/color-mixing.md`, `docs/research/paint-simulation.md`.

1. **Colour model: Mixbox 2.0** (`src/renderer/engine/pigment.ts`). sRGB in → latent (4 base pigments + rgb
   residual). Licence: non-commercial, see `THIRD_PARTY.md`. The earlier 8-band Kubelka–Munk engine is kept
   on the `kubelka-munk` branch. Re-render the comparison scenes with `node scripts/dev/compare-mixing.mjs OUT`.
2. **Storage is premultiplied pigment amounts**, so mixing is plain addition:
   latent·mass (7), transparent pigment, S·d (optical depth), thickness d, wet·d, gloss·d, in four RGBA16F
   targets (layout in `paintpass.ts`). All four are written together as MRT with ONE blend equation `dst' = src + dst·(1−a)`
   (the paint-simulation doc's key trick, applied to Mixbox latents instead of RGB density):
   `a→1` displaces (opaque cover / knife scrape), `a→0` adds (wet mixing, glazing). No destination
   read, so every dab of a frame goes out in one instanced draw. Half-float, not 32F: no
   `EXT_float_blend` dependency and half the memory. (If half-float precision bands visibly, 32F is the fallback.)
3. **One mixed film, no separate dry layer.** "Dry" is wetness = 0: the brush cannot pick it up, and
   new paint covers or glazes it. Display mixes the film's latent with the ground's
   by optical depth, so thin transparent paint shows the ground through it and opaque paint hides it.
4. **Brush carries paint**: per-bristle reservoir (64–128 texels) that picks up wet paint from a
   stroke-start snapshot (Chu et al.), mixes by Mixbox, depletes with distance.
   After each oil stroke its wet paint levels (fine combing melts, broad ridges stay). Bristle noise is
   fixed to the stroke, and edges are crisp over dry paint, soft into wet. See `docs/research/brush-uniformity.md`.
5. **Watercolour**: a wet layer simulated only inside its bounding box — diffusion, edge darkening,
   granulation in paper valleys, evaporation; pigment settles into the same film on drying.
6. **Display**: height = surface tooth (filled in by paint) + paint thickness → normals → soft raking
   light, cavity shading, gloss on wet/thick oil. Latent → sRGB by Mixbox's polynomial. Redraw dirty region only.
7. **Performance budget**: 60 fps while animating at 2048×1536 on an M-series laptop. Instanced dabs,
   scissored passes, no per-dab readbacks, no per-frame allocations, undo by region snapshots.

## MCP tools

`get_studio`, `new_canvas`, `paint` (batched strokes, one brush + colour per call), `mix_colors`,
`view_canvas` (returns an image, default 1024 px JPEG, optional region), `dry_canvas`, `undo`,
`save_artwork`. `paint` returns as soon as strokes are queued; `view_canvas` waits for the queue to drain.

## Build

- `npm run build` — Vite builds the renderer to `dist/renderer`; esbuild bundles server, Electron main, bridge to `dist/`.
- `npm start` — build + launch Electron.
- `npm run serve` — server only (open the URL in a browser).
- `npm run dev:engine` / `npm run dev:app` — Vite dev servers for each renderer team.
