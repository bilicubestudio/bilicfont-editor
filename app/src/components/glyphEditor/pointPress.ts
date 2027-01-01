// What a press on a point does with the selection (Direct Selection and the pen tools' Ctrl): kept apart from the
// mouse handlers so it can be tested on its own.

export type PointPress =
  /** Shift-click on a picked point: it leaves the selection, nothing is dragged. */
  | { sel: Set<string>; drag: "none" }
  /** The handle alone is dragged, its anchor and the rest staying where they are. */
  | { sel: Set<string>; drag: "handle" }
  /** Every picked point moves together. `solo`: a picked anchor among others; a click without dragging keeps only it. */
  | { sel: Set<string>; drag: "move"; solo?: string };

/**
 * A press on point `k`, an anchor (onCurve) or a handle. Shift adds it to the selection or takes it out. Without
 * Shift a handle is always grabbed on its own, as in Illustrator, even when the whole contour is picked (the
 * Selection tool picks the handles too); an anchor already picked moves with the others (and, clicked without a drag,
 * becomes the only one picked), one not picked becomes the only one.
 */
export function pressPoint(sel: Set<string>, k: string, onCurve: boolean, shift: boolean): PointPress {
  if (shift) {
    const next = new Set(sel);
    if (next.has(k)) {
      next.delete(k);
      return { sel: next, drag: "none" };
    }
    next.add(k);
    return { sel: next, drag: next.size === 1 && !onCurve ? "handle" : "move" };
  }
  if (!onCurve) return { sel: new Set([k]), drag: "handle" };
  if (sel.has(k) && sel.size > 1) return { sel: new Set(sel), drag: "move", solo: k };
  return { sel: new Set([k]), drag: "move" };
}
