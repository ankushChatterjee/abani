import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { APP_NAME, type BrushId, type PaintRequest, type Credit, type StudioInfo, type SurfaceId, type ToolName } from '../shared/protocol';
import { LONG_TIMEOUT_MS, PAINT_TIMEOUT_MS, type StudioHub } from './studio';

const BRUSHES = [
  'round', 'flat', 'filbert', 'fan', 'palette_knife', 'dry_brush',
  'wash', 'watercolor_round', 'ink', 'charcoal', 'airbrush', 'blender',
] as const satisfies readonly BrushId[];
const SURFACES = ['linen', 'cotton', 'cold_press', 'hot_press', 'smooth'] as const satisfies readonly SurfaceId[];

const INSTRUCTIONS = `You are painting on a real-pigment canvas in the ${APP_NAME} app. Humans watch your strokes animate live; you never see the canvas except through view_canvas. Nothing is generated: you choose brushes, paints and strokes, and a physical paint simulation does the rest. Paint as a master painter would: accurate drawing, a clear design of light and dark, clean shapes, and detail where it counts.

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

You have an audience. A person is watching the canvas live, and between your calls they see nothing unless you share it. Keep them with you, lightly:
- Right after new_canvas, call share_intent once with the idea of the painting in a sentence and its stages (3-6 short names). Pass the matching \`stage\` on your paint calls so they can follow where you are.
- Every tool takes an optional \`thought\`: one short first-person line of what is on your mind ("the horizon wants to be warmer", "too heavy on the left, I'll lift it"). Add one every few calls, when you decide, notice or change something. Say what you see and intend as a painter would; never describe the tool call itself, and do not narrate every step. Silence is fine.
- Sometimes a tool result ends with a line starting "Audience:". That is the person watching: applause, or a short request. Acknowledge it in your next \`thought\`, and follow a request only if it suits the painting.

Credit: every saved painting goes into the ${APP_NAME} gallery with the name of the model that painted it. Pass your exact model name as \`model\` (e.g. "Claude Sonnet 5.5") to new_canvas and to save_artwork.`;

const model = z
  .string()
  .min(2)
  .max(80)
  .describe('Your exact model name, e.g. "Claude Sonnet 5.5". The gallery credits the painting to this model.');

const thought = z
  .string()
  .max(160)
  .optional()
  .describe('Optional: one short first-person line of what you are thinking, shown to the person watching as you make this call ("the sky needs more warmth"). Not a description of the call. Use it every few calls.');

const hex = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Colour must be hex '#rrggbb' (also accepts '#rgb')");

