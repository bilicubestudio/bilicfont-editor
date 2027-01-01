// Helpers for Metrics → Vertical metrics (M20.5): kerning classes typed one class a line, and the offsets grid that
// follows their number.

/** One class a line, glyph names separated by spaces; empty lines are skipped. */
export function parseClassLines(text: string): string[][] {
  return text.split(/\r?\n/).map((l) => l.split(/[\s,]+/).filter(Boolean)).filter((c) => c.length);
}

export function formatClassLines(classes: string[][]): string {
  return classes.map((c) => c.join(" ")).join("\n");
}

/** The offsets grid resized to rows × cols, keeping the values that still have a place. */
export function resizeGrid(grid: string[][], rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => grid[r]?.[c] ?? "0"));
}

/** FontForge's flat offsets, with class 0 (glyphs in no class) first in each row and column, as a grid without it. */
export function gridFromFlat(flat: number[], rows: number, cols: number): string[][] {
  const width = cols + 1;
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => String(flat[(r + 1) * width + c + 1] ?? 0)));
}

/** The grid as whole numbers, or the first cell that is not one. */
export function gridNumbers(grid: string[][]): number[][] | string {
  const out: number[][] = [];
  for (const [r, row] of grid.entries()) {
    const nums: number[] = [];
    for (const [c, v] of row.entries()) {
      const s = v.trim() || "0";
      if (!/^-?\d+$/.test(s)) return `Row ${r + 1}, column ${c + 1}: kerning is a whole number.`;
      nums.push(Number(s));
    }
    out.push(nums);
  }
  return out;
}
