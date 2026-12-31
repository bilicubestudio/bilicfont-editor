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
