// Selecting glyphs in the glyph grid: click, Ctrl+click, Shift+click and drag. No app state, so tests can import it.

export interface GridSelection {
  /** Selected glyph names, in grid order. */
  selection: string[];
  /** The glyph the Glyph panel shows and Enter opens: the one clicked last. */
  primary: string | null;
  /** Where a Shift+click range starts. */
  anchor: string | null;
}

export const NO_SELECTION: GridSelection = { selection: [], primary: null, anchor: null };

/**
 * The selection after glyphs were added: the new ones, so they are easy to find among the old.
 * In a font that had no glyphs every cell is new, and picking them all would only paint the whole grid blue: nothing then.
 */
export function selectionAfterAdding(hadGlyphs: number, added: string[]): GridSelection | null {
  if (!added.length) return null;
  if (!hadGlyphs) return NO_SELECTION;
  return { selection: added, primary: added[0], anchor: added[0] };
}

/** Names from a to b (either order) as they appear in the grid. */
export function range(order: string[], a: string, b: string): string[] {
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  if (i < 0 || j < 0) return j < 0 ? [] : [b];
  return order.slice(Math.min(i, j), Math.max(i, j) + 1);
}

const inOrder = (order: string[], names: Iterable<string>) => {
  const set = new Set(names);
  return order.filter((n) => set.has(n));
};

/** A click on a cell. Ctrl toggles it, Shift selects the run from the anchor, both add the run. */
export function clickSelect(
  order: string[],
  current: GridSelection,
  name: string,
  mods: { shift?: boolean; ctrl?: boolean },
): GridSelection {
  if (mods.shift) {
    const from = current.anchor ?? current.primary ?? name;
    const run = range(order, from, name);
    const selection = mods.ctrl ? inOrder(order, [...current.selection, ...run]) : run;
    return { selection, primary: name, anchor: from };
  }
  if (mods.ctrl) {
    const had = current.selection.includes(name);
    const selection = had ? current.selection.filter((n) => n !== name) : inOrder(order, [...current.selection, name]);
    const primary = had ? (current.primary === name ? (selection[selection.length - 1] ?? null) : current.primary) : name;
    return { selection, primary, anchor: name };
  }
  return { selection: [name], primary: name, anchor: name };
}

/** Dragging across cells from `start` to `over`; with Ctrl the run adds to what was selected before the drag. */
export function dragSelect(order: string[], before: GridSelection, start: string, over: string, ctrl: boolean): GridSelection {
  const run = range(order, start, over);
  return { selection: ctrl ? inOrder(order, [...before.selection, ...run]) : run, primary: over, anchor: start };
}

/** Keep only glyphs that still exist, e.g. after a delete, a rename or an undo. */
export function prune(current: GridSelection, exists: (name: string) => boolean): GridSelection {
  const selection = current.selection.filter(exists);
  const primary = current.primary && exists(current.primary) ? current.primary : (selection[selection.length - 1] ?? null);
  const anchor = current.anchor && exists(current.anchor) ? current.anchor : primary;
  return { selection, primary, anchor };
}
