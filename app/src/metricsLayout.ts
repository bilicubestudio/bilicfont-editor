// Where the Metrics view puts its numbers: on the edge or gap they belong to, never on top of each other.

/** Rough width of a small number label (11px UI font), px. */
export const labelWidth = (text: string) => text.length * 6.4 + 4;

export interface Label {
  /** Where the label is anchored, px. */
  x: number;
  /** "start": the label begins at x; "end": it ends at x; "center": it is centered on x. */
  align: "start" | "end" | "center";
  text: string;
}

/** Left edge and width of a label. */
export function labelBox(l: Label): { left: number; width: number } {
  const width = labelWidth(l.text);
  const left = l.align === "start" ? l.x : l.align === "end" ? l.x - width : l.x - width / 2;
  return { left, width };
}

/**
 * Which labels to show, in order: a label that would overlap the last shown one is hidden (its value is still
 * reachable by selecting the glyph or gap). `keep` marks labels that always show, such as the selected one;
 * a shown label that would collide with a kept one is hidden instead.
 */
export function visibleLabels(labels: Label[], keep: (i: number) => boolean = () => false, gap = 2): boolean[] {
  const boxes = labels.map(labelBox);
  const shown = labels.map((_, i) => keep(i));
  const clashes = (i: number, j: number) => boxes[i].left < boxes[j].left + boxes[j].width + gap && boxes[j].left < boxes[i].left + boxes[i].width + gap;
  let last = -1;
  labels.forEach((_, i) => {
    if (shown[i]) {
      last = i;
      return;
    }
    if (last >= 0 && clashes(i, last)) return;
    // Look ahead to kept labels it would cover.
    if (labels.some((__, j) => j > i && shown[j] && clashes(i, j))) return;
    shown[i] = true;
    last = i;
  });
  return shown;
}

/** The Metrics view cursor: a glyph, or the gap before glyph `index` (between it and the glyph on its left). */
export type MetricsCursor = { kind: "glyph" | "gap"; index: number };

/** Every place the cursor can go, left to right: the gap before a glyph comes just before that glyph. */
export function cursorStops(glyphs: { name: string | null }[]): MetricsCursor[] {
  const out: MetricsCursor[] = [];
  glyphs.forEach((g, i) => {
    if (!g.name) return;
    if (i > 0 && glyphs[i - 1]?.name) out.push({ kind: "gap", index: i });
    out.push({ kind: "glyph", index: i });
  });
  return out;
}

/** The cursor one stop left (-1) or right (+1); from nothing it goes to the first or last stop. */
export function stepCursor(stops: MetricsCursor[], cur: MetricsCursor | null, dir: -1 | 1): MetricsCursor | null {
  if (!stops.length) return null;
  const at = cur ? stops.findIndex((s) => s.kind === cur.kind && s.index === cur.index) : -1;
  if (at < 0) return dir > 0 ? stops[0] : stops[stops.length - 1];
  return stops[Math.min(stops.length - 1, Math.max(0, at + dir))];
}

/**
 * What an arrow key with modifiers changes at the cursor, and by how much: Alt on a gap changes its kerning,
 * Alt on a glyph its right sidebearing, Ctrl on a glyph its left sidebearing; 10 units, 1 with Shift. ← lowers
 * the value, → raises it. Null when the keys change nothing here (plain arrows move the cursor instead).
 */
export function arrowChange(
  cur: MetricsCursor | null,
  key: string,
  mods: { alt: boolean; ctrl: boolean; shift: boolean },
): { what: "kern" | "left" | "right"; delta: number } | null {
  if (!cur || (key !== "ArrowLeft" && key !== "ArrowRight")) return null;
  const delta = (key === "ArrowLeft" ? -1 : 1) * (mods.shift ? 1 : 10);
  if (mods.alt && !mods.ctrl) return { what: cur.kind === "gap" ? "kern" : "right", delta };
  if (mods.ctrl && !mods.alt && cur.kind === "glyph") return { what: "left", delta };
  return null;
}
