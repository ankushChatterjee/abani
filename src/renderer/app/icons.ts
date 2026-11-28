import type { BrushId } from '../../shared/protocol';

/** Hairline 24×24 glyphs. Brush tips carry class "tip" so they can be tinted with the current paint. */
const handle = (w = 2.4) =>
  `<path d="M${12 - w / 2} 1.5h${w}l.35 9.3h-${w + 0.7}z" />`;
const ferrule = (w: number) => `<rect x="${12 - w / 2}" y="10.8" width="${w}" height="3.4" rx=".5" />`;

const BRUSH_GLYPHS: Record<BrushId, string> = {
  round: `${handle()}${ferrule(3.4)}<path class="tip" d="M10.3 14.2c0 3 .8 6.2 1.7 8.3.9-2.1 1.7-5.3 1.7-8.3z"/>`,
  flat: `${handle(2.8)}${ferrule(6)}<path class="tip" d="M9 14.2v6.6h6v-6.6z"/><path d="M11 15.6v4.2M13 15.6v4.2" stroke-opacity=".5"/>`,
  filbert: `${handle(2.6)}${ferrule(5)}<path class="tip" d="M9.5 14.2v4.6c0 2.2 1.1 3.5 2.5 3.5s2.5-1.3 2.5-3.5v-4.6z"/>`,
  fan: `${handle(2.2)}<rect x="10.9" y="10.8" width="2.2" height="3" rx=".5"/><path class="tip" d="M12 13.8L5.6 19.6a9 9 0 0 0 12.8 0z"/><path d="M12 14.4l-3.6 6.6M12 14.4l0 7.4M12 14.4l3.6 6.6" stroke-opacity=".5"/>`,
  palette_knife: `<path d="M11 1.5h2l.3 8.2h-2.6z"/><path d="M12 9.7v2.6l-1.6 1.4"/><path class="tip" d="M10.4 13.7c-2.6 1.6-3.4 5.3-1.5 7.6 1.4 1.7 3.8 1.6 5.6.2 2.2-1.8 2.6-5.3.7-7.6z"/>`,
  dry_brush: `${handle(2.8)}${ferrule(6)}<path class="tip" d="M9 14.2v3.4M10.2 14.2v6.4M11.4 14.2v4.2M12.6 14.2v7M13.8 14.2v3.8M15 14.2v5.6" fill="none"/>`,
  wash: `${handle(2.8)}${ferrule(6.4)}<path class="tip" d="M8.8 14.2c-2 3.2-.4 8.2 3.2 8.3 3.6-.1 5.2-5.1 3.2-8.3z"/>`,
  watercolor_round: `${handle(2.2)}${ferrule(3)}<path class="tip" d="M10.5 14.2c-.6 2.2.3 4.6 1.5 8.3 1.2-3.7 2.1-6.1 1.5-8.3z"/>`,
  ink: `<path d="M10.5 1.5h3v5h-3z"/><path class="tip" d="M9.4 6.5h5.2v4.2l-2.6 11.8-2.6-11.8z"/><path d="M12 12.5v5.6M12 12.5" stroke-opacity=".6"/><circle cx="12" cy="11.8" r=".8"/>`,
  charcoal: `<path class="tip" d="M9.6 2.2l4.6-.6 1.4 15.4-3.4 4.8-3.6-4z"/><path d="M9.6 2.2l2.2 18.6" stroke-opacity=".45"/>`,
  airbrush: `<path d="M8 3.5h7.5l1 4.5h-9.5z"/><path d="M10 8v3.2h4V8M12 11.2v2"/><g class="tip-dots"><circle cx="12" cy="16" r=".7"/><circle cx="9.8" cy="18" r=".6"/><circle cx="14.2" cy="18" r=".6"/><circle cx="12" cy="19.6" r=".7"/><circle cx="8.6" cy="20.8" r=".5"/><circle cx="15.4" cy="20.8" r=".5"/><circle cx="11" cy="22" r=".45"/><circle cx="13.2" cy="22" r=".45"/></g>`,
  blender: `${handle(2.6)}${ferrule(4.8)}<path d="M9.6 14.2c-1.4 2.6-.5 6 2.4 7 2.9-1 3.8-4.4 2.4-7z"/><path d="M5 22c1.6-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0" stroke-opacity=".55"/>`,
};