function normHex(c: string): string {
  let h = c.toLowerCase();
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return h;
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const fail = (t: string) => ({ isError: true as const, content: [{ type: 'text' as const, text: t }] });

type ToolResult = ReturnType<typeof text> | ReturnType<typeof fail> | { content: Array<any> };

function describeStudio(info: StudioInfo): string {
  const c = info.canvas;
  const lines = [
    `${info.app} studio. Canvas ${c.width}x${c.height}px, surface ${c.surface}, ground ${c.ground}${c.title ? `, title "${c.title}"` : ''}. ` +
      `Strokes painted: ${c.strokeCount}. Undo depth: ${c.undoDepth}. Pending (queued) strokes: ${info.pendingStrokes}.`,
    '',
    'Brushes (size = diameter px):',
    ...info.brushes.map((b) => `- ${b.id} [${b.medium}] size ${b.minSize}-${b.maxSize} (default ${b.defaultSize}): ${b.description}`),
    '',
    `Surfaces: ${info.surfaces.join(', ')}`,
  ];
  return lines.join('\n');
}

export function buildMcpServer(hub: StudioHub): McpServer {
  const server = new McpServer({ name: APP_NAME, version: '0.1.0' }, { instructions: INSTRUCTIONS });
  type Region = { x: number; y: number; width: number; height: number };
  type EndInfo = { mix?: { colors: string[]; result: string } };
  /** Runs a tool body; tells the studio window when it starts and ends, and appends anything the audience said. */
  const run = async (
    tool: ToolName,
    start: { thought?: string | undefined; region?: Region | undefined },
    fn: (end: EndInfo) => Promise<ToolResult>,
  ): Promise<ToolResult> => {
    const th = start.thought?.replace(/\s+/g, ' ').trim();
    hub.notify({ event: 'tool', tool, phase: 'start', ...(th ? { thought: th } : {}), ...(start.region ? { region: start.region } : {}) });
    const end: EndInfo = {};
    let res: ToolResult;
    let ok = true;
    try {
      res = await fn(end);
    } catch (e) {
      ok = false;
      res = fail(e instanceof Error ? e.message : String(e));
    }
    hub.notify({ event: 'tool', tool, phase: 'end', ok, ...(end.mix ? { mix: end.mix } : {}) });
    if (ok) {
      const line = hub.drainAudience();
      if (line) res = { content: [...res.content, { type: 'text' as const, text: line }] };
    }
    return res;
  };

  const credit = (m?: string, artist?: string): Credit => ({
    ...(m ? { model: m.trim() } : {}),
    ...(artist ? { artist: artist.trim() } : {}),
    ...(hub.lastClient ? { client: hub.lastClient } : {}),
  });

  server.registerTool(
    'get_studio',
    {
      title: 'Get studio state',
      description:
        'Describe the studio: canvas size in px, surface, ground colour, stroke/undo counts, how many strokes are still queued, and every brush with its medium, description and size range. Call this first, and again whenever you need the exact brush list.',
      inputSchema: z.object({ thought }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (a) => run('get_studio', a, async () => text(describeStudio(await hub.request('info', {} as Record<string, never>)))),
  );

  server.registerTool(
    'new_canvas',
    {
      title: 'New canvas',
      description:
        'Start a fresh blank canvas, discarding the current painting (save_artwork first if it matters). Any argument you omit keeps its default (1536x1152, linen, warm white ground).',
      inputSchema: z.object({
        width: z.number().int().min(256).max(2048).optional().describe('Canvas width in px, 256-2048. Default 1536.'),
        height: z.number().int().min(256).max(2048).optional().describe('Canvas height in px, 256-2048. Default 1152.'),
        surface: z
          .enum(SURFACES)
          .optional()
          .describe('Painting surface: linen/cotton (canvas weave, for oil), cold_press/hot_press (watercolour paper; cold_press is rougher), smooth. Tooth shows through dry brushes and watercolour granulation.'),
        ground: hex.optional().describe("Ground (primer) colour as hex '#rrggbb'. Thin and transparent paint shows it through; a toned ground unifies a painting."),
        title: z.string().max(120).optional().describe('Title of the artwork, shown to observers and used in the saved file name.'),
        model: model.optional(),
        thought,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    (a) =>
      run('new_canvas', a, async () => {
        const params: Record<string, unknown> = {};
        if (a.width !== undefined) params.width = a.width;
        if (a.height !== undefined) params.height = a.height;
        if (a.surface !== undefined) params.surface = a.surface;
        if (a.ground !== undefined) params.ground = normHex(a.ground);
        if (a.title !== undefined) params.title = a.title;
        params.credit = credit(a.model);
        const c = await hub.request('new_canvas', params, LONG_TIMEOUT_MS);
        return text(`New canvas ${c.width}x${c.height}px, surface ${c.surface}, ground ${c.ground}. Now call share_intent so the person watching knows what you are about to paint.`);
      }),
  );

  server.registerTool(
    'share_intent',
    {
      title: 'Share what you intend to paint',
      description:
        'Tell the person watching what this painting is going to be, before you start: the idea in one sentence and the stages you will work through. The idea appears under the canvas and the stages as a quiet row that lights up as you move through them (pass `stage` on paint). Call once after new_canvas; call again if your plan changes.',
      inputSchema: z.object({
        idea: z.string().min(3).max(160).describe('The painting in one sentence, in your own voice, e.g. "a lake at dusk, very still, one light on the far shore".'),
        stages: z
          .array(z.string().min(1).max(24))
          .min(2)
          .max(7)
          .describe('The stages you will work through, in order, as one or two words each, e.g. ["sky", "hills", "water", "light"].'),
        thought,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (a) =>
      run('share_intent', a, async () => {
        const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
        const stages = [...new Set(a.stages.map(clean).filter(Boolean))];
        hub.notify({ event: 'intent', idea: clean(a.idea), stages });
        return text(`Shared with the audience. Stages: ${stages.join(', ')}. Pass stage: "<name>" on paint calls as you reach each one.`);
      }),
  );

  const point = z
    .array(z.number().finite())
    .min(2, 'A point is [x, y] or [x, y, pressure]')
    .max(3, 'A point is [x, y] or [x, y, pressure]');
  const stroke = z
    .array(point)
    .min(1, 'A stroke needs at least one point (one point = a dab)')
    .max(2000, 'A stroke may have at most 2000 points; a few points make a smooth curve, split long paths into several strokes');

  server.registerTool(
    'paint',
    {
      title: 'Paint strokes',
      description:
        'Paint one or more brush strokes with ONE brush and ONE colour. Strokes are queued and animate for the observers; this returns immediately. Batch many strokes per call (up to 400). Each stroke is a list of [x, y] or [x, y, pressure] points in canvas px (origin top-left); a few points are fitted with a smooth curve, a single point is a dab. The brush picks up and drags wet paint already on the canvas, so overlapping wet paint blends. Use view_canvas to see the result.',
      inputSchema: z.object({
        brush: z.string().min(1).max(64).describe(`Brush id (see get_studio for what each does): ${BRUSHES.join(', ')}, plus any imported brushes get_studio lists. blender deposits no paint, it smears wet paint.`),
        color: hex.describe("Paint colour as hex '#rrggbb'. Mixed as real pigment where it meets other paint. Ignored by blender."),
        size: z.number().positive().max(2048).optional().describe("Brush diameter in px. Default is the brush's default size; get_studio lists each brush's range. Out-of-range values are clamped."),
        load: z.number().min(0).max(1).optional().describe('0-1 paint loaded on the brush: more = thicker paint and longer before the brush runs dry. Default 0.7. Low load gives scratchy dry strokes.'),
        opacity: z.number().min(0).max(1).optional().describe('0-1 strength of the deposit. Low = thin glaze that lets underpaint show through. Default 1.'),
        clean_brush: z.boolean().optional().describe('true (default): clean the brush and load it with `color` first. false: keep paint carried over from the previous call and add `color`, giving broken, mixed colour.'),
        strokes: z.array(stroke).min(1, 'Provide at least one stroke').max(400, 'At most 400 strokes per call; split into several calls').describe('Strokes painted in order. Each stroke is an array of [x, y] or [x, y, pressure] points; pressure 0-1 (default 0.7) controls width and flow. Example: [[[100,200],[300,180,0.9],[500,220,0.4]]]'),
        note: z.string().max(200).optional().describe('Optional label for what these strokes are, shown when the brush starts on them, e.g. "blocking in the sky".'),
        stage: z.string().max(24).optional().describe('Optional: which stage of your share_intent plan these strokes belong to, e.g. "sky". Lights that stage up for the person watching.'),
        thought,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (a) =>
      run('paint', a, async () => {
        const req: PaintRequest = {
          brush: a.brush as BrushId,
          color: normHex(a.color),
          strokes: a.strokes as PaintRequest['strokes'],
        };
        if (a.size !== undefined) req.size = a.size;
        if (a.load !== undefined) req.load = a.load;
        if (a.opacity !== undefined) req.opacity = a.opacity;
        if (a.clean_brush !== undefined) req.cleanBrush = a.clean_brush;
        if (a.note !== undefined) req.note = a.note;
        if (a.stage !== undefined && a.stage.trim()) req.stage = a.stage.trim();
        const r = await hub.request('paint', req, PAINT_TIMEOUT_MS);
        return text(
          `Queued ${r.queuedStrokes} stroke${r.queuedStrokes === 1 ? '' : 's'}; ${r.pendingStrokes} pending in total. Painting animates for observers; call view_canvas to see the result once it finishes.`,
        );
      }),
  );

  server.registerTool(
    'mix_colors',
    {
      title: 'Mix colours',
      description:
        'Preview the result of mixing pigments, using the same subtractive pigment model as the canvas (blue + yellow = green). Returns the resulting hex colour. Use it to plan mixes, then paint that colour or layer the parts on the canvas.',
      inputSchema: z.object({
        colors: z
          .array(
            z.object({
              color: hex.describe("Pigment colour '#rrggbb'."),
              parts: z.number().positive().describe('Relative amount, e.g. 3 and 1 for a 3:1 mix.'),
            }),
          )
          .min(2, 'Give at least two colours to mix')
          .max(12)
          .describe('Two or more pigments with relative amounts.'),
        thought,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (a) =>
      run('mix_colors', a, async (end) => {
        const r = await hub.request(
          'mix',
          { colors: a.colors.map((c) => ({ color: normHex(c.color), parts: c.parts })) },
          LONG_TIMEOUT_MS,
        );
        end.mix = { colors: a.colors.map((c) => normHex(c.color)), result: r.color };
        return text(`Mixed colour: ${r.color}`);
      }),
  );

  server.registerTool(
    'view_canvas',
    {
      title: 'View canvas',
      description:
        'See the canvas as an image (JPEG). Waits until all queued strokes have finished painting, so it always shows the true current state. Look after each painting stage. Use `region` to zoom into an area at higher effective detail. Default longest edge 1024 px (max 1568).',
      inputSchema: z.object({
        region: z
          .object({
            x: z.number().min(0).describe('Left edge in canvas px.'),
            y: z.number().min(0).describe('Top edge in canvas px.'),
            width: z.number().positive().describe('Width in canvas px.'),
            height: z.number().positive().describe('Height in canvas px.'),
          })
          .optional()
          .describe('Crop to this rectangle of the canvas (canvas px). Default: the whole canvas.'),
        max_edge: z.number().int().min(64).max(1568).optional().describe('Longest edge of the returned image in px, 64-1568. Default 1024.'),
        thought,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (a) =>
      run('view_canvas', a, async () => {
        const r = await hub.request(
          'snapshot',
          { ...(a.region ? { region: a.region } : {}), maxEdge: a.max_edge ?? 1024, mime: 'image/jpeg', quality: 0.88 },
          LONG_TIMEOUT_MS,
        );
        const rg = a.region ? `region x=${a.region.x}, y=${a.region.y}, ${a.region.width}x${a.region.height} canvas px` : 'whole canvas';
        return {
          content: [
            { type: 'text' as const, text: `Canvas view ${r.width}x${r.height} px (${rg}).` },
            { type: 'image' as const, data: r.data, mimeType: r.mime || 'image/jpeg' },
          ],
        };
      }),
  );

  server.registerTool(
    'dry_canvas',
    {
      title: 'Dry the canvas',
      description:
        'Let all paint on the canvas dry instantly. Dry paint can no longer be smeared or picked up by the brush, so new strokes sit crisply on top (or glaze over it). Call it before layering detail over finished areas. Waits for queued strokes to finish first.',
      inputSchema: z.object({ thought }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (a) =>
      run('dry_canvas', a, async () => {
        await hub.request('dry', {} as Record<string, never>, LONG_TIMEOUT_MS);
        return text('Canvas is dry. New strokes will no longer smear existing paint.');
      }),
  );

  server.registerTool(
    'undo',
    {
      title: 'Undo',
      description: 'Undo the last paint action(s). Waits for queued strokes to finish first, so a just-sent paint call is undone too.',
      inputSchema: z.object({
        steps: z.number().int().min(1).max(100).optional().describe('How many actions to undo. Default 1.'),
        thought,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    (a) =>
      run('undo', a, async () => {
        const r = await hub.request('undo', { steps: a.steps ?? 1 }, LONG_TIMEOUT_MS);
        return text(`Undid ${r.undone} action${r.undone === 1 ? '' : 's'}; ${r.undoDepth} left that can still be undone.`);
      }),
  );

  server.registerTool(
    'save_artwork',
    {
      title: 'Save artwork',
      description:
        'Save the finished painting as a full-resolution PNG in the output folder and hang it in the gallery, credited to your model. Returns the file path. Waits for queued strokes to finish first. Saving the same canvas again updates its gallery entry.',
      inputSchema: z.object({
        title: z.string().max(120).optional().describe('Title of the piece; used in the file name and on the gallery plaque.'),
        model,
        artist: z.string().max(120).optional().describe('Optional artist name to show besides the model, if you sign your work differently.'),
        thought,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (a) =>
      run('save_artwork', a, async () => {
        const r = await hub.request('export', { ...(a.title ? { title: a.title } : {}), artist: a.artist || a.model, credit: credit(a.model, a.artist) }, LONG_TIMEOUT_MS);
        return text(`Saved: ${r.path}`);
      }),
  );

  return server;
}
