// The text strip under the glyph editor: the engine lays the text out; the glyph being edited is drawn from the
// editor's own contours, so the strip follows every drag before anything is saved.
import type { Contour, Preview } from "./engine.ts";
import { traceContour } from "./editor/geometry.ts";

const num = (v: number) => String(Math.round(v * 100) / 100);

/** SVG path data in font units, y up, for the filled shapes: closed contours that are not stroke skeletons. */
export function contoursPathD(contours: Contour[]): string {
  let d = "";
  const sink = {
    moveTo: (x: number, y: number) => void (d += `M${num(x)} ${num(y)}`),
    lineTo: (x: number, y: number) => void (d += `L${num(x)} ${num(y)}`),
    bezierCurveTo: (a: number, b: number, c: number, e: number, x: number, y: number) =>
      void (d += `C${[a, b, c, e, x, y].map(num).join(" ")}`),
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => void (d += `Q${[a, b, x, y].map(num).join(" ")}`),
    closePath: () => void (d += "Z"),
  };
  for (const c of contours) if (c.closed && !c.stroke) traceContour(sink, c, (x: number, y: number) => [x, y]);
  return d;
}

/** The preview with one glyph's outline and advance width replaced; glyphs after it move by the change in width. */
export function withLiveGlyph(preview: Preview, name: string, d: string, width: number): Preview {
  const lines = preview.lines.map((line) => {
    let shift = 0;
    const glyphs = line.glyphs.map((g) => {
      const moved = shift ? { ...g, x: g.x + shift } : g;
      if (g.name !== name) return moved;
      shift += width - g.width;
      return { ...moved, width, missing: false };
    });
    return { glyphs, width: line.width + shift };
  });
  return { ...preview, lines, paths: { ...preview.paths, [name]: d } };
}

/** Text the strip starts with; /name in it stands for a glyph by name (the engine reads it). */
export const STRIP_DEFAULT = "Hamburgefonstiv";

/** The preview strip's text area: its default height, the least it may be, and the canvas it must always leave free. */
export const STRIP_HEIGHT = { initial: 92, min: 56, canvas: 160 };

/**
 * The strip's height after a drag, kept between its least height and the most that still leaves the canvas room
 * above it, under the editor bar: `room` is the height the canvas and strip share.
 */
export function clampStripHeight(h: number, room: number): number {
  const most = Math.max(STRIP_HEIGHT.min, room - STRIP_HEIGHT.canvas);
  return Math.round(Math.min(most, Math.max(STRIP_HEIGHT.min, h)));
}

/** The text size in the strip for a height: the glyphs grow with the strip, leaving space for ascenders and descenders. */
export const stripTextSize = (h: number): number => Math.max(32, Math.round((h - 12) * 0.7));
