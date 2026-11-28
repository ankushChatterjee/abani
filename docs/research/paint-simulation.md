# Paint Simulation for an AI-Driven WebGL2 Canvas

Research notes and a recommended engine design for realistic oil/acrylic (bristle streaks, impasto), watercolor (wet edges, granulation, glazing) and dry media, rendered with WebGL2 in Electron/Chromium. Target: a ~2048x1536 canvas at 60 fps while strokes animate. Strokes arrive from an API as polylines with pressure. There is no live human input, so **the whole stroke is known before it starts**. Several design choices below depend on that.

Status legend used below:
- **[verified]**: read in the primary source (paper text, official docs, or source code).
- **[secondary]**: from abstracts, third-party tutorials or forum posts.
- **[design]**: my own recommendation or derivation. It is not taken from a source.

---

## Part A: Findings from the literature and from shipping apps

### A1. Brush and paint-transfer models

#### Baxter et al., dAb (2001) and IMPaSTo (NPAR 2004)
Sources: https://gamma.cs.unc.edu/IMPASTO , https://math.vu.nl/~eliens/demo/local/documents/impasto.htm (HTML copy of the paper), https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf , Baxter dissertation https://wwwx.cs.unc.edu/~geom/papers/documents/dissertations/baxter04.pdf

[verified] The following points come from the IMPaSTo text:
- **Representation.** The canvas is a "2.5D" stack of height fields: **one active wet layer plus any number of dry layers**. Each cell stores pigment concentrations and a paint volume (height). Thin paint is about 0.001 units and thick paint about 0.1 units.
- **Brush.** A deformable brush head carries its own grid of paint attributes (volume and concentrations).
- **Bidirectional transfer (Algorithm 1).** For each cell under the brush footprint:
  - `a_c = canvasVolume * penetrationFraction` and `a_b = brushVolume`. `diff = a_b - a_c`. When diff > 0 paint flows from brush to canvas, otherwise from canvas to brush. In a given cell, paint flows in one direction only.
  - `amt = XFER_FRACTION(0.1) * (source amount) * clamp(|diff| / (1/30), 0, 1) * smoothstep(0.2, 0.3, |v_brush|)`, then clamped to `MAX_XFER_QUANTITY = 0.001`.
  - The velocity cutoff stops a brush at rest from oozing. The equal-paint cutoff damps oscillation.
  - After any transfer, concentrations are updated by **volume-weighted averaging**.
- **Advection.** A conservative upwind flux scheme moves paint volume and pigment. Velocity is `V = 0.5 * brushTangentialVelocity + (-c * grad(penetrationDepth))`, clamped to [-1, 1]. A minimum amount of paint always stays in each cell ("adhesion", so the canvas does not behave like Teflon). The brush moves at most one cell per step (CFL condition).
- **Drying.** Drying p% moves the bottom p% of the wet layer into a new dry layer.
- **Rendering.**
  - Kubelka–Munk (KM) compositing per layer. Measured spectra of 11 oil paints are reduced by Gaussian quadrature to **8 wavelengths**, which fit in two RGBA textures. The paper says RGB-only sampling produced noticeably different colors.
  - Bump mapping from the height field plus **Blinn–Phong specular** is added on top of the KM diffuse color.
- **GPU engineering.**
  - Half-float textures, one cell per texel.
  - **64x64 tiles; only dirty tiles are recomputed.** Undo is stored in an "undo texture" using texture-to-texture copies.
  - On a GeForce FX 5900, a 26x26 footprint ran at about 116 pipeline runs per second and an 88x88 footprint at about 68.

Takeaway for us: (a) store height/volume and color separately; (b) transfer in both directions, depending on relative amounts and on motion; (c) render with normal-from-height and Blinn–Phong. Full advection is not needed at our budget.

#### Chu, Baxter, Wei, Govindaraju, "Detail-Preserving Paint Modeling for 3D Brushes" (NPAR 2010)
Sources: https://microsoft.com/en-us/research/wp-content/uploads/2010/06/PaintModel_NPAR_2010.pdf , patent US9030464 https://patents.google.com/patent/US9030464

[verified] This is the single most useful paper for "smear without mud".
- **Diagnosis.** Earlier systems blurred colors for two reasons.
  - The brush and canvas grids have different resolutions, so every transfer resamples the paint.
  - More importantly, **paint that was just deposited is picked up again at the next imprint**. For a footprint N px wide, each pixel is resampled about N times, which amounts to an N-times-iterated blur. It also drives the stroke to "saturate" quickly to the brush color.
- **Fix 1: resolution-matched 2D pickup map.** The brush's picked-up paint lives in a flat bitmap at canvas resolution, sitting under the brush. It can rotate with the brush; that rotation resamples once, which is acceptable. The current footprint acts as a mask on it.
- **Fix 2: canvas snapshot buffer Ω.**
  - Ω is initialized to the canvas at stroke start. Before each imprint, Ω is refreshed everywhere *except* the region under the pickup map. Pickup reads Ω, never the live canvas.
  - At acute corners they refresh Ω fully. **If you don't need the stroke to smear over itself, update Ω only at stroke start.**
  - **Blending canvas vs. Ω** (lerp between them) is offered as an artistic "wetness" control.
- **Deposition.** The stroke color is a blend of the source color and the canvas, driven by footprint height. The source color is `lerp(intrinsic brush color, pickup-map color, f(pickup thickness))`. The exact equation glyphs did not survive PDF text extraction, so the precise form of `f` is **not verified**.
- **Streaks and ridges.** "A bump texture to modulate the brush footprint" produces color streaks. "A separate texture to drive paint thickness accumulation and removal" produces ridges.
- **Imprint spacing.** "No larger than a single pixel" to avoid edge artifacts. Their system ran in DirectX 10 HLSL, fully per-pixel on the GPU.

#### Chen, Kim, Ito, Wang, "Wetbrush: GPU-based 3D painting simulation at the bristle level" (SIGGRAPH Asia 2015)
Source: https://wanghmin.github.io/publication/chen-2015-wgb/Chen-2015-WGB.pdf

