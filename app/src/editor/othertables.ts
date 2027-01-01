// Text forms for Element → Other tables (M20.4): the MATH table's glyph parts and math kerning, and lists of names,
// written one item per line so they can be typed and read back without a grid for every value.

export interface MathPart { glyph: string; extender: boolean; start: number; end: number; advance: number }
export type KernPairs = [number, number][];

/** "AxisHeight" → "Axis height", "ScriptPercentScaleDown" → "Script percent scale down". */
export function constantLabel(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").split(" ");
  return words.map((w, i) => (i === 0 ? w : w.toLowerCase())).join(" ");
}

/** Names separated by spaces or commas. */
export function parseNames(text: string): string[] {
  return text.split(/[\s,]+/).filter(Boolean);
}

const int = (s: string) => (/^-?\d+$/.test(s) ? Number(s) : null);

/** One part a line: "glyph start end advance", with "extender" (or "ext") after it for a part that repeats. */
export function parseParts(text: string): MathPart[] | string {
  const out: MathPart[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const words = line.split(/\s+/);
    const extender = words.length === 5 && /^ext(ender)?$/i.test(words[4]);
    if (words.length !== 4 && !extender) return `Line ${i + 1}: write the glyph name, start, end and advance, then "extender" for a part that repeats.`;
    const [start, end, advance] = words.slice(1, 4).map(int);
    if (start === null || end === null || advance === null) return `Line ${i + 1}: start, end and advance are whole numbers.`;
    out.push({ glyph: words[0], extender, start, end, advance });
  }
  return out;
}

export function formatParts(parts: MathPart[]): string {
  return parts.map((p) => `${p.glyph} ${p.start} ${p.end} ${p.advance}${p.extender ? " extender" : ""}`).join("\n");
}

/** Math kerning at one corner: "kern at height" pairs separated by commas, such as "10 at 100, 20 at 800". The last
 *  height is where the last kern ends and can be left out ("20"). */
export function parseKern(text: string): KernPairs | string {
  const out: KernPairs = [];
  const items = text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  for (const item of items) {
    const m = item.match(/^(-?\d+)(?:\s*(?:at|@)\s*(-?\d+))?$/i);
    if (!m) return `"${item}": write a kern, or a kern at a height, such as 10 at 100.`;
    out.push([Number(m[1]), m[2] === undefined ? 0 : Number(m[2])]);
  }
  return out;
}

export function formatKern(pairs: KernPairs | undefined): string {
  return (pairs ?? []).map(([k, h]) => `${k} at ${h}`).join(", ");
}
