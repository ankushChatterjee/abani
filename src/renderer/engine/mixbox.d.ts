declare module 'mixbox' {
  const mixbox: {
    floatRgbToLatent(rgb: number[]): number[];
    latentToFloatRgb(latent: number[]): [number, number, number];
    /** GLSL source; expects `uniform sampler2D mixbox_lut` only if rgb→latent is used. */
    glsl(): string;
  };
  export default mixbox;
}
