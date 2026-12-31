// Palettes and colour layers (M16.2) as plain data: colour strings, palette edits and which glyph a layer belongs to.
// Kept apart from the panel so the rules can be tested without React or the engine.
import type { ColorInfo, LayerPaint } from "./engine";

/** "#RRGGBBAA" → a CSS colour. */
export function cssColor(hex: string): string {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m) return "transparent";
  const a = m[2] ? parseInt(m[2], 16) / 255 : 1;
  return a >= 1 ? `#${m[1]}` : `rgba(${parseInt(m[1].slice(0, 2), 16)}, ${parseInt(m[1].slice(2, 4), 16)}, ${parseInt(m[1].slice(4, 6), 16)}, ${+a.toFixed(3)})`;
}

/** "#RRGGBBAA" split for a colour picker (#rrggbb) and an opacity in per cent. */
export function splitColor(hex: string): { rgb: string; opacity: number } {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m) return { rgb: "#000000", opacity: 100 };
  return { rgb: `#${m[1].toLowerCase()}`, opacity: Math.round(((m[2] ? parseInt(m[2], 16) : 255) / 255) * 100) };
}

/** A picker colour and an opacity in per cent → "#RRGGBBAA". */
export function joinColor(rgb: string, opacity: number): string {
  const a = Math.round((Math.max(0, Math.min(100, opacity)) / 100) * 255);
  return `${rgb.toUpperCase()}${a.toString(16).padStart(2, "0").toUpperCase()}`;
}

/** The palettes with one colour changed. */
export function withColor(palettes: string[][], palette: number, index: number, hex: string): string[][] {
  return palettes.map((p, i) => (i === palette ? p.map((c, j) => (j === index ? hex : c)) : p));
}

/** A new colour at the end of every palette (every palette keeps the same length). */
export function withNewColor(palettes: string[][], hex: string): string[][] {
  return palettes.length ? palettes.map((p) => [...p, hex]) : [[hex]];
}

/** A new palette, a copy of the one shown, to change into a dark version, say. */
export function withNewPalette(palettes: string[][], from: number): string[][] {
  return palettes.length ? [...palettes, [...(palettes[from] ?? palettes[0])]] : [["#000000FF"]];
}

/** The palettes without one of them; the last palette stays. */
export function withoutPalette(palettes: string[][], index: number): string[][] {
  return palettes.length > 1 ? palettes.filter((_, i) => i !== index) : palettes;
}

/** The colour glyph a layer glyph belongs to, or null when `glyph` is no layer. */
export function layerOwner(info: ColorInfo | null, glyph: string | null): { base: string; index: number } | null {
  if (!info || !glyph) return null;
  for (const [base, stack] of Object.entries(info.layers)) {
    const index = stack.findIndex((l) => l.glyph === glyph);
    if (index >= 0) return { base, index };
  }
  return null;
}

/** Glyph names of every colour layer, to tell them apart in the grid. */
export function layerGlyphs(info: ColorInfo | null): Set<string> {
  return new Set(info ? Object.values(info.layers).flatMap((s) => s.map((l) => l.glyph)) : []);
}

/** One filled shape of a colour glyph: its outline (SVG path data) and colour; fill null is the text colour. */
export interface ColorPart {
  d: string;
  fill: string | null;
  /** A gradient in place of the fill. */
  paint?: CssPaint;
}

/**
 * The shapes that draw `glyph` in colour, bottom to top, or null when it is no colour glyph (draw its own outline):
 * each layer's outline from `pathOf` in its colour from `palette` (the first palette when there is no such one).
 */
export function colorParts(
  layers: Record<string, { glyph: string; color: number | null; paint?: LayerPaint }[]> | undefined,
  palettes: string[][] | undefined,
  palette: number,
  glyph: string,
  pathOf: (name: string) => string | undefined,
): ColorPart[] | null {
  const stack = layers?.[glyph];
  if (!stack?.length) return null;
  const colors = palettes?.[palette] ?? palettes?.[0] ?? [];
  return stack.flatMap((l) => {
    const d = pathOf(l.glyph);
    if (!d) return [];
    const fill = l.color === null ? null : cssColor(colors[l.color] ?? "#000000FF");
    return [l.paint ? { d, fill, paint: resolvePaint(l.paint, colors) } : { d, fill }];
  });
}

/** A stop's or a flat layer's CSS colour; null (the text colour) is `ink`. */
export function stopColor(colors: string[], color: number | null, ink = "var(--ink)"): string {
  return color === null ? ink : cssColor(colors[color] ?? "#000000FF");
}

/**
 * A CSS background that previews a gradient in a small swatch: linear bottom to top, radial from the centre; `bar`
 * lays any gradient's stops out left to right.
 */
export function paintCss(paint: LayerPaint, colors: string[], bar = false): string {
  const stops = paint.stops.map((s) => `${stopColor(colors, s.color)} ${Math.round(s.offset * 100)}%`).join(", ");
  if (bar) return `linear-gradient(to right, ${stops})`;
  return paint.type === "linear" ? `linear-gradient(to top, ${stops})` : `radial-gradient(circle closest-side, ${stops})`;
}

/** The gradient with one more stop halfway along its largest gap, in the colour of the stop before it. */
export function withNewStop(paint: LayerPaint): LayerPaint {
  const s = paint.stops;
  let at = 0;
  for (let i = 1; i < s.length - 1; i++) if (s[i + 1].offset - s[i].offset > s[at + 1].offset - s[at].offset) at = i;
  const stop = { offset: Math.round(((s[at].offset + s[at + 1].offset) / 2) * 1000) / 1000, color: s[at].color };
  return { ...paint, stops: [...s.slice(0, at + 1), stop, ...s.slice(at + 1)] };
}

/** A gradient with its stops in CSS colours (null: the text colour), ready to draw. */
export type CssPaint = { stops: { offset: number; color: string | null }[] } & (
  | { type: "linear"; start: [number, number]; end: [number, number] }
  | { type: "radial"; center: [number, number]; radius: number }
);

/** A layer's gradient with its palette indices turned into colours from `colors`. */
export function resolvePaint(paint: LayerPaint, colors: string[]): CssPaint {
  return { ...paint, stops: paint.stops.map((s) => ({ offset: s.offset, color: s.color === null ? null : cssColor(colors[s.color] ?? "#000000FF") })) };
}

/** The same gradient turned linear or radial, its points made to span the same stretch. */
export function reshape(paint: LayerPaint, type: "linear" | "radial"): LayerPaint {
  if (paint.type === type) return paint;
  if (paint.type === "linear") {
    const [[x0, y0], [x1, y1]] = [paint.start, paint.end];
    return { type: "radial", stops: paint.stops, center: [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)], radius: Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2)) };
  }
  const [cx, cy] = paint.center;
  return { type: "linear", stops: paint.stops, start: [cx, cy - paint.radius], end: [cx, cy + paint.radius] };
}
