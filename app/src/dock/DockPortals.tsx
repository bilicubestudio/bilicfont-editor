// Renders each panel's content into its place in the dock, wherever the dock shows it (a panel or the flyout).
// The glyph editor keeps the state; only the markup moves.
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDock } from "./dockStore";
import type { PanelId } from "./layout";

export function DockPortals({ panels }: { panels: Partial<Record<PanelId, ReactNode>> }) {
  const slots = useDock((s) => s.slots);
  return (
    <>
      {(Object.keys(panels) as PanelId[]).map((id) => {
        const slot = slots[id];
        return slot ? createPortal(panels[id], slot, id) : null;
      })}
    </>
  );
}
