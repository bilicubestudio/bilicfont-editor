// The editor's sample letter, sized so the system font's letters sit on the font's own guides: capitals, digits and
// other signs reach the cap height, lowercase letters the x-height (ascenders and descenders then fall where that
// system font puts them). Kept free of the canvas so it can be tested.

export interface SampleMetrics {
  ascent: number;
  xHeight: number | null;
  capHeight: number | null;
}

/** The system font's cap height and x-height, as parts of its font size. */
export interface SampleRatios {
  cap: number;
  x: number;
}

export const isLowercase = (ch: string) => ch.toLowerCase() === ch && ch.toUpperCase() !== ch;

/** The sample letter's font size in font units. A font without a cap height or x-height falls back to common
 *  proportions of its ascender. */
export function sampleSize(ch: string, m: SampleMetrics, r: SampleRatios): number {
  const cap = m.capHeight && m.capHeight > 0 ? m.capHeight : m.ascent * 0.7;
  const xh = m.xHeight && m.xHeight > 0 ? m.xHeight : cap * 0.7;
  return isLowercase(ch) ? xh / r.x : cap / r.cap;
}

let measured: SampleRatios | null = null;

/** Measured once from the canvas: the height of H and x in the system font at 100px. */
export function sampleRatios(ctx: CanvasRenderingContext2D, family: string): SampleRatios {
  if (measured) return measured;
  ctx.save();
  ctx.font = `100px ${family}`;
  // Ascents are measured from the text baseline: whatever the editor last drew with must not shift them.
  ctx.textBaseline = "alphabetic";
  const cap = ctx.measureText("H").actualBoundingBoxAscent / 100;
  const x = ctx.measureText("x").actualBoundingBoxAscent / 100;
  ctx.restore();
  measured = { cap: cap > 0.3 ? cap : 0.7, x: x > 0.2 ? x : 0.52 };
  return measured;
}

/** How to fit the sample letter between the glyph's vertical guides (0 and its advance width), in any one unit:
 *  a letter wider than the glyph (W or M in a new glyph half an em wide) is narrowed sideways only, so its height
 *  still meets the guides, and its ink is centred (as is a narrower letter whose ink pokes past a guide). `inkLeft` and `inkRight` are how far the ink reaches either side
 *  of the point the text is centred on, as canvas measureText gives them. A letter that fits is left as it was. */
export function sampleSqueeze(width: number, advance: number, inkLeft: number, inkRight: number): { sx: number; dx: number } {
  const half = width / 2;
  if (width <= 0 || (advance <= width && inkLeft <= half && inkRight <= half)) return { sx: 1, dx: 0 };
  // Too wide, or lopsided ink (k, ť) that pokes past a guide: centre the ink, narrowing it only if it must.
  return { sx: Math.min(1, width / Math.max(advance, inkLeft + inkRight)), dx: (inkLeft - inkRight) / 2 };
}
