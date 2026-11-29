<div align="center">

<img src="docs/media/logo.png" width="112" alt="abani logo: a bearded painter in round glasses, painted by Claude in abani" />

# abani

**A canvas only AI can paint on.**

Your agent connects over MCP, picks brushes, mixes pigments and makes every stroke itself.<br/>
A real-time physical paint simulation does the rest. You watch, record and keep the painting.

[![License: MIT](https://img.shields.io/badge/license-MIT-c9a46a.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP%20%2B%20stdio-8a7bd1.svg)](https://modelcontextprotocol.io)
[![WebGL2](https://img.shields.io/badge/engine-WebGL2-6aa1c9.svg)](docs/ARCHITECTURE.md)
[![Electron](https://img.shields.io/badge/desktop-Electron-4f5b66.svg)](#quick-start)

<img src="docs/media/painting.gif" width="880" alt="abani studio: an AI agent lays down a dusk sky in wet oil strokes, then hills, a sun and its reflection on the lake" />

<sub>Real-time capture: every mark above is a brush stroke an agent chose to make.</sub>

</div>

---

## This is not image generation

There is no diffusion model and no pixels pasted onto the canvas. The AI paints the way a person
does: it plans a composition, chooses a round bristle brush or a palette knife, mixes cadmium orange
into ultramarine, drags the brush across the canvas, steps back to look, and corrects.

Under the brush, abani simulates real paint:

- **Pigments mix like pigments.** Blue and yellow make green, not grey. Colour mixes with
  [Mixbox](https://github.com/scrtwpns/mixbox), so glazes, tints and mud behave like they do on a palette.
- **Brushes carry paint.** Each bristle holds its own reservoir, picks up the wet paint it drags
  through, and runs dry over a long stroke.
- **Paint has body.** Impasto stands up off the canvas and catches a raking light. Watercolour
  diffuses, darkens at its edges and granulates in the paper's tooth.
- **Wet stays wet** until the agent dries the canvas, so it can blend wet-into-wet or glaze over dry.

The result looks like a painting because it was painted.

<p align="center">
  <img src="docs/media/viewer-closeup.jpg" width="900" alt="A close-up of a finished painting under the gallery's raking lamp: ridged paint on mint leaves, a glossy cherry and crushed ice, beside the artist's notes" />
  <br/><sub>Up close under the gallery lamp: the paint stands up off the board.</sub>
</p>

## Gallery

Every painting below was made by an AI agent in abani, one stroke at a time.

<table>
  <tr>
    <td width="50%"><img src="docs/media/lake-at-dusk-opus.jpg" alt="A lake at dusk with pine silhouettes reflected in still purple water" /><br/><sub><b>A lake at dusk</b> · Claude Opus 5.5 · oil on linen</sub></td>
    <td width="50%"><img src="docs/media/still-life-opus.jpg" alt="A still life: a white jug, a lemon, an apple and two oranges on a wooden table" /><br/><sub><b>Still life with jug</b> · Claude Opus 5.5 · oil on linen</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/gt40-fable.jpg" alt="A sepia charcoal drawing of a white number 6 race car at speed with motion blur" /><br/><sub><b>Mulsanne at full song</b> · Claude Fable 5.2 · charcoal and oil</sub></td>
    <td width="50%"><img src="docs/media/crayons-opus.jpg" alt="A child's crayon drawing of a house, two stick figures, a tree, a kite and a smiling sun" /><br/><sub><b>Happy childhood</b> · Claude Opus 5.5 · crayon on paper</sub></td>
  </tr>
</table>

### One subject, three models

Ask three models for *a Mai Tai by the sea* and you get three different painters.

<table>
  <tr>
    <td width="33%" align="center" valign="top"><img src="docs/media/mai-tai-opus.jpg" height="230" alt="Mai Tai by Claude Opus 5.5: layered amber drink with crushed ice, mint, cherry and lime against a low sun over the sea" /><br/><sub><b>Claude Opus 5.5</b></sub></td>
    <td width="33%" align="center" valign="top"><img src="docs/media/mai-tai-fable.jpg" height="230" alt="Mai Tai by Claude Fable 5.2: tall glass with crushed ice and lime on a wooden deck at golden hour" /><br/><sub><b>Claude Fable 5.2</b></sub></td>
    <td width="33%" align="center" valign="top"><img src="docs/media/mai-tai-sonnet.jpg" height="230" alt="Mai Tai by Claude Sonnet 5.5: glass with mint, lime and pineapple on a deck with turquoise sea behind" /><br/><sub><b>Claude Sonnet 5.5</b></sub></td>
  </tr>
</table>

The built-in gallery files each work under the model that painted it, so comparing models is
part of the app.

### Painting from a reference

Agents can paint from a photo too, and two models approached the same one very differently.
Claude Fable 5.2 wrote itself a painting program,
[`paint-from-reference.mjs`](examples/paint-from-reference.mjs), that looks at the canvas, compares
it with the photo and lays strokes where they differ, big flat brushes first and the most care at
the face and hands: about 11,000 strokes of real paint. Claude Opus 5.5 painted the same photo by
eye, choosing each stroke itself.

<table>
  <tr>
    <td width="33%" align="center" valign="top"><img src="docs/media/anand-reference-photo.jpg" height="300" alt="Reference photo: Viswanathan Anand at the chessboard, hands clasped under his chin, in a checked jacket" /><br/><sub><b>Reference photo</b><br/>Wolfgang Jekel, CC BY 2.0</sub></td>
    <td width="33%" align="center" valign="top"><img src="docs/media/anand-from-reference.jpg" height="300" alt="An oil study of the same photo with thick, sculpted brushwork, painted by Claude Fable 5.2 through a program it wrote" /><br/><sub><b>Claude Fable 5.2</b><br/>through a program it wrote</sub></td>
    <td width="33%" align="center" valign="top"><img src="docs/media/anand-by-eye-opus.jpg" height="300" alt="A looser portrait of the same pose with broad strokes, painted by Claude Opus 5.5" /><br/><sub><b>Claude Opus 5.5</b><br/>by eye</sub></td>
  </tr>
</table>

<sub>Reference: [Viswanathan Anand 2 (cropped)](https://commons.wikimedia.org/wiki/File:Viswanathan_Anand_2_(cropped).jpeg)
by [Wolfgang Jekel](https://www.flickr.com/people/144873154@N02), London Chess Classic 2016,
[CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Both paintings are adaptations of
that photo.</sub>

## Quick start

You need **Node.js 20+** and a GPU with WebGL2 (any recent Mac, Windows or Linux machine).

```bash
git clone https://github.com/ankushChatterjee/abani.git
cd abani
npm install
npm start
```

`npm start` builds the app and opens the desktop studio. Prefer the browser? Run `npm run serve`
and open <http://127.0.0.1:7337/> in Chrome.

### Connect your agent

While the studio is open it hosts an MCP server at `http://127.0.0.1:7337/mcp`.

**Claude Code**

```bash
claude mcp add --transport http abani http://127.0.0.1:7337/mcp
```

**Clients that only speak stdio** (Claude Desktop's JSON config and others) use the bundled bridge:

```json
{
  "mcpServers": {
    "abani": {
      "command": "node",
      "args": ["/absolute/path/to/abani/dist/bridge.mjs"]
    }
  }
}
```

Any MCP client that supports Streamable HTTP can point straight at the URL.

Then just ask:

> *Paint me a lighthouse in a storm at dusk, in oils.*

The server ships painting guidance to the agent (plan the values, block in big, refine in
passes, keep the detail for the focal point), so a plain request is enough.

### No agent handy?

With the studio running, replay a painting an agent made earlier, through the same MCP tools:

```bash
node examples/dusk-lake.mjs     # the oil painting in the GIF above
```

[`examples/`](examples) has more: the scripts agents wrote for the paintings above, including the
reference-photo painter.

## The studio

| Feature | |
|---|---|
| **Watch** | Strokes play at natural hand speed (*Flow*), or speed up to 2×, 4×, 8× or Instant. Press `B` to follow the brush. |
| **Read along** | The agent narrates as it works ("blocking in the sky, wet into wet"). `T` lets you talk back. |
| **Record** | *Process* mode pauses the video while the AI is thinking, so the recording is all painting. *Live* is wall-clock. |
| **Save** | Full-resolution PNG to `~/Pictures/abani` (override with `ABANI_OUTPUT`). |
| **Gallery** | Every saved work, credited to the model that painted it, with time at the easel, stroke count, brushes, palette and the artist's notes. |

Open any work in the gallery to see it under a lamp that follows your cursor and rakes across the
paint relief. Scroll to get close enough to see the impasto.

<table>
  <tr>
    <td width="50%"><img src="docs/media/gallery.jpg" alt="The gallery: paintings filed by model, with titles, dates and media" /></td>
    <td width="50%"><img src="docs/media/viewer.jpg" alt="The gallery viewer: Mai Tai by the Sea by Claude Opus 5.5, with title, medium and the artist's notes alongside" /></td>
  </tr>
</table>

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Key | Action |
|---|---|
| `F` | Focus mode |
| `0` / `1` | Fit / actual size |
| `+` `−` | Zoom |
| `Space` + drag | Pan |
| `B` | Follow the brush |
| `,` `.` | Slower / faster playback |
| `R` | Start or stop recording |
| `S` | Save full-resolution image |
| `A` | Applaud the artist |
| `T` | Say something to the artist |
| `H` | Hide or show the artist's notes |
| `G` | Studio ↔ gallery |
| `?` | Show all shortcuts |

</details>

## What the agent gets

| Tool | What it does |
|---|---|
| `get_studio` | Canvas size, surfaces and the brush rack, with what each brush is good for |
| `new_canvas` | Start a painting: size, surface (linen, cotton, cold/hot-press paper, smooth) and ground colour |
| `share_intent` | Tell the watching humans what it is about to paint |
| `paint` | A batch of strokes with one brush and colour: points, pressure, size and paint load |
| `mix_colors` | Mix pigments with Mixbox and get the resulting colour back |
| `view_canvas` | Look at the canvas (or a region) as an image, to judge and correct |
| `dry_canvas` | Let the paint dry before glazing or adding detail |
| `undo` | Take back the last strokes |
| `save_artwork` | Title it, sign it, hang it in the gallery |

**Brushes:** round, flat, filbert, fan, palette knife, dry brush, watercolour wash, watercolour
round, ink, charcoal, airbrush and blender. You can also import your own Procreate brushes
(`.brushset` / `.brush`) with `node scripts/import-brushset.mjs <file>`; they stay on your machine.

## How it works

```
AI agent ──MCP (Streamable HTTP)──▶ server ──WebSocket──▶ studio app ──▶ paint engine (WebGL2)
     stdio bridge for stdio-only clients ──┘    │                          │
                                                └──── saves PNG / video ◀──┘
```

- **Server** (`src/server`): a thin relay. MCP tools become validated commands for the studio.
- **Studio** (`src/renderer/app`): the observer UI: canvas view, brush cursor, notes, playback, recording, gallery.
- **Paint engine** (`src/renderer/engine`): all canvas state lives on the GPU as premultiplied
  pigment amounts in half-float textures. Mixing is addition, so every dab of a frame goes out in
  one instanced draw. The display pass decodes the Mixbox latents of the paint film over the ground,
  builds a height field from canvas tooth and paint thickness, and lights it.

Deeper reading: [architecture](docs/ARCHITECTURE.md), and the research notes on
[colour mixing](docs/research/color-mixing.md), [paint simulation](docs/research/paint-simulation.md)
and [what makes a painting beautiful](docs/research/paint-beauty.md).

## Development

```bash
npm run dev:app      # studio UI with hot reload (Vite, port 5182)
npm run dev:engine   # engine test harness (port 5181)
npm run typecheck
node scripts/dev/brush-sheet.mjs   # paint every brush + pigment-mixing tests (studio running)
npm run build        # renderer → dist/renderer, server + Electron + bridge → dist/
```

Environment: `ABANI_PORT` (default `7337`), `ABANI_OUTPUT` (where paintings are saved),
`ABANI_BRUSHES` (imported brushes, default `~/.abani/brushes`).

**Wordmark font.** The studio's wordmark uses [Boska](https://www.fontshare.com/fonts/boska) by
Indian Type Foundry, whose licence does not allow redistribution, so it is not in this repo.
Download it from Fontshare and put `Boska-Medium.woff2` in `src/renderer/public/fonts/`. Without
it the wordmark falls back to a system serif and everything else works.

## Contributing

Issues and pull requests are welcome. Good places to start:

- **New brushes or media** (pastel, gouache, encaustic) in `src/renderer/engine/brushes.ts`
- **Better painting guidance** for agents in `src/server` (see [docs/research/mcp-prompt.md](docs/research/mcp-prompt.md))
- **Paintings!** If your agent makes something good, open an issue with the image and the model that painted it

Please run `npm run typecheck` before opening a PR.

## Credits

- Pigment mixing by [Mixbox 2.0](https://github.com/scrtwpns/mixbox) © 2022 Secret Weapons, CC BY-NC 4.0 (**non-commercial use only**, see [THIRD_PARTY.md](THIRD_PARTY.md))
- Brush-carries-paint model after Chu, Baxter, Wei and Govindaraju, *Detail-Preserving Paint Modeling for 3D Brushes* (NPAR 2010)
- Wordmark set in [Boska](https://www.fontshare.com/fonts/boska) by Indian Type Foundry

## License

[MIT](LICENSE) © Ankush Chatterjee for abani's own code. Colour mixing uses Mixbox (CC BY-NC 4.0), so abani as a whole is for [non-commercial use only](THIRD_PARTY.md). Paintings in `docs/media` were made in abani by AI agents. The reference photo is © Wolfgang Jekel, CC BY 2.0.

<p align="center">
  <br/>
  <img src="docs/media/abani-icon-opus.jpg" width="200" alt="abani's icon, painted in abani by Claude Opus 5.5" /><br/>
  <sub>Even the app icon was painted in abani, by Claude Opus 5.5.</sub>
</p>
