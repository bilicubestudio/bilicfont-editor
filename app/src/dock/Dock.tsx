// The panel dock on the right of the workspace. Open, it stacks the panels (fold by the title, drag the title to
// reorder, × to close); as icons, it is a narrow strip and a click opens one panel beside it. Closed panels come
// back from the Window menu.
import {
  Anchor,
  AlignStartVertical,
  Baseline,
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Component,
  Image,
  Scaling,
  Spline,
  SquareDashed,
  SquareRoundCorner,
  SquaresUnite,
  Type,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FontPanel, GlyphInfoPanel, MetricsPanel } from "../components/FontPanels";
import type { OpenDoc } from "../store";
import { useDock } from "./dockStore";
import { PANEL_TITLES, visiblePanels, type PanelId } from "./layout";

export const PANEL_ICONS: Record<PanelId, LucideIcon> = {
  font: Type,
  metrics: Baseline,
  glyph: CaseSensitive,
  transform: Scaling,
  align: AlignStartVertical,
  pathfinder: SquaresUnite,
  offset: SquareDashed,
  corners: SquareRoundCorner,
  path: Spline,
  components: Component,
  anchors: Anchor,
  background: Image,
};

/** Header buttons keep keyboard focus on the canvas, so tool shortcuts keep working; Tab still reaches them. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

function PanelBody({ id, doc, selectedGlyph }: { id: PanelId; doc: OpenDoc; selectedGlyph: string | null }) {
  const setSlot = useDock((s) => s.setSlot);
  // A stable ref, so the slot isn't dropped and re-added on every render.
  const slotRef = useCallback((el: HTMLDivElement | null) => setSlot(id, el), [id, setSlot]);
  let content: ReactNode = null;
  if (id === "font") content = <FontPanel doc={doc} />;
  else if (id === "metrics") content = <MetricsPanel doc={doc} />;
  else if (id === "glyph") content = <GlyphInfoPanel doc={doc} selectedGlyph={selectedGlyph} />;
  return content ? <div className="dock-body">{content}</div> : <div className="dock-body" ref={slotRef} />;
}

type DragState = { id: PanelId; startY: number; moved: boolean; before: PanelId | null | undefined };

export default function Dock({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const order = useDock((s) => s.order);
  const hidden = useDock((s) => s.hidden);
  const folded = useDock((s) => s.folded);
  const icons = useDock((s) => s.icons);
  const flyout = useDock((s) => s.flyout);
  const counts = useDock((s) => s.counts);
  const { move, setHidden, setFolded, setIcons, setFlyout } = useDock.getState();
  const shown = visiblePanels({ order, hidden, folded, icons }, !!doc.editing);

  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  // Dragging a title: past 4 px it becomes a move; the gap it would land in shows as a line.
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved && Math.abs(e.clientY - d.startY) < 4) return;
      let before: PanelId | null = null;
      for (const el of listRef.current?.querySelectorAll<HTMLElement>("[data-panel]") ?? []) {
        const r = el.getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          before = el.dataset.panel as PanelId;
          break;
        }
      }
      setDrag({ ...d, moved: true, before });
    };
    const onUp = () => {
      const d = dragRef.current;
      if (d?.moved && d.before !== undefined) move(d.id, d.before);
      // Let the click that follows a drag pass without folding the panel.
      setTimeout(() => setDrag(null), 0);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The flyout closes on Escape or a click outside the dock.
  const dockRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: MouseEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFlyout(null);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [flyout, setFlyout]);

  if (icons) {
    const open = flyout && shown.includes(flyout) ? flyout : null;
    return (
      <aside className="dock icons" ref={dockRef} aria-label="Panels">
        <button className="dock-mode" onMouseDown={keepFocus} onClick={() => setIcons(false)} title="Show panels" aria-label="Show panels">
          <ChevronsLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {shown.map((id) => {
          const Icon = PANEL_ICONS[id];
          return (
            <button
              key={id}
              className={`dock-icon${open === id ? " on" : ""}`}
              onMouseDown={keepFocus}
              onClick={() => setFlyout(open === id ? null : id)}
              title={PANEL_TITLES[id]}
              aria-label={PANEL_TITLES[id]}
              aria-expanded={open === id}
            >
              <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          );
        })}
        {open ? (
          <section className="dock-flyout" aria-label={PANEL_TITLES[open]}>
            <header className="dock-head">
              <span className="dock-title">{PANEL_TITLES[open]}</span>
              <button className="dock-close" onMouseDown={keepFocus} onClick={() => setFlyout(null)} title="Close" aria-label="Close">
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </header>
            <PanelBody id={open} doc={doc} selectedGlyph={selectedGlyph} />
          </section>
        ) : null}
      </aside>
    );
  }

  return (
    <aside className="dock" ref={dockRef} aria-label="Panels">
      <div className="dock-top">
        <button className="dock-mode" onMouseDown={keepFocus} onClick={() => setIcons(true)} title="Collapse to icons" aria-label="Collapse panels to icons">
          <ChevronsRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div className={`dock-list${drag?.moved ? " dragging" : ""}`} ref={listRef}>
        {shown.map((id) => {
          const isFolded = folded.includes(id);
          const Chevron = isFolded ? ChevronRight : ChevronDown;
          const count = counts[id];
          const dropHere = drag?.moved && drag.before === id && drag.id !== id;
          return (
            <section key={id} data-panel={id} className={`dock-panel${drag?.moved && drag.id === id ? " lifted" : ""}${dropHere ? " drop-before" : ""}`}>
              <header
                className="dock-head"
                onPointerDown={(e) => {
                  if (e.button !== 0 || (e.target as HTMLElement).closest(".dock-close")) return;
                  setDrag({ id, startY: e.clientY, moved: false, before: undefined });
                }}
              >
                <button
                  className="dock-fold"
                  onMouseDown={keepFocus}
                  onClick={() => !dragRef.current?.moved && setFolded(id, !isFolded)}
                  aria-expanded={!isFolded}
                  title="Fold or unfold; drag to move the panel"
                >
                  <Chevron size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className="dock-title">{PANEL_TITLES[id]}</span>
                  {count ? <span className="dock-count">{count}</span> : null}
                </button>
                <button className="dock-close" onMouseDown={keepFocus} onClick={() => setHidden(id, true)} title="Close panel (Window menu brings it back)" aria-label={`Close ${PANEL_TITLES[id]}`}>
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </header>
              {isFolded ? null : <PanelBody id={id} doc={doc} selectedGlyph={selectedGlyph} />}
            </section>
          );
        })}
        <div className={`dock-end${drag?.moved && drag.before === null ? " drop-before" : ""}`} />
      </div>
    </aside>
  );
}
