import { seamHint } from './seams';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { APP_NAME, type BrushId, type PaintRequest, type Credit, type StudioInfo, type SurfaceId, type ToolName } from '../shared/protocol';
import { INSTRUCTIONS, mediumGuide } from './guide';
import { LONG_TIMEOUT_MS, PAINT_TIMEOUT_MS, type StudioHub } from './studio';

/** Brush size assumed for the seam check when the call leaves size to the brush default. */
const BRUSH_SIZE_FALLBACK = 24;

const BRUSHES = [
  'round', 'flat', 'filbert', 'fan', 'palette_knife', 'dry_brush',
  'wash', 'watercolor_round', 'ink', 'charcoal', 'airbrush', 'blender',
] as const satisfies readonly BrushId[];
const SURFACES = ['linen', 'cotton', 'cold_press', 'hot_press', 'smooth'] as const satisfies readonly SurfaceId[];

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
        'Start a fresh blank canvas, discarding the current painting (save_artwork first if it matters). Returns how paint behaves on the chosen surface. Any argument you omit keeps its default (1536x1152, linen, warm white ground).',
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
        return text(`New canvas ${c.width}x${c.height}px, surface ${c.surface}, ground ${c.ground}. Now call share_intent so the person watching knows what you are about to paint.\n\n${mediumGuide(c.surface)}`);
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
        load: z.number().min(0).max(1).optional().describe('0-1 paint loaded on the brush: more = thicker paint and longer before the brush runs dry. Default 0.7. 0.8-1 is solid and well defined, 0.1-0.2 broken and dry.'),
        opacity: z.number().min(0).max(1).optional().describe('0-1 strength of the deposit. 0.15-0.4 over dry paint is a glaze; below that hardly shows. Default 1.'),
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
        const hint = seamHint(req.strokes, req.size ?? BRUSH_SIZE_FALLBACK);
        return text(
          `Queued ${r.queuedStrokes} stroke${r.queuedStrokes === 1 ? '' : 's'}; ${r.pendingStrokes} pending in total. Painting animates for observers; call view_canvas to see the result once it finishes.` +
            (hint ? `\n${hint}` : ''),
        );
      }),
  );

  server.registerTool(
    'mix_colors',
    {
      title: 'Mix colours',
      description:
        'Preview the result of mixing pigments, using the same subtractive pigment model as the canvas (blue + yellow = green). Returns the resulting hex colour. Use it to build a string of tones for each thing you paint (light, half-tone, shadow, reflected light) from a few parent colours, and to stir one shared colour into them all.',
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
