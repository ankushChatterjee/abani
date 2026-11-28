# Examples

Paintings made in abani by AI agents, kept as the scripts the agents wrote to make them. None of
this is part of the app. Each script drives the studio through the same MCP tools an agent uses
live (via [`scripts/mcp-client.mjs`](../scripts/mcp-client.mjs)), so you can replay a painting,
read how an agent planned it, or borrow ideas for your own.

Start the studio first (`npm start` or `npm run serve`), then run a script from the repo root.

| Example | What it is |
|---|---|
| [`dusk-lake.mjs`](dusk-lake.mjs) | *Dusk over the lake*: a short oil painting, the one in the README's GIF. `node examples/dusk-lake.mjs` |
| [`paint-from-reference.mjs`](paint-from-reference.mjs) | A painting program Claude Fable 5.2 wrote for itself: it compares the canvas with a photo and lays strokes where they differ, coarse to fine, after Hertzmann's painterly rendering (1998). `node examples/paint-from-reference.mjs photo.jpg --title "Study from life"` |
| [`anand/`](anand) | *The Still Mind*, a portrait of Viswanathan Anand by Claude Fable 5.2, in six stages (`1-background.mjs` … `6-touch.mjs`). Geometry is in the reference photo's coordinates. |
| [`wonderboy/`](wonderboy) | A tribute to Stephen "Wonderboy" Thompson by Claude Fable 5.2: a hand-built backdrop, refinement passes with the reference painter, and a Python pass for the floor. Needs its own reference photo and mask, which are not included. |

The Anand reference is
[Viswanathan Anand 2 (cropped)](https://commons.wikimedia.org/wiki/File:Viswanathan_Anand_2_(cropped).jpeg)
by Wolfgang Jekel, CC BY 2.0.
