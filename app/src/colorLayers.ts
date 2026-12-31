// Palettes and colour layers (M16.2) as plain data: colour strings, palette edits and which glyph a layer belongs to.
// Kept apart from the panel so the rules can be tested without React or the engine.
import type { ColorInfo } from "./engine";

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
}

/**
 * The shapes that draw `glyph` in colour, bottom to top, or null when it is no colour glyph (draw its own outline):
 * each layer's outline from `pathOf` in its colour from `palette` (the first palette when there is no such one).
 */
export function colorParts(
  layers: Record<string, { glyph: string; color: number | null }[]> | undefined,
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
    return d ? [{ d, fill: l.color === null ? null : cssColor(colors[l.color] ?? "#000000FF") }] : [];
  });
}