export function brushGlyph(id: BrushId | string): string {
  const inner = BRUSH_GLYPHS[id as BrushId] ?? BRUSH_GLYPHS.round;
  return `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${inner}</svg>`;
}

const ui = (d: string, extra = '') =>
  `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;

export const ICONS = {
  record: ui('<circle cx="10" cy="10" r="4.6" fill="currentColor" stroke="none"/>'),
  stop: ui('<rect x="6" y="6" width="8" height="8" rx="1.4" fill="currentColor" stroke="none"/>'),
  gallery: ui('<rect x="3.5" y="4.5" width="13" height="10" rx="1"/><path d="M5.5 12.5l3-3.2 2.2 2.2 1.6-1.5 2.2 2.5"/><circle cx="13" cy="7.6" r="1"/><path d="M6.5 17h7"/>'),
  save: ui('<path d="M10 3.5v9M6.4 9l3.6 3.6L13.6 9"/><path d="M4 14.5v1.2c0 .5.4.8.8.8h10.4c.4 0 .8-.3.8-.8v-1.2"/>'),
  focus: ui('<path d="M3.5 7.5v-3c0-.6.4-1 1-1h3M12.5 3.5h3c.6 0 1 .4 1 1v3M16.5 12.5v3c0 .6-.4 1-1 1h-3M7.5 16.5h-3c-.6 0-1-.4-1-1v-3"/>'),
  panel: ui('<rect x="3" y="4" width="14" height="12" rx="1.6"/><path d="M12.5 4v12"/>'),
  help: ui('<circle cx="10" cy="10" r="7"/><path d="M8.1 8a2 2 0 0 1 3.9.6c0 1.3-2 1.6-2 2.9"/><circle cx="10" cy="14" r=".4" fill="currentColor"/>'),
  plus: ui('<path d="M10 5v10M5 10h10"/>'),
  minus: ui('<path d="M5 10h10"/>'),
  fit: ui('<path d="M4 7.5V4h3.5M16 7.5V4h-3.5M4 12.5V16h3.5M16 12.5V16h-3.5"/><rect x="7" y="7.5" width="6" height="5" rx=".6"/>'),
  spark: ui('<path d="M10 3.2c.5 3.6 1.7 4.8 5.3 5.3-3.6.5-4.8 1.7-5.3 5.3-.5-3.6-1.7-4.8-5.3-5.3 3.6-.5 4.8-1.700 5.3-5.300z"/><path d="M15.300 13.600v2.800M13.900 15h2.800"/>'),
  say: ui('<path d="M4 5.500h12c.600 0 1 .400 1 1v6.500c0 .600-.400 1-1 1h-5.500l-3.500 2.800v-2.800h-3c-.600 0-1-.400-1-1v-6.500c0-.600.400-1 1-1z"/>'),
  follow: ui('<circle cx="10" cy="10" r="2.2"/><path d="M10 2.5v3M10 14.5v3M2.5 10h3M14.5 10h3"/>'),
  copy: ui('<rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 7V5.5c0-.8-.7-1.5-1.5-1.5h-6C4.7 4 4 4.7 4 5.5v6c0 .8.7 1.5 1.5 1.5H7"/>'),
  check: ui('<path d="M5 10.5l3.2 3L15 6.5"/>'),
  close: ui('<path d="M6 6l8 8M14 6l-8 8"/>'),
  link: ui('<path d="M8.5 11.5l3-3"/><path d="M9.6 6.4l1.2-1.2a3 3 0 0 1 4.2 4.2l-1.2 1.2M10.4 13.6l-1.2 1.2a3 3 0 0 1-4.2-4.2l1.2-1.2"/>'),
  chevron: ui('<path d="M8 6l4 4-4 4"/>'),
  speed: ui('<path d="M4 14a6 6 0 1 1 12 0"/><path d="M10 14l3-4"/>'),
};
