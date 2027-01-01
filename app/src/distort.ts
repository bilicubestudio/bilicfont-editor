// Non-linear transform, Perspective and Insert text outlines (M19.4): the words and numbers the dialogs show, kept
// apart from React so they can be tested.
import type { Contour, DistortResult, SystemFont } from "./engine.ts";

export interface Preset {
  label: string;
  x: string;
  y: string;
}

const r = (v: number) => String(Math.round(v));

/** Starting formulas, sized to the font's em so they show clearly in any font. */
export function formulaPresets(em: number): Preset[] {
  const c = em / 4;
  return [
    { label: "Slant", x: "x + y/5", y: "y" },
    { label: "Wave", x: `x + sin(y/${r(em / 12)})*${r(em / 40)}`, y: "y" },
    { label: "Narrow top", x: `${r(c)} + (x - ${r(c)})*(1 - y/${r(em * 2)})`, y: "y" },
    { label: "Arch", x: "x", y: `y + ${r(em / 10)}*sin(x/${r(em / 3)})` },
  ];
}

/** A number typed in a field, or null when it isn't one. */
export function parseNum(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Number(t);
}

export interface PerspectiveFields {
  tilt: string;
  turn: string;
  distance: string;
}

/** What is wrong with the perspective fields, or null. */
export function perspectiveProblem(f: PerspectiveFields, em: number): string | null {
  const tilt = parseNum(f.tilt);
  const turn = parseNum(f.turn);
  if (tilt === null || turn === null) return "Tilt and turn are numbers of degrees.";
  if (Math.abs(tilt) > 80 || Math.abs(turn) > 80) return "Tilt and turn are between -80° and 80°.";
  if (tilt === 0 && turn === 0) return "Give a tilt or a turn.";
  const d = parseNum(f.distance);
  if (d === null) return "The distance is a number of units.";
  if (d < em / 4 || d > em * 1000) return `The distance is between ${Math.floor(em / 4)} and ${em * 1000} units.`;
  return null;
}

/** The line shown before applying: which glyphs lose their components. */
export function componentsNote(result: DistortResult | null): string {
  const c = result?.components ?? [];
  if (!c.length) return "";
  const who = c.length <= 3 ? c.join(", ") : `${c.slice(0, 3).join(", ")} and ${c.length - 3} more`;
  return `Components in ${who} become outlines: components can't bend. Undo brings them back.`;
}

/** The box around some outlines, with a margin, as an SVG viewBox in font units (y flipped by the caller). */
export function outlineBox(sets: Contour[][], width = 0): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const cs of sets)
    for (const c of cs)
      for (const p of c.points) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
  if (!Number.isFinite(x0)) return null;
  if (width > 0) {
    x0 = Math.min(x0, 0);
    x1 = Math.max(x1, width);
  }
  const m = Math.max(x1 - x0, y1 - y0) * 0.06 + 1;
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}

/** The installed fonts that match what is typed: every word in the family, style or full name. */
export function matchFonts(fonts: SystemFont[], query: string): SystemFont[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return fonts;
  return fonts.filter((f) => {
    const hay = `${f.family} ${f.style} ${f.name}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** How an installed font is listed. */
export function fontLabel(f: SystemFont): string {
  const plain = !f.style || /^(regular|normal|book|roman)$/i.test(f.style);
  return !plain && !f.name.toLowerCase().includes(f.style.toLowerCase()) ? `${f.name} ${f.style}` : f.name;
}

/** The note under the text preview: characters the chosen font doesn't have. */
export function missingNote(missing: string[]): string {
  if (!missing.length) return "";
  const shown = missing.map((ch) => (/\s/.test(ch) ? JSON.stringify(ch) : ch)).join(" ");
  return `Not in that font, left out: ${shown}`;
}
