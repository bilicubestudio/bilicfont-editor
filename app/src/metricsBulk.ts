// Words and arguments for the metrics tools of M18.2: copy and paste metrics, sidebearings for many glyphs.

export interface CopiedMetrics {
  name: string;
  width: number;
  left: number | null;
  right: number | null;
}

export type Side = "left" | "right" | "both";
export type Change = "set" | "increment" | "scale";

/** What spacing.setBearings gets for a side, a kind of change and a value. */
export function bearingsArgs(side: Side, mode: Change, value: number): { left?: number; right?: number; mode: Change } {
  const v = mode === "set" ? Math.round(value) : value;
  return { ...(side !== "right" ? { left: v } : {}), ...(side !== "left" ? { right: v } : {}), mode };
}

/** The Metrics menu's paste items: what each pastes, with the copied value in the label. */
export function pasteItems(c: CopiedMetrics | null): { what: "width" | "left" | "right" | "both"; label: string; ok: boolean }[] {
  const v = (n: number | null | undefined) => (c && n != null ? ` (${Math.round(n)})` : "");
  const hasSides = !!c && c.left != null && c.right != null;
  return [
    { what: "width", label: `Paste width${v(c?.width)}`, ok: !!c },
    { what: "left", label: `Paste left sidebearing${v(c?.left)}`, ok: hasSides },
    { what: "right", label: `Paste right sidebearing${v(c?.right)}`, ok: hasSides },
    { what: "both", label: "Paste both sidebearings", ok: hasSides },
  ];
}

/** What Remove kerning pairs did. */
export function removedText(removed: number, classesKept: number): string {
  const pairs = removed ? `Removed ${removed} kerning pair${removed === 1 ? "" : "s"}.` : "No kerning pairs to remove.";
  return classesKept ? `${pairs} Kerning classes stay; edit them in the Kerning panel.` : pairs;
}
