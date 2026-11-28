# Pigment colour mixing for the abani canvas: research and recommendation

Status: research complete (2026-11-27). The recommendation is in **section 7**. The constant tables are in **appendices A and B**.

The numbers marked "measured here" come from a NumPy prototype written for this note. It ports spectral.js exactly: the port reproduces the README's example outputs `#3D933E`, `#8D7964` and `#FF440F` bit-for-bit, and its sRGB round-trip error is under 3e-14. The prototype then evaluates the reduced-band engine proposed below.

---

## 0. TL;DR

* **Do not use Mixbox.** The code and its LUT are **CC BY-NC 4.0** (non-commercial only), and a commercial licence must be bought from Secret Weapons. This is confirmed from the repository's LICENSE file.
* **spectral.js is MIT** (confirmed; LICENSE is "Copyright (c) 2025 Ronald van Wijnen"). It ships a GLSL port, `shader/spectral.glsl`. Its constants (7 basis reflectance spectra, D65-weighted CIE 1931 CMFs at 38 wavelengths, and the XYZ to sRGB matrix) are license-clean. They are reproduced verbatim in appendix A.
* **Recommended engine: an 8-band, two-constant Kubelka–Munk (K–M) paint model.**
  * Arbitrary sRGB is converted to a reflectance spectrum with spectral.js's 7-basis method, evaluated directly at **8 CMF-weighted bands**.
  * The paint is given a spectrally flat scattering `S = H·T²·Y`, where H is hiding power, T is tinting strength and Y is luminance, and an absorption `K(λ) = S·(1−R)²/2R`.
  * The canvas stores **premultiplied pigment amounts** per pixel: `K·d` in 8 bands plus `S·d` and `d`. Dabs are therefore deposited by plain additive (or "displace") GPU blending, and wet mixing is exactly linear.
  * Display runs the full finite-thickness K–M layer equations over a stored 8-band dry-substrate reflectance. This gives glazes, scumbles, opaque coverage, tints with white, darkening and blue + yellow = green.
  * Measured here: mean error against the full 38-band spectral.js-style model is ΔE_OK 0.0033 (p95 0.011, max 0.026). For scale, about 0.02 is a just-noticeable difference.
  * Cost: roughly 200 ALU operations per pixel for display and about 30 per dab pixel, which is far inside a 60 fps budget at 2048×1536.
* **No freely usable (commercial-OK) measured artist-pigment K/S dataset was found.** The RIT/Berns Golden-acrylic data needs permission from RIT/MCSL. The other datasets found carry no licence or are CC BY-NC-ND. The recommended engine does not need measured data. Named pigments become sRGB "masstone" swatches plus tinting-strength and hiding presets.

---

## 1. Kubelka–Munk theory: the equations we need

K–M treats paint as a homogeneous film that absorbs (K) and scatters (S) diffuse light, per wavelength λ.

### 1.1 Opaque (infinitely thick) film, the "masstone"

```
K/S = (1 − R∞)² / (2 R∞)                                  (KM function)
R∞  = 1 + K/S − sqrt((K/S)² + 2 K/S)                       (inverse)
```

### 1.2 Mixtures (Duncan 1940)

Absorption and scattering of a mixture are linear in the pigment concentrations c_i, and they mix as K and S, not as R:

```
K_mix(λ) = Σ c_i K_i(λ),     S_mix(λ) = Σ c_i S_i(λ)
(K/S)_mix = Σ c_i K_i / Σ c_i S_i
```

In "single-constant" K–M, S is assumed equal for every pigment, so `(K/S)_mix = Σ c_i (K/S)_i`. spectral.js uses a weighted variant of this (section 3).

### 1.3 Finite film of thickness d (needed for glazing and translucency)

With `a = 1 + K/S` and `b = sqrt(a² − 1)`:

```
R = sinh(bSd) / (a sinh(bSd) + b cosh(bSd))      = 1 / (a + b coth(bSd))
T =        b  / (a sinh(bSd) + b cosh(bSd))
```

These are Kubelka 1948 (as used by Curtis et al. 1997 §5.2 and Baxter et al. 2004 eqs. 7–9). The IMPaSTo paper prints `tanh` and `sinh` in eqs. 8–9, and the project's errata correct them to `coth` and `csch`.

For the GPU, use the overflow-free form, with `x = bSd`:

```
e2  = exp(−2x)
den = (a + b) − (a − b)·e2
R   = (1 − e2) / den
T   = 2 b exp(−x) / den
```

Check the limits:
* No paint (x→0): R→0, T→1.
* Thick paint: R→1/(a+b) = R∞, T→0.
* Non-absorbing white (K=0): R = Sd/(1+Sd).
* Non-scattering glaze (S→0): T→exp(−Kd), so a glaze over a ground gives R_g·exp(−2Kd). This is the Beer–Lambert, multiplicative, "weighted geometric mean" regime. The same equation therefore spans watercolour glazes through to opaque oil.

### 1.4 Film over a substrate of reflectance R_g (Kubelka's compositing)

```
R_total = R + T² R_g / (1 − R R_g)
T_total = T1 T2 / (1 − R1 R2)            (for stacking two films)
```

This can be applied layer by layer, from the bottom up (Curtis §5.2, IMPaSTo eq. 10). Equivalent closed form for one film directly over R_g:

```
R = [ (R_g − R∞)/R∞ − R∞ (R_g − 1/R∞) e^{Sd(1/R∞ − R∞)} ] / [ (R_g − R∞) − (R_g − 1/R∞) e^{Sd(1/R∞ − R∞)} ]
```

### 1.5 Surface (gloss) correction, Saunderson 1942 (optional)

```
R' = (1 − k1)(1 − k2) R / (1 − k2 R)            inverse: R = R' / ((1−k1)(1−k2) + k2 R')
```

Mixbox applies this with measured k1 and k2 taken from Okumura 2005. Typical literature values are k1 ≈ 0.04 (Fresnel at n ≈ 1.5) and k2 ≈ 0.4–0.6. These are generic values, not taken from the Mixbox paper. If you use the correction, apply the inverse when converting the agent's sRGB, so that a masstone still round-trips.

### 1.6 Display

Display integrates R(λ)·D65(λ) against the CIE x̄ȳz̄ functions to get XYZ, then converts to linear sRGB and companding.

