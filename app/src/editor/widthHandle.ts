// The advance width line is dragged by a small handle at its foot only, so clicks near the right side of a
// glyph don't move it by accident.

type View = { scale: number; ox: number; oy: number };

/** Half the handle's size, in screen pixels; it is hit a few pixels around that. */
export const WIDTH_HANDLE_HALF = 7;
const HIT = WIDTH_HANDLE_HALF + 3;

/** Where the handle sits on screen: just under the foot of the width line, which ends 10% of the em below the descender. */
export function widthHandleAt(view: View, width: number, descent: number, unitsPerEm: number): { x: number; y: number } {
  return {
    x: view.ox + width * view.scale,
    y: view.oy + (descent + unitsPerEm * 0.1) * view.scale + WIDTH_HANDLE_HALF + 2,
  };
}

/** Whether a screen point is on the width handle. */
export function onWidthHandle(sx: number, sy: number, view: View, width: number, descent: number, unitsPerEm: number): boolean {
  const h = widthHandleAt(view, width, descent, unitsPerEm);
  return Math.abs(sx - h.x) <= HIT && Math.abs(sy - h.y) <= HIT;
}
