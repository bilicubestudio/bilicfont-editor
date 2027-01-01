// The cvt (control values) box of Hints → Instruction tables, read as numbers.

/** The cvt box as numbers, one or more per line, or the first problem in words. */
export function parseCvt(text: string): number[] | string {
  const words = text.split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const w of words) {
    const n = Number(w);
    if (!Number.isInteger(n) || n < -32768 || n > 32767) return `Control values are whole numbers from -32768 to 32767 ("${w}").`;
    out.push(n);
  }
  return out;
}