Sources:
* Kubelka & Munk 1931; Kubelka 1948/1954; Duncan 1940; Saunderson 1942, as cited in the papers below.
* Curtis et al., "Computer-Generated Watercolor", SIGGRAPH 97: https://grail.cs.washington.edu/projects/watercolor/ (PDF: https://grail.cs.washington.edu/projects/watercolor/paper_tiny.pdf). The related patent, US6198489B1 (University of Washington), is listed by Google Patents as **expired (anticipated expiry 2018-02-18)**: https://patents.google.com/patent/US6198489
* Baxter, Wendt & Lin, "IMPaSTo", NPAR 2004: https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf (project page with errata: https://gamma.cs.unc.edu/IMPASTO)

---

## 2. Mixbox: "Practical Pigment Mixing for Digital Painting" (Sochorová & Jamriška, ACM TOG 40(6) 234, SIGGRAPH Asia 2021)

Paper: https://scrtwpns.com/mixbox.pdf (author copy, "not for redistribution"). DOI: 10.1145/3478513.3480549. Code: https://github.com/scrtwpns/mixbox

### 2.1 Idea: an RGB-in/RGB-out "kmerp"

1. **Primary pigments.** There are 4 fixed primaries: Phthalo Blue PB15:4, Quinacridone Magenta PR122, Hansa Yellow PY73 and Titanium White PW6. They are Golden acrylics, with K and S from the Artist Paint Spectral Database (Berns 2016), at 36 samples over 380–750 nm.
2. **Forward model, mix(c).** Two-constant K–M mixing (eq. 1), R∞ (eq. 2), Saunderson correction (eq. 6), then a D65 / CIE integral to sRGB (eqs. 3–7).
3. **Inverse, unmix(RGB).** A constrained least-squares fit, `argmin_c ||mix(c) − RGB||²` subject to `c ≥ 0` and `Σc = 1`, solved with L-BFGS-B.
4. **Latent vector.** The latent is 7-D: `z = [c1 c2 c3 c4, rR rG rB]`, where the residual is `r = RGB − mix(unmix(RGB))`. This lets all RGB colours, including unmixable ones, round-trip.
   * Encoder: `F(RGB) = [unmix(RGB), RGB − mix(c)]`. Decoder: `G(z) = mix(c) + r`.
   * Mixing is linear in the latent: `kmerp(a,b,t) = G((1−t)F(a) + tF(b))`, and n-way weighted averages work the same way.
5. **Surrogate pigments Q\*.** The real pigments' mixtures leave the sRGB gamut, which would make the round trip lossy. The authors therefore re-optimise the K and S of the 4 pigments (288 variables). A push term keeps the gamut boundary inside the RGB cube, and a pull term keeps it close to the original pigments in OKLab. The α weight is halved each step and L-BFGS-B is used. The resulting bias is about 1 ΔE00.
6. **Implementation.** Two 256³ LUTs: RGB to c (3 stored concentrations, the 4th implicit) and c to RGB. That is 48 MB each, stored on disk as 4096² PNG tiles totalling about 7 MB. In Rebelle the overhead measured 2–3× versus RGB mixing (CPU, 2340×1654 canvas).
   * The *shipped* Mixbox 2.0 (shaders, JS) uses a smaller `mixbox_lut.png` texture with trilinear lookup for the encoder. Its decoder is evaluated analytically in code. We did not inspect that code beyond the header, because it is NC-licensed.
7. **Stated limitations.** At most 4 primaries. It handles only **homogeneous mixing of opaque paint**. K–M layer compositing for translucent layers and glazing is explicitly left as future work.

### 2.2 License (confirmed)

The repository LICENSE begins: "Mixbox is licensed for non-commercial use under the CC BY-NC 4.0 license … If you want to obtain commercial license, please contact: mixbox@scrtwpns.com". The GLSL header repeats "License: Creative Commons Attribution-NonCommercial 4.0".

**Conclusion: not usable without a paid licence.** Do not copy its code, its LUT, its pigment table or its surrogate-pigment coefficients.

Reimplementing the *method* from the paper is legally separate from the code licence. However:
* it would need measured K and S data, which are not freely available (section 5);
* we found no patent, but **we did not run a formal patent search**, so this is unverified;
* it would still lack layering.

It is therefore not recommended for us.

---

## 3. spectral.js (Ronald van Wijnen): exact algorithm

* Repository: https://github.com/rvanwijnen/spectral.js (default branch `3.0.0`). Also on npm as `spectral.js`.
* JS source: https://raw.githubusercontent.com/rvanwijnen/spectral.js/3.0.0/spectral.js
* **GLSL:** https://raw.githubusercontent.com/rvanwijnen/spectral.js/3.0.0/shader/spectral.glsl
* License: MIT (https://raw.githubusercontent.com/rvanwijnen/spectral.js/3.0.0/LICENSE).
* Shadertoy demo: https://www.shadertoy.com/view/33XSWl

### 3.1 Algorithm (as implemented in v3.0.0)

1. **sRGB to linear.** Standard piecewise companding with gamma 2.4 and threshold 0.04045.
2. **Linear RGB to reflectance at 38 wavelengths (380…750 nm, step 10 nm).** The colour is decomposed into white plus one secondary (C, M or Y) plus one primary (R, G or B):

   ```
   w = min(r,g,b);  r-=w; g-=w; b-=w
   c = min(g,b);  m = min(r,b);  y = min(r,g)
   R' = max(0, min(r−b, r−g));  G' = max(0, min(g−b, g−r));  B' = max(0, min(b−g, b−r))
   ρ(λ) = max(ε, w·W(λ) + c·C(λ) + m·M(λ) + y·Y(λ) + R'·Rb(λ) + G'·Gb(λ) + B'·Bb(λ))
   ```

   W, C, M, Y, Rb, Gb and Bb are 7 precomputed smooth basis spectra (appendix A). They are designed so that ρ integrates back exactly to the input; the round trip measured here is accurate to 1e-14. ε is `Number.EPSILON` in JS and `1e-16` in GLSL.
3. **Per-colour K/S.** `KS(λ) = (1−ρ)²/(2ρ)`.
4. **Concentration of each colour i:** `c_i = f_i² · T_i² · Y_i`.
   * f_i is the user factor (it is **squared**).
   * T_i is the tinting strength (default 1).
   * Y_i is the luminance of ρ_i, which is `XYZ[1]`, floored at ε.
5. **Mixing:** `KS_mix(λ) = Σ c_i KS_i(λ) / Σ c_i`, then `ρ_mix = 1 + KS − sqrt(KS² + 2KS)`.
6. **Reflectance to XYZ:** `XYZ = CMF · ρ`. The CMF matrix is 3×38: the CIE 1931 2° observer pre-weighted by D65 and normalised so that white gives Y = 1.
7. **XYZ to linear sRGB** (matrix in appendix A), then compand.
   * JS: gamut-maps in OKLCh by chroma bisection with JND 0.03.
   * GLSL: simply clamps.

The GLSL functions are `spectral_mix(color1, tintingStrength1, factor1, color2, …)` with 2-, 3- and 4-colour overloads. They take *sRGB* inputs, unroll the 38-wavelength loops and use `float R[38]` arrays.

**Interpretation for us.** Weighting K/S by `T²·Y` is exactly what two-constant K–M gives when each paint has a spectrally flat scattering `S_i ∝ T_i²·Y_i` and `K_i = S_i·KS_i`:

```
(ΣcK)/(ΣcS) = Σ (c·S·KS) / Σ (c·S)
```

So spectral.js *is* two-constant K–M with an implied per-colour scalar S. Making that S explicit is what lets us add thickness and layering (section 7).

### 3.2 Weaknesses to be aware of

* Black (Y ≈ ε) gets almost no weight, so a little black barely darkens a mix. Remedy: raise T for black and dark, strong pigments (section 7.6).
* The squared factor is a perceptual tweak, not physics. We use linear volumes.
* The ε of 1e-16 is unsafe in fp16 and fragile in fp32, because KS reaches about 5e15. We floor reflectance at 1e-3 (KS ≤ 499).
* Real-time cost per pixel per mix is about 1–1.5k flops plus 38-float arrays (register pressure). That is fine for swatches, but it is not a per-pixel canvas representation, and it has no thickness.

---

## 4. Reduced-band and alternative representations

| Approach | Per-pixel state | Physics | Notes / source |
|---|---|---|---|
| **Baxter et al. IMPaSTo (2004)** | 8 pigment concentrations (2 RGBA textures) + thickness per layer | Two-constant K–M with measured oil K and S (11 paints, 71 mixtures, QP fit with S_white = 1) at **8 wavelengths chosen by Gaussian quadrature**. The weight function is the XYZ CMFs × the light spectrum, and it is re-chosen when the light changes. Layers use eqs. 7–10, and dry layers are "baked" into a canvas reflectance. | The 8-sample result is nearly identical to 101 samples (their fig. 10). The paper's pigment K/S data is not published as a table. https://gamma.cs.unc.edu/IMPASTO/ |
| Haase & Meyer 1992 | K and S at 4 wavelengths (Meyer's ACC Gaussian-quadrature encoding) | K–M | Johnson & Fairchild criticised ACC under some lights (cited in IMPaSTo §5.1). |
| Curtis et al. 1997 | RGB K and S (3 + 3) per glaze | K–M layers | User defines each pigment by its look over **white and black** at unit thickness, and K and S come from a closed-form inversion (formula in §7.7). Patent expired. |
| **Burns: RGB → reflectance** | — | — | LLSS, ILLSS and **LHTSS** (ρ = (tanh z + 1)/2, the smoothest curve within 0–1) over 36 wavelengths, 380–730 nm. They need an iterative Newton solve per colour, about 5–7 iterations. The fast "RGB Components" method is `ρ = r·ρ_R + g·ρ_G + b·ρ_B` with three optimised curves that sum to 1. It is jagged but cheap and bounded. Pages are **CC BY-SA 4.0**: http://scottburns.us/reflectance-curves-from-srgb-10/ , http://scottburns.us/fast-rgb-to-spectrum-conversion-for-reflectances/ (data: http://scottburns.us/wp-content/uploads/2018/09/RGB-components-comma-separated.txt). Paper: Burns, Color Res Appl 45(1) 2020, and arXiv:1710.05732. |
| **Weighted geometric mean (WGM)** | spectrum | Subtractive / Beer–Lambert | `ρ_mix = Π ρ_i^{w_i}` (Burns, arXiv:1710.06364; http://scottburns.us/subtractive-color-mixture/). Cheap and gives green from blue + yellow, but too dark or the wrong hue compared with K–M for opaque paints (Mixbox figs. 5–6). It appears naturally as the S→0 limit of our layer model, i.e. watercolour glazes. |
| Mallett & Yuksel 2019, spectral primary decomposition | 3 basis spectra (CIE 1931, 380–780 nm at 5 nm) | — | MIT code and data: https://github.com/imallett/simple-spectral (`data/cie1931-basis-bt709-380+5+780.csv`). A usable alternative basis to spectral.js, but less smooth. |
| RYB (Gossett & Chen 2004) | RGB | none | Trilinear interpolation of 8 hand-picked cube colours. Cheap but not pigment-like (Mixbox fig. 5). |
| Tan et al. **Pigmento** (TVCG 2018/19) | — | K–M | Decomposes images into pigment layers. The project page has a 300 MB supplement with multispectral decomposition data, but **no licence for code or data was found**: https://cragl.cs.gmu.edu/pigmento/ |

### 4.1 Band-count study (measured here)

Method: 3000 random 2–4-colour mixtures, about 30% containing white and 10% near-black, compared in OKLab against the full 38-band model. Bands are box-averaged groups of the 38 spectral.js samples. The display matrix was fitted by least squares with white pinned.

| Bands | Partition | mean ΔE_OK | p95 | max |
|---|---|---|---|---|
| 3 | uniform | 0.0475 | 0.164 | 0.312 |
| 4 | uniform | 0.0258 | 0.097 | 0.233 |
| 6 | CMF-weighted | 0.0024 | 0.0088 | 0.0265 |
| **8** | **CMF-weighted** | **0.0009** | **0.0031** | **0.0075** |
| 8 | uniform | 0.0017 | 0.0060 | 0.0182 (ill-conditioned matrix, avoid) |
| 12 | CMF-weighted | 0.0002 | 0.0005 | 0.0020 |

CMF-weighted means equal cumulative (x̄ + ȳ + z̄) weight per band. 3–4 bands (an "RGB K–M") visibly fail; 6–8 are excellent. **8 bands = 2 RGBA textures**, which is the same conclusion Baxter reached.

With the full engine of section 7 (spectrally flat S, R floor 1e-3, bases evaluated directly at 8 bands), the error against the 38-band reference is:
* fitted matrix: mean 0.0033, p95 0.011, max 0.026;
* pure quadrature matrix (band-summed CMFs, no fit): mean 0.011, p95 0.030, max 0.052;
* fp16 quantisation of the stored values adds no measurable error.

---

## 5. Measured artist-pigment K/S datasets: availability and licences

| Dataset | Content | Licence status |
|---|---|---|
| RIT Artist Paint Spectral Database: Okumura 2005 MS thesis (https://repository.rit.edu/theses/4892); Berns 2022, "Artist Acrylic Paint Spectral, Colorimetric, and Image Dataset", IS&T Archiving 19 (DOI 10.2352/issn.2168-3204.2022.19.1.10) | Two-constant K and S for 58 Golden Heavy Body acrylics, used by Mixbox | **Not open.** The paper is © IS&T. The project `meatsquirk/pigment-km` (MIT code) states in its NOTICE that its RIT-derived K/S data is included "WITH THE PERMISSION of Prof. Roy S. Berns … This data is NOT licensed under MIT", and that others "should obtain their own permission from RIT / the Munsell Color Science Laboratory". The thesis PDF download was blocked for automated access, so its appendix was **not verified**. |
| IMPaSTo oil-paint K and S (11 oils) | Plots only | No table published. |
| Asadi Shahmirzadi, Babaei & Seidel 2020, multispectral oil and watercolour swatches | Reflectance | Paper CC BY 4.0. The **dataset has no stated licence**, per a GitHub issue in `timbrinded/watercolour` #42 (secondary source, not verified). |
| Cutajar et al. 2024, VNIR/SWIR hyperspectral oil paints, Zenodo 13359559 | Hyperspectral radiance | **CC BY-NC-ND 4.0**, so not usable. |
| `lwander/open-km` (MIT) | Fake K/S. Its README notes that manufacturers treat K/S as IP. | Usable, but not real data. |
| `brainwagon/kubelka-munk` | States that no open K/S dataset for artists' paints appears to exist, and ships an approximate palette | No licence file seen. |

**Conclusion.** There is no license-clean measured K/S data for titanium white, cadmium yellow, ultramarine, phthalo, alizarin or burnt sienna. Options:
1. Model named pigments as an sRGB masstone plus tinting-strength and hiding presets. This is recommended, and the swatch colours are ours to choose.
2. Ask RIT/MCSL for permission.
3. Measure our own paints with a spectrophotometer, following IMPaSTo §5.3: measure masstones and tints with white, then fit K and S by QP with S_white = 1.

---

## 6. Options considered for our engine

| Option | blue + yellow | Tint and shade | Glaze / thickness | Arbitrary sRGB | Licence | GPU cost | Verdict |
|---|---|---|---|---|---|---|---|
| Linear RGB lerp | grey | dull | alpha only | yes | — | trivial | no |
| Mixbox | green | excellent | **no** | yes | **NC** | 2–3 lookups | no (licence) |
| spectral.glsl per pixel on RGB canvas | green | good | no | yes | MIT | ~1.5k flops per mix, 38-float arrays | OK for swatches and palette only |
| WGM on spectra | green (dark) | too dark | glaze-like | yes | — | cheap | as a regime, not as the model |
| Pigment concentrations (IMPaSTo) | green | excellent | yes | **no**: needs an unmix solve per arbitrary colour plus measured data | data issue | moderate | no |
| **8-band two-constant K–M amounts (recommended)** | green | good | **yes** | **yes** | MIT constants plus our own code | ~200 ALU per display px | **yes** |

---

## 7. Recommendation: the 8-band two-constant K–M paint engine

### 7.1 Bands (8, CMF-weighted, indices into spectral.js's 38 samples)

| band | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| nm | 380–440 | 450–460 | 470–480 | 490–530 | 540–560 | 570–580 | 590–610 | 620–750 |
| idx | 0–6 | 7–8 | 9–10 | 11–15 | 16–18 | 19–20 | 21–23 | 24–37 |

The basis spectra are box-averaged per band. Precomputed 8-band tables and the 8×3 display matrices are in appendix B.

### 7.2 Paint definition: the agent gives sRGB

An agent's paint is `{ color: sRGB masstone, medium, tintingStrength T = 1, hiding H }`. It is converted on the CPU once per brush colour, in TypeScript, and passed as uniforms:

```
lin   = srgbToLinear(color)
ρ8    = clamp(spectral7BasisDecompose(lin) evaluated with BASE8 tables, 1e-3, 1−1e-4)
Y     = max(1e-3, dot([0.2126729, 0.7151522, 0.0721750], A_FIT · ρ8))  // luminance
S     = H · T² · Y                                                      // scalar, spectrally flat
K[j]  = S · (1−ρ8[j])² / (2ρ8[j])                                       // 8 values
```

* A thick layer of this paint shows exactly `ρ8`, i.e. the agent's colour (masstone round trip).
* Mixing weights match spectral.js (`T²·Y`), with linear volume fractions instead of squared factors.
* H sets hiding power per unit thickness, which encodes the medium's opacity. T sets dominance in mixtures (tinting strength).

Suggested presets, calibrated in the prototype (thickness d = 1 is a "full" stroke):

| medium | H | behaviour (yellow over blue, measured) |
|---|---|---|
| opaque oil / gouache | 40 | d = 0.2 is 90% covered, d = 0.5 is fully covered |
| acrylic, semi-opaque | 10–15 | |
| watercolour / transparent glaze | 1 (0.3–2) | d = 0.2 gives a green glaze (#5C7E4D), d = 1 gives olive-yellow, d ≥ 10 is opaque |

Tinting-strength presets: black, phthalo and quinacridone T = 2–4; earths and ochres 0.6–1; white 1.

Measured: yellow:black 9:1 gives #D7C51B at T_black = 1, #818230 at T_black = 4. The olive "black + yellow = green" is reproduced.

### 7.3 Per-pixel state (premultiplied amounts, so mixing is linear and blendable)

**Wet layer: 4 RGBA32F MRT targets.** The RGB channels hold data. Alpha is used only for blending and is not stored.

| target | .r | .g | .b |
|---|---|---|---|
| W0 | K·d band0 | K·d band1 | K·d band2 |
| W1 | K·d band3 | K·d band4 | K·d band5 |
| W2 | K·d band6 | K·d band7 | S·d |
| W3 | d (paint volume / height) | wetness/age | spare (e.g. medium flags) |

**Dry substrate: 2 RGBA16F.** These hold `R_sub` at 8 bands. Initialise to the ground's reflectance, e.g. a white gesso/paper spectrum of about 0.85–0.9, or any sRGB ground via §7.2 with a large d.

**Display: RGBA8** (sRGB) output, recomputed for dirty tiles only.

Notes on the format:
* **Why fp32 for the wet layer:** K·d spans 0 to about 1e4 or more in strongly absorbing bands. Clamping would change K/S and therefore hue. fp16 (max 65504) works only if K·d stays below about 6e4. If memory is tight, store intensive K, S and d (bounded by the strongest single paint) in RGBA16F, and do deposits with ping-pong read-modify-write instead of blending.
* **Why premultiplied:** depositing paint is a pure sum of K·d, S·d and d, so a dab, or many overlapping dabs in one draw, is just GPU blending. K/S is `(K·d)/(S·d)` and the optical thickness is `S·d`, so the intensive values never need to be divided back out.
* **Extensions:** WebGL2 needs `EXT_color_buffer_float` to render to float targets, and `EXT_float_blend` to blend RGBA32F. Both are generally available in desktop Chromium/Electron, but the exact Electron build was not checked. WebGL2 guarantees ≥ 4 draw buffers.

Memory at 2048×1536 (3.15 Mpx):
* wet: 4 × 16 B = 64 B/px, about 201 MB;
* dry: 2 × 8 B, about 50 MB;
* display: about 13 MB;
* total about 265 MB. The fp16-intensive variant is about 150 MB including a ping-pong copy of the touched region.

### 7.4 Dab compositing (wet-in-wet mixing)

Blend state, per draw buffer:
* `blendFuncSeparate(ONE, ONE_MINUS_SRC_ALPHA, ZERO, ONE)`
* src alpha = `mask · displace`

The result is

```
dst' = deposit + dst·(1 − mask·displace)
```

* `displace = 0` is pure wet-in-wet addition (paint mixes with the wet paint already there).
* `displace = 1` pushes the old wet paint away, so the brush covers it.
* Smudging or pickup (the brush taking paint from the canvas) needs a read pass. Sample the canvas under the brush into a small "brush reservoir" texture. It uses the same 10 premultiplied values, so mixing on the brush is also linear.

```glsl
#version 300 es
precision highp float;
uniform sampler2D uDabMask;      // brush tip alpha
uniform vec4  uK0, uK1;          // brush paint: intensive K (8 bands: uK0 = bands 0-3, uK1 = 4-7)
uniform float uS;                // brush paint: intensive S
uniform float uLoad;             // paint thickness deposited at mask = 1
uniform float uDisplace;         // 0 = mix into wet paint, 1 = push it away
in vec2 vUV;
layout(location=0) out vec4 o0;  // (Kd0,Kd1,Kd2, a)
layout(location=1) out vec4 o1;  // (Kd3,Kd4,Kd5, a)
layout(location=2) out vec4 o2;  // (Kd6,Kd7,Sd,  a)
layout(location=3) out vec4 o3;  // (d, wetness, spare, a)
void main() {
  float m = texture(uDabMask, vUV).a;
  float v = m * uLoad;                       // deposited thickness
  float a = m * uDisplace;
  o0 = vec4(v * uK0.xyz, a);
  o1 = vec4(v * vec3(uK0.w, uK1.xy), a);
  o2 = vec4(v * vec3(uK1.zw, uS), a);
  o3 = vec4(v, m /*refresh wetness*/, 0.0, a);
}
```

### 7.5 Display / composite shader (finite-thickness K–M over the dry substrate)

```glsl
#version 300 es
precision highp float;
uniform sampler2D uW0, uW1, uW2, uW3;   // wet layer (premultiplied amounts)
uniform sampler2D uSub0, uSub1;         // dry substrate reflectance, bands 0-3 / 4-7
out vec4 fragColor;

// 8 bands -> linear sRGB (A_FIT, appendix B). mat4x3 = 4 columns of vec3.
const mat4x3 A_LO = mat4x3(
  vec3(-0.016850, 0.021255, 0.340094), vec3( 0.103076,-0.121377, 0.483263),
  vec3(-0.076531, 0.051145, 0.233336), vec3(-0.220615, 0.239334, 0.069998));
const mat4x3 A_HI = mat4x3(
  vec3(-0.244215, 0.732877,-0.084776), vec3( 0.348731, 0.074647,-0.019557),
  vec3( 0.474853, 0.058545,-0.016710), vec3( 0.631067,-0.056181,-0.006641));

// Kubelka finite layer, overflow-free. Kd = K*d per band, Sd = S*d (flat).
void kmLayer(vec4 Kd, float Sd, out vec4 R, out vec4 T) {
  Sd = max(Sd, 1e-6);
  vec4 a  = 1.0 + Kd / Sd;                         // 1 + K/S
  vec4 b  = max(sqrt(max(a * a - 1.0, 0.0)), 1e-4);
  vec4 x  = b * Sd;                                 // b*S*d
  vec4 e1 = exp(-x);
  vec4 e2 = e1 * e1;
  vec4 den = (a + b) - (a - b) * e2;
  R = (1.0 - e2) / den;
  T = 2.0 * b * e1 / den;
}
vec4 over(vec4 R, vec4 T, vec4 Rg) { return R + T * T * Rg / (1.0 - R * Rg); }

vec3 linToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);   // or soft gamut-compress; K-M + white can exceed sRGB slightly
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 w0 = texelFetch(uW0, p, 0), w1 = texelFetch(uW1, p, 0),
       w2 = texelFetch(uW2, p, 0), w3 = texelFetch(uW3, p, 0);
  vec4 KdLo = vec4(w0.xyz, w1.x), KdHi = vec4(w1.yz, w2.xy);
  float Sd = w2.z, d = w3.x;
  vec4 RgLo = texelFetch(uSub0, p, 0), RgHi = texelFetch(uSub1, p, 0);
  vec4 RLo = RgLo, RHi = RgHi;
  if (d > 1e-5) {
    vec4 R, T;
    kmLayer(KdLo, Sd, R, T); RLo = over(R, T, RgLo);
    kmLayer(KdHi, Sd, R, T); RHi = over(R, T, RgHi);
  }
  // optional Saunderson gloss: R' = (1-k1)(1-k2)R/(1-k2 R)
  vec3 lin = A_LO * RLo + A_HI * RHi;
  fragColor = vec4(linToSrgb(lin), 1.0);
}
```

**Drying / "bake" pass (IMPaSTo-style).** Run the same `kmLayer` + `over` to write `R_sub ← over(R_wet, T_wet, R_sub)` into the 2 RGBA16F substrate targets, then clear the wet layer. Only `d` is kept if you track impasto height.

This is how **glazing** works: each dried wash multiplies through T² and adds its own R. Transparent (low-H) layers tint what is underneath, while opaque ones hide it. Partial drying (for example the bottom 25% of the wet layer) works as in IMPaSTo: split the amounts proportionally.

Optional lighting: use `d` as a height field for normal-mapped Blinn–Phong highlights (impasto), as IMPaSTo does.

### 7.6 CPU side (TypeScript): sRGB to brush uniforms

```ts
// BASE8 = appendix B tables (W,C,M,Y,R,G,B at 8 bands)
function paintFromSRGB(srgb: [number,number,number], H = 40, T = 1) {
  const l = srgb.map(v => v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  const w = Math.min(...l); const [r,g,b] = l.map(v => v - w);
  const c = Math.min(g,b), m = Math.min(r,b), y = Math.min(r,g);
  const R_ = Math.max(0, Math.min(r-b, r-g)), G_ = Math.max(0, Math.min(g-b, g-r)), B_ = Math.max(0, Math.min(b-g, b-r));
  const rho = new Float32Array(8), K = new Float32Array(8);
  for (let j = 0; j < 8; j++) {
    const v = w*W8[j] + c*C8[j] + m*M8[j] + y*Y8[j] + R_*R8[j] + G_*G8[j] + B_*B8[j];
    rho[j] = Math.min(1 - 1e-4, Math.max(1e-3, v));
  }
  const lin = mul3x8(A_FIT, rho);
  const Y = Math.max(1e-3, 0.2126729*lin[0] + 0.7151522*lin[1] + 0.0721750*lin[2]);
  const S = H * T * T * Y;
  for (let j = 0; j < 8; j++) K[j] = S * (1 - rho[j])**2 / (2 * rho[j]);
  return { K, S };   // upload as uK0 = K[0..3], uK1 = K[4..7], uS = S
}
```

Mixing previews on a palette, and colour picking (canvas to sRGB), use the same math on the CPU.

To answer "what sRGB is this mixture?", evaluate `A_FIT · KM(ΣK/ΣS)` (masstone) or the full layer-over-substrate result.

### 7.7 Optional: Curtis-style "colour over white and over black" paint definition

To let an agent say "transparent quinacridone that looks X over white and Y over black", use the per-band closed form of Curtis et al. 1997 §5.1 at unit thickness, with 0 < R_b < R_w < 1:

```
a = ½ (R_w + (R_b − R_w + 1)/R_b),   b = sqrt(a² − 1)
S = (1/b) · arccoth( (b² − (a − R_w)(a − 1)) / (b (1 − R_w)) ),   K = S (a − 1)
```

This was implemented and verified in the prototype: the colours reproduce exactly over white and black.

Caveat (measured): if R_b is set to `opacity · R_w` per band, the resulting S is strongly spectrally shaped. Mixes then deviate from the flat-S behaviour; for example 50/50 blue + yellow came out brown (#B08D5C) instead of green. Use it only for explicitly specified special pigments (interference, granulating), not as the default.

### 7.8 Cost estimates (2048×1536 = 3.15 Mpx)

| Pass | ALU / px | Memory / px | Full-canvas cost |
|---|---|---|---|
| Dab deposit (blend) | ~15 + 1 mask tap | 4×16 B read-modify-write (blend) | Dab-area only. A 256² dab is 65k px, about 8 MB of traffic; 50 dabs/frame is about 0.4 GB/frame. Fine on discrete GPUs. On iGPUs, batch dabs per frame and keep spacing reasonable. |
| Display composite | ~200 (2×vec4 KM: 4 div, 2 sqrt, 2 exp per vec4, + over + 2 mat4x3 + pow) | 6 texel fetches = 80 B read, 4 B write | About 0.6 G ALU ops per full refresh, ≈ 0.3–1 ms on a 2–5 TFLOPS GPU. Bandwidth about 0.26 GB per full refresh, ≈ 4 ms on a 68 GB/s iGPU (M1), well under 1 ms on discrete GPUs. Use **dirty tiles** so steady-state painting costs a small fraction of this. |
| Dry / bake | ~same as display | 80 B read, 16 B write | Only when drying is triggered. |
| spectral.glsl (for comparison) | ~1–1.5k flops per 2-colour mix + 38-float arrays | — | ~5–8× the display ALU, and has no thickness. Use it only for UI swatches if at all. |

In short, 60 fps at full resolution is realistic even on Apple-silicon iGPUs if you composite dirty tiles only.

### 7.9 Validation targets for the builder (from the prototype)

| Mix | Result |
|---|---|
| `#002185` + `#FCD200` 50/50 (masstone) | **#36903F** (spectral.js: #3D933E; linear RGB: #B99B60) |
| Phthalo-ish `#0D1B44` : white 1:9, T = 1 | #C7DBF0 (T = 2: #9DBDE1) |
| Red `#FF0000` + white 1:1 | #FF3F49 |
| Yellow glaze (H = 1) over blue `#2050C0`, d = 0.05 / 0.2 / 1 / 10 | #2E6586 / #5C7E4D / #A9AE2E / #F3D205 |
| Opaque yellow (H = 40) over blue, d = 0.05 / 0.2 / 0.5 | #C8C222 / #EFD208 / #F9D202 |

The prototype scripts used for these numbers are in the research session's scratchpad (`km_proto*.py`). They are not part of the repo.

### 7.10 Known limitations / open items

* K–M + white can produce slightly out-of-sRGB colours (saturated turquoise from phthalo + white). We clamp, but a cheap soft-clip in OKLab would look better.
* Fluorescent and metallic paints are out of scope. Interference-like effects are possible via §7.7.
* Named real pigments are approximations: masstone colours we choose, plus T and H presets. Spectral "personality" such as ultramarine versus phthalo hue shifts comes only from the spectral.js basis shape, not from measured data. Measured data needs RIT permission or our own measurements.
* No formal patent search was done for Mixbox or spectral approaches. The Curtis watercolour patent is expired.

---

## Appendix A: spectral.js 3.0.0 constants (MIT, verbatim)

The source is the MIT-licensed spectral.js 3.0.0. Keep the MIT notice: "Copyright (c) 2025 Ronald van Wijnen".

The GLSL file `shader/spectral.glsl` contains the same numbers, unrolled. Its `spectral_linear_to_reflectance` uses the identical coefficients, and `spectral_reflectance_to_xyz` the identical CMF triples.

```ts
// Verbatim from spectral.js 3.0.0 (MIT, (c) 2025 Ronald van Wijnen) -- 38 samples, 380..750 nm step 10 nm
export const BASE_W = [
  1.00116072718764, 1.00116065159728, 1.00116031922747, 1.00115867270789, 1.00115259844552, 1.00113252528998,
  1.00108500663327, 1.00099687889453, 1.00086525152274, 1.0006962900094, 1.00050496114888, 1.00030808187992,
  1.00011966602013, 0.999952765968407, 0.999821836899297, 0.999738609557593, 0.999709551639612, 0.999731930210627,
  0.999799436346195, 0.999900330316671, 1.00002040652611, 1.00014478793658, 1.00025997903412, 1.00035579697089,
  1.00042753780269, 1.00047623344888, 1.00050720967508, 1.00052519156373, 1.00053509606896, 1.00054022097482,
  1.00054272816784, 1.00054389569087, 1.00054448212151, 1.00054476959992, 1.00054489887762, 1.00054496254689,
  1.00054498927058, 1.000544996993,
];
export const BASE_C = [
  0.970585001322962, 0.970592498143425, 0.970625348729891, 0.970786806119017, 0.971368673228248, 0.973163230621252,
  0.976740223158765, 0.981587605491377, 0.986280265652949, 0.989949147689134, 0.99249270153842, 0.994145680405256,
  0.995183975033212, 0.995756750110818, 0.99591281828671, 0.995606157834528, 0.994597600961854, 0.99221571549237,
  0.986236452783249, 0.967943337264541, 0.891285004244943, 0.536202477862053, 0.154108119001878, 0.0574575093228929,
  0.0315349873107007, 0.0222633920086335, 0.0182022841492439, 0.016299055973264, 0.0153656239334613, 0.0149111568733976,
  0.0146954339898235, 0.0145964146717719, 0.0145470156699655, 0.0145228771899495, 0.0145120341118965, 0.0145066940939832,
  0.0145044507314479, 0.0145038009464639,
];
export const BASE_M = [
  0.990673557319988, 0.990671524961979, 0.990662582353421, 0.990618107644795, 0.99045148087871, 0.989871081400204,
  0.98828660875964, 0.984290692797504, 0.973934905625306, 0.941817838460145, 0.817390326195156, 0.432472805065729,
  0.13845397825887, 0.0537347216940033, 0.0292174996673231, 0.021313651750859, 0.0201349530181136, 0.0241323096280662,
  0.0372236145223627, 0.0760506552706601, 0.205375471942399, 0.541268903460439, 0.815841685086486, 0.912817704123976,
  0.946339830166962, 0.959927696331991, 0.966260595230312, 0.969325970058424, 0.970854536721399, 0.971605066528128,
  0.971962769757392, 0.972127272274509, 0.972209417745812, 0.972249577678424, 0.972267621998742, 0.97227650946215,
  0.972280243306874, 0.97228132482656,
];
export const BASE_Y = [
  0.0210523371789306, 0.0210564627517414, 0.0210746178695038, 0.0211649058448753, 0.0215027957272504, 0.0226738799041561,
  0.0258235649693629, 0.0334879385639851, 0.0519069663740307, 0.100749014833473, 0.239129899706847, 0.534804312272748,
  0.79780757864303, 0.911449894067384, 0.953797963004507, 0.971241615465429, 0.979303123807588, 0.983380119507575,
  0.985461246567755, 0.986435046976605, 0.986738250670141, 0.986617882445032, 0.986277776758643, 0.985860592444056,
  0.98547492767621, 0.985176934765558, 0.984971574014181, 0.984846303415712, 0.984775351811199, 0.984738066625265,
  0.984719648311765, 0.984711023391939, 0.984706683300676, 0.984704554393091, 0.98470359630937, 0.984703124077552,
  0.98470292561509, 0.984702868122795,
];
export const BASE_R = [
  0.0315605737777207, 0.0315520718330149, 0.0315148215513658, 0.0313318044982702, 0.0306729857725527, 0.0286480476989607,
  0.0246450407045709, 0.0192960753663651, 0.0142066612220556, 0.0102942608878609, 0.0076191460521811, 0.005898041083542,
  0.0048233247781713, 0.0042298748350633, 0.0040599171299341, 0.0043533695594676, 0.0053434425970201, 0.0076917201010463,
  0.0135969795736536, 0.0316975442661115, 0.107861196355249, 0.463812603168704, 0.847055405272011, 0.943185409393918,
  0.968862150696558, 0.978030667473603, 0.982043643854306, 0.983923623718707, 0.984845484154382, 0.985294275814596,
  0.985507295219825, 0.985605071539837, 0.985653849933578, 0.985677685033883, 0.985688391806122, 0.985693664690031,
  0.985695879848205, 0.985696521463762,
];
export const BASE_G = [
  0.0095560747554212, 0.0095581580120851, 0.0095673245444588, 0.0096129126297349, 0.0097837090401843, 0.010378622705871,
  0.0120026452378567, 0.0160977721473922, 0.026706190223168, 0.0595555440185881, 0.186039826532826, 0.570579820116159,
  0.861467768400292, 0.945879089767658, 0.970465486474305, 0.97841363028445, 0.979589031411224, 0.975533536908632,
  0.962288755397813, 0.92312157451312, 0.793434018943111, 0.459270135902429, 0.185574103666303, 0.0881774959955372,
  0.05436302287667, 0.0406288447060719, 0.034221520431697, 0.0311185790956966, 0.0295708898336134, 0.0288108739348928,
  0.0284486271324597, 0.0282820301724731, 0.0281988376490237, 0.0281581655342037, 0.0281398910216386, 0.0281308901665811,
  0.0281271086805816, 0.0281260133612096,
];
export const BASE_B = [
  0.979404752502014, 0.97940070684313, 0.979382903470261, 0.979294364945594, 0.97896301460857, 0.977814466694043,
  0.974724321133836, 0.967198482343973, 0.949079657530575, 0.900850128940977, 0.76315044546224, 0.465922171649319,
  0.201263280451005, 0.0877524413419623, 0.0457176793291679, 0.0284706050521843, 0.020527176756985, 0.0165302792310211,
  0.0145135107212858, 0.0136003508637687, 0.0133604258769571, 0.013548894314568, 0.0139594356366992, 0.014443425575357,
  0.0148854440621406, 0.0152254296999746, 0.0154592848180209, 0.0156018026485961, 0.0156824871281936, 0.0157248764360615,
  0.0157458108784121, 0.0157556123350225, 0.0157605443964911, 0.0157629637515278, 0.0157640525629106, 0.015764589232951,
  0.0157648147772649, 0.0157648801149616,
];
// CIE 1931 2-deg CMFs pre-multiplied by D65 and normalised so that sum(Y)=1 (rows X,Y,Z)
export const CMF_X = [
  0.0000646919989576, 0.0002194098998132, 0.0011205743509343, 0.0037666134117111, 0.011880553603799, 0.0232864424191771,
  0.0345594181969747, 0.0372237901162006, 0.0324183761091486, 0.021233205609381, 0.0104909907685421, 0.0032958375797931,
  0.0005070351633801, 0.0009486742057141, 0.0062737180998318, 0.0168646241897775, 0.028689649025981, 0.0426748124691731,
  0.0562547481311377, 0.0694703972677158, 0.0830531516998291, 0.0861260963002257, 0.0904661376847769, 0.0850038650591277,
  0.0709066691074488, 0.0506288916373645, 0.035473961885264, 0.0214682102597065, 0.0125164567619117, 0.0068045816390165,
  0.0034645657946526, 0.0014976097506959, 0.000769700480928, 0.0004073680581315, 0.0001690104031614, 0.0000952245150365,
  0.0000490309872958, 0.0000199961492222,
];
export const CMF_Y = [
  0.000001844289444, 0.0000062053235865, 0.0000310096046799, 0.0001047483849269, 0.0003536405299538, 0.0009514714056444,
  0.0022822631748318, 0.004207329043473, 0.0066887983719014, 0.0098883960193565, 0.0152494514496311, 0.0214183109449723,
  0.0334229301575068, 0.0513100134918512, 0.070402083939949, 0.0878387072603517, 0.0942490536184085, 0.0979566702718931,
  0.0941521856862608, 0.0867810237486753, 0.0788565338632013, 0.0635267026203555, 0.05374141675682, 0.042646064357412,
  0.0316173492792708, 0.020885205921391, 0.0138601101360152, 0.0081026402038399, 0.004630102258803, 0.0024913800051319,
  0.0012593033677378, 0.000541646522168, 0.0002779528920067, 0.0001471080673854, 0.0000610327472927, 0.0000343873229523,
  0.0000177059860053, 0.000007220974913,
];
export const CMF_Z = [
  0.000305017147638, 0.0010368066663574, 0.0053131363323992, 0.0179543925899536, 0.0570775815345485, 0.113651618936287,
  0.17335872618355, 0.196206575558657, 0.186082370706296, 0.139950475383207, 0.0891745294268649, 0.0478962113517075,
  0.0281456253957952, 0.0161376622950514, 0.0077591019215214, 0.0042961483736618, 0.0020055092122156, 0.0008614711098802,
  0.0003690387177652, 0.0001914287288574, 0.0001495555858975, 0.0000923109285104, 0.0000681349182337, 0.0000288263655696,
  0.0000157671820553, 0.0000039406041027, 0.000001584012587, 0.0, 0.0, 0.0,
  0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
  0.0, 0.0,
];
// sRGB(D65) <-> XYZ matrices used by spectral.js (row-major)
export const RGB_XYZ = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
export const XYZ_RGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
```

The GLSL helper functions in `spectral.glsl` are verbatim:

```glsl
float KS(float R) { return pow(1.0 - R, 2.0) / (2.0 * R); }
float KM(float KS) { return 1.0 + KS - sqrt(pow(KS, 2.0) + 2.0 * KS); }
// concentration_i = pow(factor_i, 2.) * pow(tintingStrength_i, 2.) * luminance_i
// R[i] = KM( sum_j KS(Rj[i]) * concentration_j / totalConcentration )
```

## Appendix B: derived 8-band tables (computed here from appendix A; ours to use)

The bands are the box-averaged groups from §7.1: 380–440, 450–460, 470–480, 490–530, 540–560, 570–580, 590–610 and 620–750 nm.

```ts
// Basis spectra averaged per band
export const W8 = [1.0011444, 1.0009311, 1.0006006, 0.9999882, 0.9997470, 0.9999604, 1.0002535, 1.0005262];
export const C8 = [0.9719803, 0.9839339, 0.9912209, 0.9953211, 0.9910166, 0.9296142, 0.2492560, 0.0167832];
export const M8 = [0.9901764, 0.9791128, 0.8796041, 0.1350385, 0.0271636, 0.1407131, 0.7566428, 0.9687120];
export const Y8 = [0.0220498, 0.0426975, 0.1699395, 0.8338203, 0.9827148, 0.9865866, 0.9862521, 0.9848313];
export const R8 = [0.0299893, 0.0167514, 0.0089567, 0.0046729, 0.0088774, 0.0697794, 0.7513511, 0.9834442];
export const G8 = [0.0100656, 0.0214020, 0.1227977, 0.8653612, 0.9724704, 0.8582778, 0.2443406, 0.0317375];
export const B8 = [0.9784264, 0.9581391, 0.8320003, 0.1658252, 0.0171903, 0.0134804, 0.0139839, 0.0156188];

// 8-band reflectance -> LINEAR sRGB, least-squares fit over ~8000 K-M mixtures (white pinned).
// Mean dE_OK 0.0009 vs the 38-band integral for the same spectra. A_FIT * [1..1] = (0.99951, 1.00024, 0.99901)
export const A_FIT = [
  [-0.016850,  0.103076, -0.076531, -0.220615, -0.244215,  0.348731,  0.474853,  0.631067],
  [ 0.021255, -0.121377,  0.051145,  0.239334,  0.732877,  0.074647,  0.058545, -0.056181],
  [ 0.340094,  0.483263,  0.233336,  0.069998, -0.084776, -0.019557, -0.016710, -0.006641],
];

// Alternative without fitting: XYZ_RGB * (CMF summed over each band). Slightly less accurate
// (mean dE_OK 0.011), but more robust for spectra far from the training distribution.
export const Q_QUAD = [
  [ 0.0531685,  0.0183433, -0.0500735, -0.3680542, -0.0282453,  0.2395058,  0.6018813,  0.5329890],
  [-0.0502733, -0.0311734,  0.0259306,  0.4732903,  0.4136385,  0.1629124,  0.0464513, -0.0405319],
  [ 0.3931080,  0.4057202,  0.2388159,  0.0577948, -0.0478906, -0.0249409, -0.0178661, -0.0057343],
];
```

## Sources

* Sochorová & Jamriška 2021, Practical Pigment Mixing for Digital Painting: https://scrtwpns.com/mixbox.pdf · https://doi.org/10.1145/3478513.3480549
* Mixbox repository and LICENSE (CC BY-NC 4.0): https://github.com/scrtwpns/mixbox · https://raw.githubusercontent.com/scrtwpns/mixbox/master/LICENSE
* spectral.js (MIT): https://github.com/rvanwijnen/spectral.js · JS: https://raw.githubusercontent.com/rvanwijnen/spectral.js/3.0.0/spectral.js · GLSL: https://raw.githubusercontent.com/rvanwijnen/spectral.js/3.0.0/shader/spectral.glsl · https://spectraljs.com
* Baxter, Wendt, Lin 2004, IMPaSTo: https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf · https://gamma.cs.unc.edu/IMPASTO
* Curtis et al. 1997, Computer-Generated Watercolor: https://grail.cs.washington.edu/projects/watercolor/ · patent US6198489B1 (expired): https://patents.google.com/patent/US6198489
* Scott Burns (CC BY-SA 4.0 pages): http://scottburns.us/reflectance-curves-from-srgb-10/ · http://scottburns.us/fast-rgb-to-spectrum-conversion-for-reflectances/ · http://scottburns.us/subtractive-color-mixture/ · arXiv:1710.05732 · arXiv:1710.06364
* Mallett & Yuksel 2019 spectral primaries (MIT code): https://graphics.geometrian.com/research/spectral-primaries.html · https://github.com/imallett/simple-spectral
* Tan et al., Pigmento: https://cragl.cs.gmu.edu/pigmento/
* RIT Artist Paint Spectral Database: Okumura 2005 https://repository.rit.edu/theses/4892 · Berns 2022 DOI 10.2352/issn.2168-3204.2022.19.1.10 · permission note in https://github.com/meatsquirk/pigment-km (NOTICE)
* Zenodo 13359559 (CC BY-NC-ND): https://zenodo.org/records/13359559 · https://github.com/lwander/open-km · https://github.com/brainwagon/kubelka-munk · https://github.com/timbrinded/watercolour/issues/42
