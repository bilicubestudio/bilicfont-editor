// The editor's clipboard format is SVG, so shapes copy to and from Illustrator, VectorCraft and other glyphs.
import type { Contour } from "../engine.ts";
import { bounds, moveSelection, outlineBounds, traceContour, contourKeys } from "./geometry.ts";

const MARK = 'data-bilic="glyph"';

const num = (v: number) => String(Math.round(v * 100) / 100);

/** SVG for the given contours: one SVG unit per font unit, y flipped so the baseline is y 0. */
export function contoursToSvg(contours: Contour[]): string {
  let d = "";
  let start = "";
  const at = (x: number, y: number): [number, number] => [x, -y];
  const sink = {
    moveTo: (x: number, y: number) => {
      start = `${num(x)} ${num(y)}`;
      d += `M${start}`;
    },
    lineTo: (x: number, y: number) => void (d += `L${num(x)} ${num(y)}`),
    bezierCurveTo: (a: number, b: number, c: number, e: number, x: number, y: number) =>
      void (d += `C${[a, b, c, e, x, y].map(num).join(" ")}`),
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => void (d += `Q${[a, b, x, y].map(num).join(" ")}`),
    closePath: () => {
      if (d.endsWith(`L${start}`)) d = d.slice(0, -(start.length + 1)); // Z draws the closing line itself
      d += "Z";
    },
  };
  for (const c of contours) traceContour(sink, c, at);
  const [x0, y0, x1, y1] = outlineBounds(contours) ?? [0, 0, 0, 0];
  const box = [x0, -y1, x1 - x0, y1 - y0].map(num).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" ${MARK} viewBox="${box}"><path d="${d}"/></svg>`;
}

/** True for SVG this editor copied, whose coordinates are already the glyph's own. */
export function isOwnSvg(svg: string): boolean {
  return svg.includes(MARK);
}

/** Where pasted shapes go: ours stay put; artwork from elsewhere lands on the baseline at x 0. */
export function placePasted(contours: Contour[], own: boolean): Contour[] {
  const b = bounds(contours);
  if (own || !b) return contours;
  return moveSelection(contours, contourKeys(contours, contours.map((_, i) => i)), -b[0], -b[1]);
}
