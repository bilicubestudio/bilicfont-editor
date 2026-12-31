// The width of the panel dock, set by dragging its left edge like the text preview's top edge; kept between a width
// that still fits the panels' rows and one that leaves the glyph grid or canvas room beside it.
import { create } from "zustand";

export const DOCK_WIDTH = { initial: 240, min: 220, max: 520, work: 360 };
const KEY = "bilic.dockWidth";

/**
 * The dock's width after a drag: at least its least width, at most its greatest, and never so wide that less than
 * `work` px is left of `room`, the width the dock shares with the work area (and the AI panel when it is open).
 */
export function clampDockWidth(w: number, room: number): number {
  const most = Math.max(DOCK_WIDTH.min, Math.min(DOCK_WIDTH.max, room - DOCK_WIDTH.work));
  return Math.round(Math.min(most, Math.max(DOCK_WIDTH.min, w)));
}

/** The stored width, or the initial one when nothing (or nonsense) is stored. */
export function storedDockWidth(value: string | null): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(Math.min(DOCK_WIDTH.max, Math.max(DOCK_WIDTH.min, n))) : DOCK_WIDTH.initial;
}

export const useDockWidth = create<{ width: number; setWidth: (w: number, keep?: boolean) => void }>((set) => ({
  width: storedDockWidth(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY)),
  setWidth: (width, keep = false) => {
    set({ width });
    if (keep) localStorage.setItem(KEY, String(width));
  },
}));