[verified]
- Individual bristles are simulated.
- Liquid near the bristles is represented by FLIP/PIC particles. Away from the bristles it is a grid or density field (Eulerian–Lagrangian hybrid), coupled through a joint pressure solve. There are bristle–particle and grid–particle liquid transfers.
- It runs at **30–110 fps on a GTX TITAN X**.
- It later shipped as an Adobe technology preview ("Project Wetbrush"; https://blog.adobe.com/en/publish/2016/12/01/peek-behind-the-sneaks-bringing-depth-to-the-digital-brush).

Too heavy for our budget. It is useful as a quality reference only.

#### Adobe / DiVerdi line of work
- "A Brush Stroke Synthesis Toolbox" (DiVerdi, 2012): https://research.adobe.com/publication/a-brush-stroke-synthesis-toolbox . [secondary] A survey chapter. It covers modelling marks by simulation (bristle brushes) or by capture, then combining them into continuous strokes.
- "Industrial-strength painting with a virtual bristle brush" (DiVerdi et al., VRST 2010): https://research.adobe.com/publication/industrial-strength-painting-with-a-virtual-bristle-brush . The bristle-brush engine behind Photoshop's bristle tips. [secondary]
- "Painting with Polygons: A Procedural Watercolor Engine" (DiVerdi, Krishnaswamy, Měch, Ito, IEEE TVCG 19(5) 2013): https://research.adobe.com/publication/a-procedural-watercolor-engine . [secondary]
  - Vector strokes made of many polygonal splats. A procedural "pigment advection" walk moves the splat vertices.
  - Resolution-independent, and fast enough for tablets.
  - A follow-up (Benjamin, DiVerdi, Finkelstein, 2014, https://pixl.cs.princeton.edu/pubs/Benjamin_2014_PWT/tripaint.pdf) notes the polygons are costly to render.
- "RealBrush: Painting with Examples of Physical Media" (Lu et al., SIGGRAPH 2013): https://research.adobe.com/publication/realbrush-painting-with-examples-of-physical-media , https://gfx.cs.princeton.edu/pubs/Lu_2013_RPW/Lu_2013_RPW.pdf . [verified, abstract level]
  - A data-driven method: scanned single strokes, overlapping pairs and smudges are used to synthesize new strokes along a path.
  - Lesson: **real scanned stroke textures make excellent bristle and dry-brush profiles**. A cheap version is to use scanned 1D/2D streak textures as the "bristle profile" in our engine.

#### Commercial and open-source engines

**Krita: Color Smudge engine** (https://docs.krita.org/en/reference_manual/brushes/brush_engines/color_smudge_engine.html). [verified]
- **Smearing mode** copies the area under the *previous* dab position into the new position, which gives an oil-like drag. Lower spacing gives a smoother result.
- **Dulling mode** samples a color under each dab (Smudge Radius is a % of brush size, up to 300%). It fills the dab with that color, then applies the brush color and opacity, and it preserves the dab shape.
- **Color Rate** sets how much of the foreground color mixes into the smudge. **Smudge Length** sets how strongly smudging happens.
- **Paint Thickness (Krita 5).**
  - A "lightness" brush tip is painted into a **separate height map**. The height map is discarded when you switch brush engines, layers or tools.
  - It has two modes: Overwrite (the new lightness replaces the stored height) and Paint-over (the new value blends with the stored height according to Smudge Length).
  - This is exactly the "bristle tip as heightmap" trick. Related tutorial: https://docs.krita.org/en/tutorials/krita-brush-tips/bristle_from_heightmap_brush_tip.html

**Krita: Bristle engine** (https://docs.krita.org/reference_manual/brushes/brush_engines/bristle_engine.html). [verified]
- Simulates individual bristles.
- **Ink depletion** runs paint out over drawing time; a curve sets the speed, and opacity and saturation can each fade.
- **Soak ink** makes the bristles take on the colors of the first area they touch.

**Krita: tiles and undo.** [verified in source]
- Tiles are 64x64 (`__TILE_DATA_WIDTH 64` in `libs/image/tiles3/kis_tile_data_interface.h`, https://invent.kde.org/graphics/krita).
- Copy-on-write tile sharing. **Undo swaps old tiles back in** (https://lxr.kde.org/source/graphics/krita/libs/image/tiles3/kis_tiled_data_manager.h , https://lxr.kde.org/source/graphics/krita/libs/image/kis_transaction_data.h).

**MyPaint / libmypaint** (https://github.com/mypaint/libmypaint , settings https://github.com/mypaint/libmypaint/blob/master/brushsettings.json , docs https://docs.drawpile.net/help/draw/mypaint). [verified in source]
- **Dab model.** Defaults: `dabs_per_actual_radius = 2.0`, which means spacing = radius/2 = **25% of diameter**. `hardness = 0.8`, `anti_aliasing = 1.0` (about 1 px feather). Ellipse ratio and angle per dab. Offset-by-speed, tracking noise, and fine and gross speed inputs with filters.
- **Smudge** (`update_smudge_color` / `apply_smudge` in `mypaint-brush.c`).
  - The brush keeps a smudge color (and up to 256 "smudge buckets").
  - Each dab: `update_factor = max(0.01, smudge_length)`. The canvas is resampled only when a "recentness" value decays below a threshold. The code comments that `get_color()` costs about as much as a dab, so it is called at most every second dab.
  - The new smudge color is `mix(prevSmudge, sampled, update_factor)` using spectral WGM mixing (or a linear legacy path).
  - The dab color is `mix(brushColor, smudgeColor, smudge)`.
  - `smudge_radius_log` scales the sampling radius (0 = brush radius, +0.7 is about 2x, +1.6 about 5x).
- **Pigment/spectral mode.** `paint_mode` defaults to 1.0, "Subtractive spectral color mixing". Colors are upsampled to about **10 spectral channels**, and mixing uses a **weighted geometric mean (WGM)** of reflectances. [secondary: the 10-channel and WGM details come from the hokusai-core port docs, https://docs.rs/crate/hokusai-core/0.3.0/source/src/spectral.rs , and libmypaint brushmodes.c comments]
- **Surface.** Fixed-size tiles with an atomic begin/end that tracks a dirty bbox. Pixels are fix15 premultiplied. The exact `MYPAINT_TILE_SIZE` constant was **not confirmed** in this session; it is believed to be 64.

**Procreate: Wet Mix** (https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings). [secondary: slider semantics come from third-party tutorials]
- Dilution: water, which lowers opacity.
- **Charge**: paint load at stroke start, which runs out over a long stroke.
- **Attack**: how much paint sticks to the canvas.
- **Pull**: how much the brush drags existing paint.
- **Grade**: texture contrast. Plus wetness jitter.
- This is the same "load / deposit / pickup" triad as IMPaSTo, exposed as sliders.

**ArtRage oils** (https://www.artrage.com/manuals/natural-media-tools/oil-paint-settings/). [secondary]
- Pressure, **Loading**: 100% is effectively infinite paint, and low loading gives dry brush.
- **Thinners**: solvent, which gives a thinner and runnier film, less impasto, and more blending.
- Insta-Dry; Auto-Clean.
- The paint has real thickness and is lit, with gloss.

**Corel Painter Thick Paint** (https://product.corel.com/help/Painter/540230868/Main/EN/Win-Documentation/Corel-Painter-Thick-Paint-Brush-controls.html). [secondary]
- Bristle density, **clumpiness** (random per-bristle thickness variance, so bristles bunch together), **paint load** with an Infinite Paint option, and pickup from the canvas.
- Paint has volume and is displaced.

**Rebelle (Escape Motions)** (https://en.wikipedia.org/wiki/Rebelle_(software) , manual https://www.escapemotions.com/products/rebelle/documents/Rebelle_Manual_v.4.0.pdf). [secondary]
- A multi-layer watercolor "sandbox" with a Navier–Stokes-based fluid simulation, plus wetting, drying and re-wetting.
- Canvas tilt makes drips ("DropEngine" in v3). An **Absorbency** setting controls how fast washes dry.
- Oils and mixed wet/dry media were added in v4.

### A2. Impasto rendering (height field to shading)
Combining IMPaSTo [verified], Chu 2010 [verified], Krita Paint Thickness [verified], and standard bump-mapping practice:
1. **Store** a scalar thickness `h` per texel, separate from color. Store the paper/canvas height `p` separately, procedural and static.
2. **Surface height** `S = p * paperAmp * exp(-h / fillDepth) + h`. Thick paint fills the canvas tooth and hides the weave; thin paint keeps it. [design]
3. **Normal** from central differences or Sobel on S: `n = normalize(vec3(-dSdx * k, -dSdy * k, 1))`. Optionally pre-smooth h by 1 px to avoid aliasing on dab edges.
4. **Diffuse.** Use Lambert normalized so a flat surface keeps its albedo: `diff = mix(1.0, dot(n, L) / L.z, strength)`. This preserves the painted colors, which matters for "what the agent picked".
5. **Specular.** Blinn–Phong (IMPaSTo) with gloss per medium: wet oil is glossy, dry acrylic is satin, watercolor and charcoal are matte, graphite has a slight sheen.
6. **Cavity/AO.** `ao = 1 - k * max(0, blur(S) - S)`, using a mip level or a small blur of S. This darkens the valleys between bristle ridges and the canvas interstices.
7. **Canvas weave bump** comes through the same normal computation, because S includes the paper height.

### A3. Watercolor

#### Curtis, Anderson, Seims, Fleischer, Salesin, "Computer-Generated Watercolor" (SIGGRAPH 97)
Sources: https://grail.cs.washington.edu/projects/watercolor/ , https://grail.cs.washington.edu/projects/watercolor/paper_tiny.pdf , https://www.cs.princeton.edu/courses/archive/fall00/cs597b/papers/curtis97.pdf

[verified] The following points come from the paper text:
- **Three layers.**
  - Shallow-water layer: velocity u, v, pressure p, suspended pigment g_k, and a wet-area mask M.
  - Pigment-deposition layer d_k.
  - Capillary layer: saturation s, capacity c.
- **Paper.** Height field `h` in (0, 1) from pseudo-random processes. Capacity `c = h * (c_max - c_min) + c_min`. The slope of h perturbs the flow, which produces streaks parallel to the flow.
- **Main loop**, each time step: MoveWater, MovePigment, TransferPigment, CapillaryFlow.
- **Edge darkening.**
  - Blur the wet mask with a KxK Gaussian to get M'.
  - Remove water near edges: `p -= eta * (1 - M') * M`, with **K = 10 and eta in [0.01, 0.05]**.
  - The lower pressure at edges causes outward flow that carries pigment to the rim. Physically, evaporation at a pinned contact line is replenished from the interior.
- **Pigment adsorption and desorption (granulation).** Each pigment has density ρ, staining power ω and granulation γ:
  ```
  down = g * (1 - h*γ) * ρ
  up   = d * (1 + (h-1)*γ) * ρ / ω
  (clamped so d, g stay <= 1);  d += down - up;  g += up - down
  ```
  Valleys (low h) receive more deposit, which is the granulation effect.
- **Backruns.**
  - Water is absorbed into the capillary layer at rate α (min(α, c - s)).
  - It diffuses to neighbors while `s > ε` (source minimum) and `s_neighbor > δ` (receiver minimum).
  - The wet mask expands where `s > σ`. Varying capacity per pixel gives **branching fronts**.
- **Dry brush.** Exclude from the wet mask any pixel whose paper height is below a threshold. This is the same "threshold on paper height" idea we use for all dry media.
- **KM optical compositing.**
  - For each pigment, the user picks the RGB of a unit-thickness layer over white (R_w) and over black (R_b). K and S are derived per channel:
    `a = 0.5*(R_w + (R_b - R_w + 1)/R_b)`, `b = sqrt(a^2 - 1)`,
    `S = (1/b) * arccoth((b^2 - (a - R_w)(a - 1)) / (b(1 - R_w)))`, `K = S(a - 1)`.
  - Layer reflectance and transmittance:
    `c = a*sinh(bSx) + b*cosh(bSx)`, `R = sinh(bSx)/c`, `T = b/c`.
  - Stacking: `R = R1 + T1^2 R2 / (1 - R1 R2)`, `T = T1 T2 / (1 - R1 R2)`.
  - This handles opaque, transparent and interference-like paints with 3 RGB coefficients.

#### Chu & Tai, "MoXi: Real-Time Ink Dispersion in Absorbent Paper" (SIGGRAPH 2005)
Sources: https://history.siggraph.org/?p=113877 , sketch PDF https://history.siggraph.org/wp-content/uploads/2023/01/2005-Talsk-Chu_MoXi-Real-Time-Ink-Dispersion-in-Absorbent-Paper.pdf

[verified, sketch level]
- A **lattice Boltzmann** flow model for percolation in disordered media (paper), fully on the GPU.
- **4 RGBA textures = 16 data fields** for the LBE (D2Q9-style distributions plus extras). Updated by fragment programs with render-to-texture.
- Pinning sites stop the ink front. The CPU runs the brush simulation.

The exact collision and streaming constants were **not extracted** in this session. Beautiful feathery ink fronts, but it needs several full-res passes per step. Use it only as a premium "sumi ink" mode.

#### Montesdeoca et al. (real-time watercolor stylization, NPAR 2016/2017, thesis 2019)
Sources: https://diglib.eg.org/handle/10.2312/npar2017a02 , https://diglib.eg.org/items/04e538f6-baa7-486c-983a-830992c758d9/full

[secondary] Image-space recipes: **gradient edge darkening** (blur the pigment-density mask, then darken where density minus blurred density is high), substrate granulation, substrate distortion, **dry-brush** (threshold against the substrate height) and gaps and overlaps. This confirms that cheap blur-based approximations read convincingly as watercolor.

#### Cheap real-time recipe (what we will do) [design, derived from Curtis + Montesdeoca]
- Keep a **wet layer**: water amount `w` and suspended pigment `g` (as optical density, RGB).
- Each frame, over the wet bounding box only:
  1. **Diffuse.** Run 1–3 iterations of a 5-tap flux diffusion. Flux between cells is gated by both cells being wet and modulated by paper capacity noise, which gives irregular fronts and blooms.
  2. **Edge flow.** Blur the wet mask (half res, separable, radius about 6 px) to get M'. Advect pigment along `-grad(M')`, which points outward. Boost deposition where `M - M'` is large, which gives dark rims.
  3. **Deposit.** `dep = g * rate * (1 + gran * (0.5 - paper) * 2)` per channel. Valleys catch more pigment.
  4. **Evaporate.** `w -= evap * dt * (0.5 + 0.5 * paperCapacity)`. When `w < wMin`, flush all remaining g into the deposit, which gives a hard edge at the drying front.
  5. **Glaze.** Deposited pigment accumulates as optical density, which is multiplicative transmittance. That is Beer–Lambert, the transparent limit of KM: layers multiply and do not mix muddily.
- **Backruns ("cauliflowers")** come for free when a new wet dab lands on a damp (low-w) region. Water flows into the drier cells, outward advection pushes pigment to the moving front, and that front dries with a dark rim.

### A4. Canvas and paper texture (procedural)
Sources: Modo Weave procedural (https://learn.foundry.com/modo/content/help/pages/shading_lighting/shader_items/weave.html): rows and columns crossing over/under, a "roundness" thread profile from flat to tubular, and sine plus noise disturbance of threads. Stefan Gustavson's webgl-noise (https://github.com/stegu/webgl-noise) provides simplex and cellular noise in GLSL. Curtis 1997 uses a pseudo-random paper height plus capacity. [secondary for the weave; the recipes below are design]

**Linen/cotton canvas** (bake once into an R16F texture at init):
```glsl
// p in canvas pixels. period ~ 7px (fine linen at 2048 wide) .. 11px (cotton duck)
float hash11(float n){ return fract(sin(n*127.1)*43758.5453); }
float vnoise1(float x){ float i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(hash11(i), hash11(i+1.), f); }

float canvasWeave(vec2 p, float period){
  // gentle thread wander (linen is irregular, cotton less so)
  vec2 q = p / period;
  q.x += 0.18 * (snoise(vec2(p.y*0.015, 3.1)) );   // warp threads wobble horizontally
  q.y += 0.18 * (snoise(vec2(p.x*0.015, 7.7)) );   // weft threads wobble vertically
  vec2 cell = floor(q), f = fract(q);
  // per-thread thickness ("slubs" in linen): varies along the thread
  float warpT = 0.75 + 0.35 * vnoise1(cell.x*1.7 + q.y*0.08) ;
  float weftT = 0.75 + 0.35 * vnoise1(cell.y*1.3 + q.x*0.08 + 50.);
  // rounded thread cross-sections (roundness ~ exponent 0.5..0.8)
  float warp = pow(max(sin(3.14159*f.x),0.), 0.6) * warpT;   // thread running along y
  float weft = pow(max(sin(3.14159*f.y),0.), 0.6) * weftT;   // thread running along x
  // over/under: plain weave alternates every cell
  bool warpOnTop = mod(cell.x + cell.y, 2.0) < 1.0;
  // the thread on top also bulges along its length (arches over the crossing)
  float warpArch = 0.55 + 0.45*sin(3.14159*f.y);
  float weftArch = 0.55 + 0.45*sin(3.14159*f.x);
  float h = warpOnTop ? max(warp*warpArch, weft*0.55) : max(weft*weftArch, warp*0.55);
  // fibre fuzz + gesso fill (primed canvas is smoother)
  h += 0.08 * snoise(p*0.9) + 0.04*snoise(p*2.3);
  return clamp(h, 0., 1.);
}
// primed canvas: h = mix(h, 0.5, 0.35) ; gesso softens the weave
```

**Cold-press watercolor paper:**
```glsl
float coldPress(vec2 p){
  // worley F1 gives rounded "felt marks"; invert so cells are bumps
  float w1 = 1.0 - smoothstep(0.0, 1.0, worleyF1(p / 14.0));   // big bumps ~14px
  float w2 = 1.0 - smoothstep(0.0, 1.0, worleyF1(p / 6.0 + 17.)); // medium
  float f  = fbm(p / 3.0, 4);                                   // fine tooth
  float fib = snoise(vec2(p.x*0.6, p.y*0.08)) * 0.5 + snoise(vec2(p.x*0.08,p.y*0.6))*0.5; // fibres
  float h = 0.45*w1 + 0.25*w2 + 0.2*f + 0.1*fib;
  return clamp(h*1.1 - 0.05, 0., 1.);
}
// hot-press: scale amplitude by 0.3 and drop w1. rough: big bump size 22px, amplitude 1.3.
// capacity (for watercolor): c = mix(cMin, cMax, h), with cMin=0.3, cMax=0.7
```
Drawing paper for charcoal and pencil uses cold-press with stronger fine fbm (the "tooth"), or laid lines: add `0.15*sin(p.y*0.9)`.

### A5. Performance techniques in WebGL2

- **Float render targets.** [verified]
  - `RGBA16F` and `RGBA32F` (and R/RG variants) are color-renderable in WebGL2 only after `EXT_color_buffer_float` is enabled (https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float). `EXT_color_buffer_half_float` also covers 16F.
  - **Blending 32-bit float targets requires `EXT_float_blend`**, and support for color_buffer_float does not imply float_blend (https://developer.mozilla.org/docs/Web/API/EXT_float_blend).
  - Half-float blending is the safe path. Electron/Chromium on desktop has both, but query them and fall back.
  - Half-float precision is about 3 decimal digits: around 1.0 the step is 2^-10 ≈ 0.001. **Tiny increments vanish.** Keep per-dab increments ≥ 0.002 relative to the stored value, or add ±0.5-ulp blue-noise dither to what you write (stochastic rounding). [design]
- **Feedback loops.** [verified via Khronos list and forum threads]
  - Sampling a texture that is attached to the current draw framebuffer is `INVALID_OPERATION` ("Feedback loop formed between Framebuffer and active Texture").
  - Chrome checks **all samplers of the bound program**, not only the ones the draw reads. So make sure the canvas textures are not bound to *any* unit while drawing into them.
  - texelFetch does not bypass this check. Workarounds: ping-pong, copy the region first (`blitFramebuffer` or `copyTexSubImage2D` of only the dirty rect), or use fixed-function blending so that you never need to read the destination.
- **Avoid reading the destination.** [design; the main design lever]
  - Many paint ops can be written as `dst' = src + dst*(1 - a)`: `blendFuncSeparate(ONE, ONE_MINUS_SRC_ALPHA, ZERO, ONE)`. That form covers lerp-to-color (cover), additive density (glaze), and height add-plus-remove.
  - Then **all dabs of a frame can be drawn in one instanced call** without ping-pong.
  - The only thing that must "see previous dabs" is the *brush reservoir* (what the brush carries). That is tiny data and is handled separately (see B3).
- **Snapshot instead of feedback (Chu's Ω).** Pickup reads a snapshot copy taken at stroke start. This avoids feedback loops and the re-pickup blur at the same time. Since the API gives the whole polyline, the **stroke bbox is known up front**, so blit just that rect once.
- **Scissor / dirty rects.** Scissor every pass to the union of this frame's dab bboxes, or to the wet-layer bbox for the watercolor sim. Recompute the display only for dirty tiles, or just redraw the whole screen; a full-screen pass is about 1 ms.
- **Tiles.**
  - Krita uses 64x64 tiles with copy-on-write [verified]; IMPaSTo uses 64x64 with dirty-tile recompute and an undo texture [verified]; MyPaint uses fixed tiles with a dirty bbox [verified].
  - On the GPU, keep **single full-size textures** (2048x1536 fits easily) and use a **128x128 tile grid only for bookkeeping**: dirty flags, undo snapshots, and wet-layer activity.
- **Undo by tile snapshots.**
  - Before a stroke, blit the touched tiles of (color, mat, wet) into a pooled atlas texture (e.g. 2048x2048 RGBA16F atlases = 256 tiles each). Undo blits them back.
  - Per tile per texture at RGBA16F: 128 KB. Evict old history to CPU with async `readPixels` into a PIXEL_PACK buffer plus `fenceSync`.
- **Instancing.** One dynamic VBO of per-dab attributes (position, tangent, radius, pressure, dab index, seed, alpha, ...), `drawArraysInstanced(TRIANGLE_STRIP, 0, 4, nDabs)`. The vertex shader builds an oriented quad.
- **Accumulation math (important).**
  - With spacing s and diameter D, each pixel is hit by about `n = D/s` dabs.
  - To reach a target per-stroke coverage `A`, use a per-dab alpha `a = 1 - (1 - A)^(1/n)`.
  - To reach a target thickness T, use `d = T/n`.
  - Without this correction, low-spacing bristle brushes saturate instantly.

### A6. Stroke quality
- **Centripetal Catmull–Rom** (α = 0.5) is the only parameterization in the family that guarantees no cusps or self-intersections within a segment (Yuksel, Schaefer, Keyser 2011: https://cemyuksel.com/research/catmullrom_param/ , https://people.engr.tamu.edu/schaefer/research/catmull_rom.pdf). [verified]
  - Knots are spaced by `|P_{i+1} - P_i|^0.5`.
  - Interpolate pressure with the same parameter. Then resample by arc length (build a LUT of about 8 subsamples per segment).
- **Pressure curves.** `size = r0 * mix(sizeMin, 1, pow(p, gS))`, `flow = mix(flowMin, 1, pow(p, gF))`, `contactDepth = pow(p, gC)`. [design]
  - Typical values: gS = 0.7, gF = 1.3 (light touch is much more transparent), gC = 1.0.
  - Taper: `size *= smoothstep(0, taperIn, u) * smoothstep(L, L - taperOut, u)`.
- **Velocity.** Agents can send a duration or speed. Faster strokes mean less deposit (thinner, more dry-brush) and longer smears, as with MyPaint speed inputs [verified as a concept]. Use `speedN = clamp(speed / refSpeed, 0, 2)`, `flow *= mix(1, 0.6, speedN/2)`, `contactDepth *= mix(1, 0.75, speedN/2)`. [design]
- **Bristle streaks.**
  - A 1D per-brush noise profile across the brush width, carried along the stroke by indexing it with the across-stroke coordinate v. It is constant along u, so streaks are continuous lines (Chu's "bump texture modulating the footprint").
  - Let it evolve slowly with u: `profile(v, u) = texture(bristleTex, vec2(v, u * 0.002))`, so bristles split and merge.
- **Paint depletion.** Per-bristle load decays with distance; Procreate "Charge", ArtRage "Loading" and the Krita bristle "ink depletion" model this. Different bristles deplete at different rates, so the stroke end breaks into dry streaks.
- **Dry brush.** Deposit only where `surfaceHeight > 1 - contactDepth` (soft threshold). Light pressure or low load touches only weave and tooth peaks (Curtis's drybrush and Montesdeoca's dry-brush both threshold against substrate height).

### A7. Color mixing in RGB-only storage
- **Spectral.js** (Ronald van Wijnen, **MIT**, https://github.com/rvanwijnen/spectral.js). [verified in source]
  - Upsamples linear RGB to a **38-band reflectance** curve from 7 basis spectra (white, cyan, magenta, yellow, red, green, blue).
  - Mixes with single-constant KM: `KS = (1-R)^2/(2R)`, `R = 1 + KS - sqrt(KS^2 + 2KS)`, with concentrations weighted by `factor^2 * tintingStrength^2 * luminance`.
  - Ships a GLSL version. Too costly per pixel per dab, but fine **per bristle in the reservoir pass** (64–128 evaluations).
- **Mixbox** (Sochorová & Jamriška, SIGGRAPH Asia 2021, https://github.com/scrtwpns/mixbox). [verified]
  - A latent space of 4 primary-pigment concentrations (Phthalo Blue, Quinacridone Magenta, Hansa Yellow, Titanium White) plus an RGB residual. A GLSL path with a LUT texture.
  - **License: CC BY-NC 4.0. Commercial use needs a license from the authors.**
- **MyPaint pigment mode** uses a weighted geometric mean of spectral reflectances (about 10 bands) [secondary].
- **Cheap blend-compatible trick** [design]: store color as **optical density `D = -ln(R)`** (linear reflectance R, clamped ≥ 1/1024). Then:
  - A *lerp in D* is a weighted geometric mean of reflectance, i.e. MyPaint-style WGM in 3 bands. Blue (0.1, 0.2, 0.8) mixed 50/50 with yellow (0.9, 0.8, 0.1) gives (0.30, 0.40, 0.28), which is green. Linear RGB would give grey (0.5, 0.5, 0.45). White mixed 50/50 with black (0.02) gives 0.14 linear (about 0.41 sRGB), a plausible mid grey.
  - *Adding D* is transparent glazing (Beer–Lambert).
  - Both are the same blend equation `src + dst*(1-a)`, so mixing and glazing stay on fixed-function blending.

---

## Part B: Recommended engine design

### B1. Principles
1. **One dab engine** with a parameter block per brush type. Media differ only in parameters and in which target (canvas or wet layer) they deposit into.
2. **Never read the destination in the deposit pass.** All canvas writes use `blendFuncSeparate(ONE, ONE_MINUS_SRC_ALPHA, ZERO, ONE)`, so every dab of a frame goes in **one instanced draw**.
3. **What the brush carries is computed separately** in a tiny "reservoir scan" pass that reads Ω (a stroke-start snapshot). It runs per bristle, not per pixel. This gives smearing, pickup and depletion with streak detail preserved (Chu 2010).
4. **Color as optical density D**, so subtractive-looking mixing and glazing both work under fixed-function blending.
5. Watercolor gets a small **wet-layer simulation** that runs only where something is wet.
6. Lighting (impasto, weave, gloss) happens only in the **display pass**.

### B2. Textures (2048x1536 unless noted)
| Name | Format | Channels | Notes |
|---|---|---|---|
| `colorTex` | RGBA16F | rgb = optical density D (0 = paper-white, about 7 = black); a = medium id/gloss (written only by the dab pass, see below) | Initialized to D of the ground color (e.g. off-white gesso, R = 0.86, so D = 0.15) |
| `matTex` | RGBA16F | r = paint thickness h (px-equivalent units, 0..~6); g = openness/wetness of body paint (1 = fresh oil, 0 = dry); b = gloss (0..1); a = untouched | Written with the same blend equation; the alpha *output* is used as the "removal" factor |
| `omegaColor`, `omegaMat` | RGBA16F | snapshot of the above | `blitFramebuffer` of the stroke bbox at stroke start |
| `wetA`, `wetB` | RGBA16F | rgb = suspended pigment density g (in D units); a = water w (0..1) | Ping-pong, simulated only inside `wetBBox` |
| `wetMaskBlur` | RG16F, half-res (1024x768) | r = blurred wet mask M' | 2 separable passes per frame while wet |
| `paperTex` | RG16F | r = height p (0..1), g = capacity c | Baked once (weave or paper shader) |
| `bristleTex` | R16F, 256 x 64 | across-brush profile (x), slow evolution along stroke (y) | Per brush, generated from a seed |
| `reservoirTex` | RGBA16F, NB x 1 (NB = 64 or 128) | rgb = carried D, a = carried load | Per active stroke |
| `scanTex` | RGBA16F, NB x (maxDabsPerFrame + 1) | per-bristle deposit color/load for each dab this frame; last row = new reservoir | Per stroke per frame |
| undo atlas | RGBA16F 2048² pages | 128² tiles | Pooled |

GPU memory is about 25 MB per full RGBA16F texture, about 170 MB in total. That is fine on desktop.

`colorTex.a` / `matTex.a` stay intact because the alpha blend factors are (ZERO, ONE).

### B3. Per-frame pipeline
For each animating stroke, advance its arc-length cursor by `speed * dt`, then emit the dabs whose u is below the cursor (typically 5–60 dabs per frame).

**Stroke start (once):**
1. Resample the polyline: centripetal Catmull–Rom, then arc-length LUT, then dab list with spacing `s = max(0.75 px, spacingFrac * diameter(u))`. Compute the bbox, inflated by the maximum radius plus 4 px.
2. Snapshot the undo tiles for the bbox.
3. Blit the bbox of `colorTex`/`matTex` into `omegaColor`/`omegaMat`.
4. Initialize the reservoir: `rgb = D_paint`, `a = load * bristleLoad(b)`. For the blender brush, `a = 0`.

**Each frame:**
1. **Reservoir scan pass** (target `scanTex`, viewport NB x (n+1), no blending).
   - The fragment at (b, k) replays dabs 0..k of this frame for bristle b, starting from `reservoirTex[b]`.
   - O(n²) per bristle; for n ≤ 64 and NB = 128 that is about 260k cheap iterations, which is trivial.
   - Row n writes the end state, which is copied back to `reservoirTex`.
2. **Deposit pass** (MRT: `colorTex`, `matTex`; blend `ONE, ONE_MINUS_SRC_ALPHA, ZERO, ONE`).
   - One `drawArraysInstanced` for all n dabs, scissored to their union bbox.
   - The fragment reads `omegaMat`, `paperTex`, `bristleTex` and `scanTex`, and **never reads `colorTex`/`matTex`**.
3. **Watercolor brushes** deposit into `wetA` instead, with additive blend (output alpha 0, same blend func).
4. **Wet sim** (only if `wetBBox` is non-empty), scissored to `wetBBox`:
   1. Mask blur, 2 passes at half res.
   2. 2 iterations of `wetA → wetB` (no blend), swapping between iterations.
   3. Deposit-apply pass into `colorTex`, additive, with the same formula as the sim's deposit term evaluated on the pre-step state. If `OES_draw_buffers_indexed` is available, steps 2 and 3 can be merged into one MRT pass, with blending enabled only on the colorTex draw buffer.
   4. Shrink `wetBBox` when the reduction (CPU-side tracking by tile, or a 1-pixel mip reduction every 0.5 s) shows tiles are dry.
5. **Display pass.** Full screen (or dirty tiles) into the default framebuffer.

**Drying of body paint (oil/acrylic `matTex.g`).** A lazy pass over dirty tiles at about 2 Hz: `g *= exp(-dt / tauDry)`, with `tauDry` of 20 s for acrylic and effectively infinite for oil (expose a "dry now" API). Openness gates pickup, so dried paint cannot be smeared but keeps its relief.

### B4. Reservoir scan shader (what the brush carries)
```glsl
#version 300 es
precision highp float;
uniform sampler2D reservoirTex;   // NB x 1
uniform sampler2D omegaColor, omegaMat, paperTex;
uniform sampler2D dabData;        // n x 2 RGBA32F: (pos.xy, tangent.xy), (radius, pressure, contactDepth, u)
uniform int   NB;
uniform vec2  canvasSize;
uniform float pickupRate;     // fraction of available wet paint lifted per dab (0..1)
uniform float depositRate;    // fraction of carried load laid down per dab
uniform float reloadRate;     // >0: "infinite paint"-like slow recharge toward own color
uniform vec3  ownD;           // brush paint color in optical density
uniform float ownLoad;        // nominal full load
uniform float depletion;      // extra load loss per dab (solvent/absorption), e.g. 0.0..0.01
out vec4 o;

void main(){
  int b = int(gl_FragCoord.x);
  int k = int(gl_FragCoord.y);                     // row k = deposit for dab k; row n = final state
  vec4 res = texelFetch(reservoirTex, ivec2(b,0), 0);  // rgb=D, a=load
  float vb = (float(b)+0.5)/float(NB)*2.0 - 1.0;   // across-brush coordinate -1..1
  vec4 dep = vec4(0);
  for(int j=0; j<=k; ++j){
    vec4 A = texelFetch(dabData, ivec2(j,0), 0);
    vec4 B = texelFetch(dabData, ivec2(j,1), 0);
    vec2 perp = vec2(-A.w, A.z);
    vec2 pos  = A.xy + perp * vb * B.x * 0.9;      // bristle contact point
    vec2 uv   = pos / canvasSize;
    vec3  cD  = textureLod(omegaColor, uv, 0.).rgb;
    vec4  cM  = textureLod(omegaMat,  uv, 0.);
    float contact = B.z;                            // from pressure curve
    // paint available to pick up: wet body paint only
    float avail = cM.r * cM.g * contact;
    float pick  = pickupRate * avail;
    // volume-weighted mix in D space (WGM); swap in spectral_mix() for richer hue mixing
    float newLoad = res.a + pick;
    res.rgb = (res.rgb*res.a + cD*pick) / max(newLoad, 1e-4);
    // "dulling"-style color take-up even where there is no thick paint (blender/smudge):
    // treat thin paint as a small volume
    res.a = newLoad;
    // reload toward own paint (Procreate 'charge'/ArtRage 'loading' = 100%)
    res.rgb = mix(res.rgb, ownD, reloadRate);
    res.a   = mix(res.a, ownLoad, reloadRate);
    // deposit
    float d = depositRate * res.a * contact;
    if (j==k) dep = vec4(res.rgb, d);
    res.a = max(0., res.a - d - depletion);
  }
  int n = textureSize(dabData,0).x;
  o = (k==n) ? res : dep;   // the host copies row n back to reservoirTex
}
```
Notes [design]:
- `res.rgb` mixing is in D (WGM). For prettier pigment mixing, replace the line with `spectral_mix()` from spectral.js (MIT) on the linear colors `exp(-D)`. The pass is per bristle, so the 38-band cost is irrelevant.
- Because Ω is the **stroke-start snapshot**, the brush never re-picks paint it just laid. This is Chu's fix, and it keeps streaks crisp. The trade-off is that a stroke cannot smear *itself* when it loops over its own path. If an agent stroke ever needs that, refresh the Ω bbox every M dabs *excluding* a disc around the current brush. In practice it is not needed.
- **Concurrent strokes:** give each stroke its own Ω region. Running strokes one after another is simplest, but the overlap is benign either way.

### B5. Deposit shader (one instanced draw per frame)
```glsl
// ---- vertex ----
#version 300 es
layout(location=0) in vec2 corner;          // (-1,-1)..(1,1) strip
layout(location=1) in vec4 iPosTan;         // pos.xy, tangent.xy
layout(location=2) in vec4 iRad;            // radius, pressure, contactDepth, u (arc length px)
layout(location=3) in vec4 iMisc;           // alpha(flow per dab), thick(per dab), dabRow(k), seed
uniform vec2 canvasSize; uniform float aspect;  // footprint length/width (flat brush < 1)
out vec2 vLocal; out vec2 vCanvas; flat out vec4 vRad; flat out vec4 vMisc; flat out vec2 vTan;
void main(){
  vec2 t = iPosTan.zw, n = vec2(-t.y, t.x);
  float r = iRad.x;
  vec2 local = corner * vec2(r*aspect, r) * 1.15;          // pad for soft edge
  vec2 p = iPosTan.xy + t*local.x + n*local.y;
  vLocal = local / vec2(r*aspect, r);                       // -1..1 footprint space (x along, y across)
  vCanvas = p; vRad = iRad; vMisc = iMisc; vTan = t;
  gl_Position = vec4(p / canvasSize * 2. - 1., 0, 1);
}

// ---- fragment ----
#version 300 es
precision highp float;
uniform sampler2D omegaMat, paperTex, bristleTex, scanTex;
uniform vec2  canvasSize;
uniform int   shape;        // 0 round, 1 flat, 2 filbert, 3 fan, 4 knife, 5 gaussian
uniform float hardness;     // 0..1
uniform float bristleAmt;   // streak contrast 0..1
uniform float hidePower;    // 1 = opaque cover, 0 = pure glaze
uniform float glazeK;       // density multiplier for glaze part
uniform float paperAmp, contactSoft;
uniform float ridgeEdge;    // impasto ridge at footprint edges
uniform float scrape;       // knife/blender height removal 0..1
uniform float flatten;      // knife: target plane height factor
uniform float grainAmt;     // dry media grain contrast
uniform float gloss;        // gloss to write
uniform int   NB;
in vec2 vLocal; in vec2 vCanvas; flat in vec4 vRad; flat in vec4 vMisc; flat in vec2 vTan;
layout(location=0) out vec4 oColor;   // -> colorTex
layout(location=1) out vec4 oMat;     // -> matTex

float footprint(vec2 q){
  float r;
  if (shape==0) r = length(q);                                       // round
  else if (shape==1) r = max(abs(q.x)*1.0, abs(q.y));                 // flat (rectangle; aspect via VS)
  else if (shape==2) r = length(vec2(q.x, q.y*0.85)) * (1.0 + 0.25*max(0.,abs(q.y)-0.6)); // filbert
  else if (shape==3) r = length(q);                                   // fan (gaps come from bristles)
  else if (shape==4) r = max(abs(q.x), abs(q.y));                     // knife
  else return exp(-4.0*dot(q,q));                                     // gaussian (airbrush)
  float e = mix(0.35, 0.02, hardness);
  return 1.0 - smoothstep(1.0 - e, 1.0, r);
}

void main(){
  vec2 uv = vCanvas / canvasSize;
  float m = footprint(vLocal);
  if (m <= 0.002) discard;
  float across = vLocal.y*0.5 + 0.5;              // 0..1 across the brush
  float u = vRad.w;                               // arc length (px)
  // --- bristle streak profile, constant along the stroke, slowly evolving
  float prof = texture(bristleTex, vec2(across, u*0.0015)).r;      // 0..1
  float bristle = mix(1.0, smoothstep(0.15, 0.85, prof), bristleAmt);
  // --- carried paint for this bristle at this dab
  int bi = clamp(int(across*float(NB)), 0, NB-1);
  vec4 carry = texelFetch(scanTex, ivec2(bi, int(vMisc.z)), 0);    // rgb=D, a=deposit load
  // --- contact / dry-brush: compare brush depth with surface height (paper tooth + existing paint)
  float paperH = texture(paperTex, uv).r;
  float paintH = texture(omegaMat, uv).r;
  float surf = paperH*paperAmp*exp(-paintH/0.6) + min(paintH, 1.0);   // normalized-ish height
  float depth = vRad.z;                                              // 0..1 from pressure
  float loadF = clamp(carry.a * 4.0, 0., 1.);                        // low load -> dry brush
  float thresh = 1.0 - depth*mix(0.35, 1.0, loadF);
  float contact = smoothstep(thresh - contactSoft, thresh + contactSoft, surf + 0.25*prof);
  float grain = mix(1.0, smoothstep(0.2, 0.8, paperH), grainAmt);
  float a = clamp(vMisc.x * m * bristle * contact * grain * loadF, 0., 1.);
  // --- color: cover part lerps D toward carried D; glaze part adds density
  vec3 Dsrc = carry.rgb;
  float aCover = a * hidePower;
  vec3 rgb = Dsrc * aCover + Dsrc * glazeK * a * (1.0 - hidePower);
  oColor = vec4(rgb, aCover);
  // --- thickness: deposit along bristles + ridges at edges; knife/blender remove/flatten
  float edge = m*(1.0-m)*4.0;                                     // peaks at the footprint rim
  float d = vMisc.y * a * (0.6 + 0.8*prof) + ridgeEdge * vMisc.y * edge * contact;
  float r = clamp(scrape * m * depth, 0., 1.);                     // fraction of old height removed
  float target = flatten * vMisc.y * 8.0 * m;                      // knife lays a flat slab
  oMat = vec4(d + r*target, a*1.0, gloss*a, r);
  // Blend: dst' = src + dst*(1-src.a)  ->  h' = h*(1-r) + d + r*target ; D' = D*(1-aCover) + ...
  // NOTE: the .g (wetness) and .b (gloss) channels also get multiplied by (1-r); with r=0 they are
  // additive, so clamp at display time or write min()s via a cheap periodic normalize pass.
}
```
Notes [design]:
- `matTex.g` and `.b` accumulate additively when r = 0. Treat them as saturating at display time (`min(x, 1)`), or have each dab write `vec4(..., g*(1-gOld))`. That form is not possible without reading the destination, so accept the clamp.
- For a strict "per-stroke opacity cap" (Krita wash mode / Photoshop opacity vs flow), you would need a per-stroke buffer with `MAX` blending, composited at stroke end. This is optional; for paint media the flow-only behavior looks natural.
- Write per-dab increments with dither: `rgb += (blueNoise(gl_FragCoord.xy, seed) - 0.5) * 1.0/1024.0`, which avoids half-float stalls.

### B6. Watercolor wet-layer shaders
Watercolor dab (into `wetA`, additive): `out = vec4(pigD * conc * a, 0)` for the pigment channels. Water needs its own additive channel, but the blend func uses src alpha as the factor. So run the watercolor dab with **`blendFunc(ONE, ONE)`** (pure add, its own state change, a separate instanced draw) and output `vec4(pigD*conc*a, water*a)`. Clamp w ≤ 1 in the sim.

Sim step (`wetA` to `wetB`):
```glsl
uniform sampler2D wet, paperTex, maskBlur; uniform vec2 px; // 1/size
uniform float diff, flowOut, evap, depRate, gran, edgeDark, wMin, dt;
vec4 W(vec2 o){ return texture(wet, vUV + o*px); }
void main(){
  vec4 c = W(vec2(0)); float pc = texture(paperTex, vUV).g;   // capacity
  float ph = texture(paperTex, vUV).r;
  // 1) diffusion: flux between wet neighbors, scaled by capacity noise -> irregular fronts / blooms
  vec4 acc = vec4(0);
  vec2 dirs[4] = vec2[](vec2(1,0),vec2(-1,0),vec2(0,1),vec2(0,-1));
  for(int i=0;i<4;i++){
    vec4 nb = W(dirs[i]);
    float pn = texture(paperTex, vUV + dirs[i]*px).g;
    float gate = step(1e-3, max(c.a, nb.a));                 // need water on one side
    float k = diff * gate * mix(pc, pn, 0.5);
    acc.a   += k * (nb.a - c.a);                              // water spreads
    // pigment moves with the water: concentration-driven, only where both sides are wet
    float both = step(1e-3, min(c.a, nb.a)) + 0.25*step(1e-3, nb.a); // small bleed into damp front
    acc.rgb += k * both * (nb.rgb - c.rgb);
  }
  vec4 nw = c + acc;
  // 2) edge flow: carry pigment outward along -grad(M')
  float mL = texture(maskBlur, vUV - vec2(px.x*2.,0)).r, mR = texture(maskBlur, vUV + vec2(px.x*2.,0)).r;
  float mD = texture(maskBlur, vUV - vec2(0,px.y*2.)).r, mU = texture(maskBlur, vUV + vec2(0,px.y*2.)).r;
  vec2 v = -vec2(mR-mL, mU-mD) * flowOut;                    // pixels per step, outward
  vec3 upstream = texture(wet, vUV - v*px).rgb;               // semi-Lagrangian
  nw.rgb = mix(nw.rgb, upstream, step(1e-3, c.a));
  // 3) deposition (granulation: valleys catch more)
  float M = step(1e-3, c.a), Mb = texture(maskBlur, vUV).r;
  float rim = clamp((M - Mb) * 3.0, 0., 1.);
  float rate = depRate * (1.0 + gran*(0.5 - ph)*2.0) * (1.0 + edgeDark*rim);
  // 4) evaporation; flush at the drying front
  nw.a = max(0., nw.a - evap*dt*(0.6 + 0.8*(1.0-pc)));
  float flush = step(nw.a, wMin) * M;
  vec3 dep = nw.rgb * clamp(rate*dt + flush, 0., 1.);
  nw.rgb -= dep;
  o = nw;           // the deposit-apply pass recomputes `dep` and adds it to colorTex.rgb
}
```
Starting parameters [design]:
- Water diffusion and transport: `diff = 0.12` per iteration (2 iterations per frame), `flowOut = 0.6`.
- Drying: `evap = 0.08/s` (a wash dries in about 6–10 s; expose a speed multiplier), `wMin = 0.02`.
- Deposition: `depRate = 0.25/s`, `edgeDark = 1.5`.
- Granulation per pigment: ultramarine 0.9, burnt umber 0.6, cerulean 0.7, phthalo 0.1, quinacridone 0.15.
- Mask blur radius: 6 px at half res (Curtis used K = 10 px at full res).

**Wet sheen:** while `w > 0`, the display adds a faint specular and darkens the paper slightly (wet paper looks about 8% darker). It is cheap and very convincing for animated washes.

### B7. Display / composite shader
```glsl
uniform sampler2D colorTex, matTex, paperTex, wetTex; uniform vec2 px;
uniform vec3 L;            // normalize(vec3(-0.45, 0.55, 0.70)) : upper-left key light
uniform float bumpK;       // 1.2 .. 2.5
uniform float paperAmp;    // weave/tooth height in px-units (canvas 0.8, cold-press 0.6, hot-press 0.2)
uniform float fillDepth;   // 0.6 : paint thickness that hides the tooth
uniform float aoK;         // 0.6
float S(vec2 uv){
  float h = texture(matTex, uv).r;
  float p = texture(paperTex, uv).r;
  return p*paperAmp*exp(-h/fillDepth) + h;
}
void main(){
  vec3 D = texture(colorTex, vUV).rgb;
  vec4 mt = texture(matTex, vUV);
  vec4 w  = texture(wetTex, vUV);
  vec3 albedo = exp(-D);                                         // linear reflectance
  albedo *= exp(-w.rgb * 0.85);                                  // show suspended wet pigment
  albedo *= mix(1.0, 0.92, clamp(w.a*4.,0.,1.));                 // wet paper darkens
  // normal from height (Sobel)
  float tl=S(vUV+px*vec2(-1, 1)), t=S(vUV+px*vec2(0, 1)), tr=S(vUV+px*vec2(1, 1));
  float l =S(vUV+px*vec2(-1, 0)),                         r =S(vUV+px*vec2(1, 0));
  float bl=S(vUV+px*vec2(-1,-1)), b=S(vUV+px*vec2(0,-1)), br=S(vUV+px*vec2(1,-1));
  float dx = (tr+2.*r+br) - (tl+2.*l+bl);
  float dy = (tl+2.*t+tr) - (bl+2.*b+br);
  vec3 n = normalize(vec3(-dx*bumpK*0.25, -dy*bumpK*0.25, 1.0));
  // diffuse, normalized so flat == albedo
  float diff = clamp(dot(n, L) / L.z, 0.0, 1.6);
  diff = mix(1.0, diff, 0.85);
  // cavity AO from blurred height (mip 3 of a height copy, or 4 wider taps)
  float Sb = 0.25*(S(vUV+px*vec2(4,0))+S(vUV-px*vec2(4,0))+S(vUV+px*vec2(0,4))+S(vUV-px*vec2(0,4)));
  float ao = 1.0 - aoK*clamp((Sb - S(vUV))*0.8, 0., 0.5);
  // specular: Blinn-Phong, gloss from medium + wetness, only where paint has body
  vec3 V = vec3(0,0,1), H = normalize(L+V);
  float body = smoothstep(0.02, 0.25, mt.r);
  float g = clamp(mt.b,0.,1.) * body * mix(0.5, 1.0, clamp(mt.g,0.,1.)) + 0.25*clamp(w.a*3.,0.,1.);
  float shin = mix(18.0, 70.0, clamp(mt.g,0.,1.));               // wet oil = tighter highlight
  float spec = pow(max(dot(n,H),0.), shin) * g * 0.35;
  vec3 lin = albedo * diff * ao + vec3(spec);
  fragColor = vec4(linearToSrgb(lin), 1.0);                       // (+ optional 1/255 dither)
}
```
Suggested looks:
- Raking light for "show the impasto": `L = (-0.75, 0.35, 0.55)`.
- Gallery light: `L = (-0.3, 0.45, 0.84)`.
- Expose `bumpK` and the light direction to the UI.

### B8. Brush-type parameter table (one engine)
Units:
- radius in px; spacing as a fraction of diameter; per-stroke `A` (target coverage) and `T` (target thickness) are converted to per-dab `alpha`/`thick` with `n = D/s` (A5).
- `bristleAmt` = streak contrast. `hide` = hidePower (1 cover, 0 glaze).
- `pick` = pickupRate, `dep` = depositRate, `deplete` = depletion per dab.
- `contact` = how strongly pressure drives depth (dry-brush thresholding).

| Brush | shape / aspect | spacing | A / T | bristleAmt / NB | hide | load / pick / dep / deplete | scrape / flatten / ridgeEdge | grain / soft | gloss | Target | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Round oil** | round, 1.0, hardness 0.7 | 0.04 | 0.9 / 0.9 | 0.6 / 64 | 0.95 | 1.0 / 0.35 / 0.06 / 0.002 | 0.1 / 0 / 0.25 | 0 / 0.08 | 0.6 | canvas | Size ∝ p^0.7; taper 10% both ends |
| **Flat oil** | flat, aspect 0.35 (short along stroke), hardness 0.85 | 0.03 | 0.95 / 1.1 | 0.8 / 128 | 0.95 | 1.0 / 0.4 / 0.05 / 0.002 | 0.15 / 0 / 0.45 | 0 / 0.06 | 0.6 | canvas | Orientation = tangent; crisp edges, strong streaks |
| **Filbert** | filbert, aspect 0.55, hardness 0.65 | 0.035 | 0.9 / 0.9 | 0.65 / 96 | 0.95 | 1.0 / 0.35 / 0.055 / 0.002 | 0.1 / 0 / 0.3 | 0 / 0.08 | 0.6 | canvas | Rounded tip gives soft stroke ends |
| **Fan** | fan, aspect 0.25, hardness 0.6 | 0.05 | 0.6 / 0.3 | 1.0 / 48, profile with 50% gaps | 0.9 | 0.5 / 0.2 / 0.08 / 0.006 | 0 / 0 / 0.1 | 0.2 / 0.12 | 0.4 | canvas | bristleTex: sparse spikes, so foliage and grass textures |
| **Palette knife** | knife, aspect 0.3, hardness 1.0 | 0.02 | 1.0 / 1.6 | 0.1 / 32 | 1.0 | 1.0 / 0.7 / 0.08 / 0.004 | 0.8 / 0.6 / 0.9 | 0 / 0.04 | 0.85 | canvas | Flat slab with hard ridges; light pressure skips valleys (broken color) |
| **Dry brush** | flat, aspect 0.4 | 0.04 | 0.6 / 0.15 | 1.0 / 128 | 0.9 | 0.25 / 0.05 / 0.08 / 0.006 | 0 / 0 / 0 | 0.6 / 0.05 | 0.2 | canvas | Contact gain 0.5, so only weave peaks take paint |
| **Watercolor wash** | round, hardness 0.3 | 0.12 | water 0.8, conc 0.12 | 0.1 / 32 | 0 (glaze) | 1.0 / 0.1 / 0.03 / 0.003 | 0 / 0 / 0 | n/a | 0 | wet layer | edgeDark 1.5, gran per pigment, evap 0.08 |
| **Watercolor detail** | round, hardness 0.55 | 0.08 | water 0.35, conc 0.3 | 0.15 / 32 | 0 | 1.0 / 0.05 / 0.05 / 0.004 | 0 / 0 / 0 | n/a | 0 | wet layer | Dries fast (local evap x2), sharper rims |
| **Ink pen** | round, hardness 0.95 | 0.1 | 1.0 / 0.01 | 0 / 1 | 0.6 (dense dye) + glazeK 2.0 | infinite (reload 1) / 0 / n/a / 0 | 0 | 0.1 / 0.03 | 0.15 | canvas | Size ∝ p^0.5; optional tiny water (0.05) into the wet layer for feathering |
| **Charcoal / pencil** | round, aspect 1, hardness 0.5 (charcoal) / 0.9 (pencil) | 0.08 | 0.35 / 0.002 | 0.2 / 16 | 0.85 | infinite / 0 / n/a / 0 | 0 | 0.9 / 0.04 | charcoal 0, graphite 0.25 | canvas | D_charcoal from R = 0.06; graphite R = 0.18 with slight sheen; strong paper-height threshold |
| **Airbrush / soft** | gaussian | 0.08 | 0.5 / 0 | 0 / 1 | 0.7 | infinite / 0 / n/a / 0 | 0 | 0 / 0.5 | 0 | canvas | Optional spatter: multiply alpha by `step(0.97 - 0.1*p, hash(px))` |
| **Blender / smudge** | round or flat, hardness 0.5 | 0.03 | 0.7 / 0 | 0.5 / 96 | 1.0 | own load 0, reload 0 / 0.8 / 0.12 / 0.001 | 0.2 / 0 / 0.1 | 0 / 0.1 | keep (write gloss*a) | canvas | Reservoir starts empty and fills from Ω, giving smearing with streaks. On the wet layer, use pickup from `wet` for watercolor softening |

Paint color handling:
- `D_paint = -ln(max(srgbToLinear(rgb), 1/1024))`.
- Per-paint options: `hide` (opaque titanium white 1.0, transparent alizarin 0.3), `gran`, and `stain`. Staining controls how much glaze resists lifting. Lifting is not implemented in the base design.

### B9. CPU-side stroke processing (TypeScript sketch)
```ts
type Pt = { x: number; y: number; p: number };
function centripetalCR(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const d = (a: Pt, b: Pt) => Math.pow(Math.hypot(b.x - a.x, b.y - a.y), 0.5) || 1e-4;
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
    const w = (u - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, p: a.p + (b.p - a.p) * w };
  };
  const A1 = lerp(p0, p1, t0, t1), A2 = lerp(p1, p2, t1, t2), A3 = lerp(p2, p3, t2, t3);
  const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
  return lerp(B1, B2, t1, t2);   // Barry–Goldman pyramid
}
// 1) densify (8 samples/segment, duplicate end points as phantom p0/p3), 2) cumulative arc length,
// 3) walk: u += max(0.75, spacingFrac * 2*radius(p(u))), emit dab {pos, tangent (normalized derivative,
//    smoothed over ~radius), radius, pressure, contactDepth, u, alpha=1-(1-A)^(s/D), thick=T*s/D}
```
- Smooth the tangent over about one radius, so flat brushes don't twist on jittery polylines. Clamp the turn rate for knife and flat brushes.
- Add a tiny per-stroke jitter (0.3 px position, ±2° angle) and a seeded bristle profile per stroke, so repeated agent strokes don't look cloned.

### B10. Performance budget (estimates, [design], not measured)
| Pass | Cost per frame (2048x1536, mid-range dGPU / Apple M-series) |
|---|---|
| Reservoir scan (NB 128 x 64 rows, inner loop ≤ 64) | < 0.1 ms |
| Deposit (≤ 64 dabs, radius ≤ 80 px, about 15 taps each) | 0.2–0.6 ms |
| Wet sim (2 iterations + mask blur + deposit-apply), scissored to the wet bbox | 0.3–2 ms for a large wash; 0 when dry |
| Display (Sobel uses 13 S() taps, each 2 fetches) | 1–2 ms full screen; reduce by caching S in an R16F "height" texture updated on dirty tiles |
| Undo snapshot at stroke start | Blit of ≤ 100 tiles, < 0.5 ms |

To go further:
- Bake `S` and the normal into an RGBA8 "normal + ao" texture, updated only for dirty tiles. The display then costs 3 fetches.
- Run the wet sim at half resolution with a bilateral upsample. This is only needed if many washes are wet at once.

---

## Part C: What I could not verify
- Chu et al. 2010: the exact deposition formula. The PDF extraction lost the equation glyphs; the structure (lerp between intrinsic and pickup color by pickup thickness) is verified, the exact form is not.
- MoXi: the lattice Boltzmann collision and streaming constants. Only the sketch-level GPU layout was verified (4 RGBA textures, 16 fields).
- Wetbrush: only the overview was read (FLIP/grid hybrid, 30–110 fps on a TITAN X), not the transfer equations.
- MyPaint: the exact tile-size constant (believed 64). The 10-channel spectral and WGM details come from a third-party Rust port, not from libmypaint docs. The smudge update logic and setting defaults *were* read from libmypaint source.
- Procreate Wet Mix, ArtRage, Corel Painter and Rebelle internals are proprietary. Only user-facing semantics from manuals and tutorials were found, and some third-party descriptions disagree (e.g. Procreate Dilution).
- DiVerdi's toolbox chapter and Painting with Polygons: only abstracts and secondary descriptions were found.
- Half-float *blending* in WebGL2: it is standard practice and works in Chromium, but I did not find a single normative sentence. 32F blending definitely needs `EXT_float_blend`.
- The D-space (optical density) mixing trick, the reservoir-scan pass, all GLSL in Part B and every numeric parameter in B6–B8 are **my design proposals**, derived from the sources but not taken from them. They need tuning by eye.
- The performance numbers in B10 are estimates, not measurements.

## Source list
- IMPaSTo: https://gamma.cs.unc.edu/IMPASTO , https://math.vu.nl/~eliens/demo/local/documents/impasto.htm , https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf
- Baxter dAb/brush: https://gamma.cs.unc.edu/BRUSH , https://wwwx.cs.unc.edu/~geom/papers/documents/dissertations/baxter04.pdf
- Chu et al. 2010: https://microsoft.com/en-us/research/wp-content/uploads/2010/06/PaintModel_NPAR_2010.pdf , https://patents.google.com/patent/US9030464
- Wetbrush: https://wanghmin.github.io/publication/chen-2015-wgb/Chen-2015-WGB.pdf , https://blog.adobe.com/en/publish/2016/12/01/peek-behind-the-sneaks-bringing-depth-to-the-digital-brush
- Adobe: https://research.adobe.com/publication/a-brush-stroke-synthesis-toolbox , https://research.adobe.com/publication/a-procedural-watercolor-engine , https://research.adobe.com/publication/realbrush-painting-with-examples-of-physical-media , https://research.adobe.com/publication/industrial-strength-painting-with-a-virtual-bristle-brush , https://pixl.cs.princeton.edu/pubs/Benjamin_2014_PWT/tripaint.pdf
- Curtis 1997: https://grail.cs.washington.edu/projects/watercolor/ , https://grail.cs.washington.edu/projects/watercolor/paper_tiny.pdf
- MoXi: https://history.siggraph.org/?p=113877 , https://history.siggraph.org/wp-content/uploads/2023/01/2005-Talsk-Chu_MoXi-Real-Time-Ink-Dispersion-in-Absorbent-Paper.pdf
- Montesdeoca: https://diglib.eg.org/handle/10.2312/npar2017a02 , https://diglib.eg.org/items/04e538f6-baa7-486c-983a-830992c758d9/full
- Krita: https://docs.krita.org/en/reference_manual/brushes/brush_engines/color_smudge_engine.html , https://docs.krita.org/reference_manual/brushes/brush_engines/bristle_engine.html , https://docs.krita.org/en/tutorials/krita-brush-tips/bristle_from_heightmap_brush_tip.html , https://lxr.kde.org/source/graphics/krita/libs/image/tiles3/kis_tiled_data_manager.h , https://invent.kde.org/graphics/krita
- MyPaint: https://github.com/mypaint/libmypaint (mypaint-brush.c, brushsettings.json, brushmodes.c), https://docs.drawpile.net/help/draw/mypaint , https://docs.rs/crate/hokusai-core/0.3.0/source/src/spectral.rs
- Procreate: https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings
- ArtRage: https://www.artrage.com/manuals/natural-media-tools/oil-paint-settings/
- Corel Painter: https://product.corel.com/help/Painter/540230868/Main/EN/Win-Documentation/Corel-Painter-Thick-Paint-Brush-controls.html , https://learn.corel.com/tips/adjusting-amount-paint-loaded-thick-paint-brush/
- Rebelle: https://en.wikipedia.org/wiki/Rebelle_(software) , https://www.escapemotions.com/products/rebelle/documents/Rebelle_Manual_v.4.0.pdf
- Color mixing: https://github.com/rvanwijnen/spectral.js , https://github.com/scrtwpns/mixbox , https://dcgi.fel.cvut.cz/wp-content/wpallimport-dist/publications/pdf/publications-2021-sochorova-tog-pigments-paper.pdf
- WebGL2: https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float , https://developer.mozilla.org/docs/Web/API/EXT_float_blend , https://registry.khronos.org/webgl/extensions/EXT_color_buffer_half_float , https://www.khronos.org/webgl/public-mailing-list/public_webgl/1703/msg00031.php
- Splines: https://cemyuksel.com/research/catmullrom_param/ , https://people.engr.tamu.edu/schaefer/research/catmull_rom.pdf
- Textures: https://learn.foundry.com/modo/content/help/pages/shading_lighting/shader_items/weave.html , https://github.com/stegu/webgl-noise
