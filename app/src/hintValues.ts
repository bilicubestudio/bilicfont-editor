// The Hinting values dialog's number fields: blue zones as bottom-top pairs, stem widths as a list.

/** "-12 0, 500 512" (or with brackets) as numbers; null when something in it is not a number. */
export function parseNumbers(text: string): number[] | null {
  const parts = text.replace(/[[\]]/g, " ").split(/[\s,;]+/).filter(Boolean);
  const nums = parts.map((p) => Number(p.replace("\u2212", "-")));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/** Numbers for a field: blue zones as pairs "bottom top, bottom top", stem widths as "80 84". */
export function formatNumbers(values: number[], pairs: boolean): string {
  if (!pairs) return values.join(" ");
  const out: string[] = [];
  for (let i = 0; i < values.length; i += 2) out.push(values.slice(i, i + 2).join(" "));
  return out.join(", ");
}
