// Where the Metrics view puts its fields: near the glyph or gap they belong to, but never on top of each other.

export interface Slot {
  /** Where the field would sit, centered, in px. */
  center: number;
  /** Its width in px. */
  width: number;
}

/**
 * Left edges for slots kept in order with at least `gap` px between them. Slots that would touch are moved as one
 * group, placed so the group's slots are as near their own centers as they can be (least squares), and the
 * first group starts at `min` or later.
 */
export function packSlots(slots: Slot[], gap = 2, min = 0): number[] {
  interface Group { first: number; offsets: number[]; left: number; width: number }
  const groups: Group[] = [];
  const fit = (g: Group) => {
    let sum = 0;
    for (let j = 0; j < g.offsets.length; j++) {
      const s = slots[g.first + j];
      sum += s.center - s.width / 2 - g.offsets[j];
    }
    g.left = sum / g.offsets.length;
  };
  slots.forEach((s, i) => {
    let g: Group = { first: i, offsets: [0], left: s.center - s.width / 2, width: s.width };
    for (;;) {
      const prev = groups[groups.length - 1];
      const floor = prev ? prev.left + prev.width + gap : min;
      if (g.left >= floor) break;
      if (!prev) {
        g.left = min;
        break;
      }
      // Join the previous group: this group's slots follow its last one.
      groups.pop();
      const shift = prev.width + gap;
      g = { first: prev.first, offsets: [...prev.offsets, ...g.offsets.map((o) => o + shift)], left: 0, width: shift + g.width };
      fit(g);
    }
    groups.push(g);
  });
  const lefts: number[] = [];
  for (const g of groups) for (const o of g.offsets) lefts.push(g.left + o);
  return lefts;
}

/** Narrowest box for a glyph's two sidebearing fields, px. */
export const SIDE_MIN = 92;
/** Width of a kerning field, px. */
export const KERN_WIDTH = 46;
