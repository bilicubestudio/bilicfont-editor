// The panel dock on the right of the workspace. Panels sit in groups shown as tabs; groups stack top to bottom.
// Drag a tab onto another group's tabs to join it, or between groups to stand alone; drag the empty part of a
// group's tab row to move the whole group. As icons the dock is a narrow strip and a click opens that panel's
// group beside it. Drag a tab or a group out over the work area and it floats there; drag a floating group by its
// tab row to move it, or back onto the dock to dock it. Closed panels come back from the Window menu.
import {
  Anchor,
  AlignStartVertical,
  Baseline, BetweenHorizontalStart, Layers, Layers2,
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
  Palette,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FontPanel, GlyphInfoPanel, MetricsPanel } from "../components/FontPanels";
import { KerningPanel } from "../components/KerningPanel";
import { MastersPanel } from "../components/MastersPanel";
import { ColorsPanel } from "../components/ColorsPanel";
import { clampDockWidth, DOCK_WIDTH, useDockWidth } from "./dockWidth";
import type { OpenDoc } from "../store";
import { useDock } from "./dockStore";
import { PANEL_TITLES, visibleFloats, visibleGroups, type DropTarget, type PanelId, type PlaceTarget, type ShownGroup } from "./layout";

export const PANEL_ICONS: Record<PanelId, LucideIcon> = {
  font: Type,
  metrics: Baseline,
  kerning: BetweenHorizontalStart,
  masters: Layers2,
  colors: Palette,
  glyph: CaseSensitive,
  transform: Scaling,
  align: AlignStartVertical,
  pathfinder: SquaresUnite,
  objects: Layers,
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
  else if (id === "kerning") content = <KerningPanel doc={doc} />;
  else if (id === "masters") content = <MastersPanel doc={doc} />;
  else if (id === "colors") content = <ColorsPanel doc={doc} selectedGlyph={selectedGlyph} />;
  else if (id === "glyph") content = <GlyphInfoPanel doc={doc} selectedGlyph={selectedGlyph} />;
  return content ? <div className="dock-body">{content}</div> : <div className="dock-body" ref={slotRef} />;
}

type DragState = {
  kind: "tab" | "group";
  id: PanelId;
  /** Whether the dragged panel or group started in the dock or floating. */
  from: "dock" | "float";
  startX: number;
  startY: number;
  /** Where the pointer holds it, from its top-left corner, so a floating group doesn't jump under the pointer. */
  grabX: number;
  grabY: number;
  moved: boolean;
  target: PlaceTarget | null;
};

const FLOAT_W = 240;

/** Where a tab dragged at (x, y) would land among the tabs of `head`, a group's tab row. */
function joinAt(head: HTMLElement, group: PanelId, d: DragState, x: number): DropTarget {
  let before: PanelId | null = null;
  for (const tab of head.querySelectorAll<HTMLElement>("[data-tab]")) {
    const tr = tab.getBoundingClientRect();
    if (tab.dataset.tab !== d.id && x < tr.left + tr.width / 2) {
      before = tab.dataset.tab as PanelId;
      break;
    }
  }
  return { join: group, before };
}

/** Where a drag at (x, y) would land, from the groups drawn in `list`. */
function dropAt(list: HTMLElement, d: DragState, x: number, y: number): DropTarget {
  for (const el of list.querySelectorAll<HTMLElement>("[data-group]")) {
    const r = el.getBoundingClientRect();
    const head = el.querySelector<HTMLElement>(".dock-head")!.getBoundingClientRect();
    if (d.kind === "tab" && y >= head.top && y <= head.bottom) return joinAt(el, el.dataset.group as PanelId, d, x);
    if (y < r.top + r.height / 2) return { gap: el.dataset.group as PanelId };
  }
  return { gap: null };
}

/**
 * Where a drag at (x, y) would land among the icon groups drawn in `dock`: an icon over a group's icons joins it,
 * before the icon whose middle is below the pointer; over a group's grip (its top edge) it goes into a group of its
 * own above it. A whole group goes into the gap above the group whose middle is below the pointer.
 */
function iconDropAt(dock: HTMLElement, d: DragState, y: number): DropTarget {
  const groups = [...dock.querySelectorAll<HTMLElement>(".dock-icon-group[data-group]")];
  for (const el of groups) {
    const r = el.getBoundingClientRect();
    const grip = el.querySelector<HTMLElement>(".dock-icon-grip")?.getBoundingClientRect();
    if (d.kind === "tab" && y >= r.top && y <= r.bottom && grip && y <= grip.bottom + 2) return { gap: el.dataset.group as PanelId };
    if (d.kind === "tab" && y >= r.top && y <= r.bottom) {
      let before: PanelId | null = null;
      for (const icon of el.querySelectorAll<HTMLElement>("[data-icon]")) {
        const ir = icon.getBoundingClientRect();
        if (icon.dataset.icon !== d.id && y < ir.top + ir.height / 2) {
          before = icon.dataset.icon as PanelId;
          break;
        }
      }
      return { join: el.dataset.group as PanelId, before };
    }
    if (y < r.top + r.height / 2) return { gap: el.dataset.group as PanelId };
  }
  return { gap: null };
}

function GroupHead(props: {
  group: ShownGroup;
  counts: Partial<Record<PanelId, number>>;
  drag: DragState | null;
  onTab: (id: PanelId) => void;
  onClose: () => void;
  closeLabel: string;
  onFold?: () => void;
  onStartDrag?: (kind: DragState["kind"], id: PanelId, e: React.PointerEvent) => void;
  /** A floating group goes back into the dock (double-click on its tab row). */
  onDock?: () => void;
}) {
  const { group, counts, drag, onTab, onClose, closeLabel, onFold, onStartDrag, onDock } = props;
  const target = drag?.moved && drag.target && !("float" in drag.target) ? drag.target : null;
  const joining = target && "join" in target && group.panels.includes(target.join);
  const Chevron = group.folded ? ChevronRight : ChevronDown;
  const tabsRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState("");
  const edges = useCallback(() => {
    // Which ends of the tab row have tabs scrolled out of sight: those ends fade out.
    const el = tabsRef.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setFade(left && right ? " fade-both" : left ? " fade-left" : right ? " fade-right" : "");
  }, []);
  useEffect(() => {
    // Tabs stay on one row; a narrow dock scrolls them, and the open tab is brought into view.
    tabsRef.current?.querySelector<HTMLElement>(".dock-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    edges();
  }, [group.active, group.panels.length, edges]);
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(edges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [edges]);
  return (
    <header
      className={`dock-head${joining ? " drop-join" : ""}`}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
        onStartDrag?.("group", group.panels[0], e);
      }}
      onDoubleClick={(e) => {
        if (!onDock || (e.target as HTMLElement).closest(".dock-close, .dock-fold")) return;
        onDock();
      }}
      title={onDock ? "Drag to move this group; double-click to put it back in the dock" : onStartDrag ? "Drag to move this group, or out of the dock to float it" : undefined}
    >
      {onFold ? (
        <button className="dock-fold" onMouseDown={keepFocus} onClick={onFold} aria-expanded={!group.folded} aria-label={group.folded ? "Unfold" : "Fold"} title={group.folded ? "Unfold" : "Fold"}>
          <Chevron size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
      <div
        className={`dock-tabs${fade}`}
        role="tablist"
        ref={tabsRef}
        onScroll={edges}
        onWheel={(e) => {
          const el = e.currentTarget;
          if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
        }}
      >
        {group.panels.map((id) => {
          const before = joining && target && "join" in target && target.before === id;
          return (
            <button
              key={id}
              role="tab"
              data-tab={id}
              aria-selected={group.active === id}
              className={`dock-tab${group.active === id ? " on" : ""}${before ? " drop-tab" : ""}${drag?.moved && drag.id === id ? " lifted" : ""}`}
              onMouseDown={keepFocus}
              onPointerDown={(e) => e.button === 0 && onStartDrag?.("tab", id, e)}
              onClick={() => !drag?.moved && onTab(id)}
              title={onStartDrag ? `${PANEL_TITLES[id]}: drag onto another group, between groups, or out to float it` : PANEL_TITLES[id]}
            >
              {PANEL_TITLES[id]}
              {counts[id] ? <span className="dock-count">{counts[id]}</span> : null}
            </button>
          );
        })}
        {joining && target && "join" in target && target.before === null ? <span className="drop-tab-end" /> : null}
      </div>
      <button className="dock-close" onMouseDown={keepFocus} onClick={onClose} title={closeLabel} aria-label={closeLabel}>
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </header>
  );
}

export default function Dock({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const groups = useDock((s) => s.groups);
  const active = useDock((s) => s.active);
  const hidden = useDock((s) => s.hidden);
  const folded = useDock((s) => s.folded);
  const icons = useDock((s) => s.icons);
  const flyout = useDock((s) => s.flyout);
  const counts = useDock((s) => s.counts);
  const floats = useDock((s) => s.floats);
  const st = useDock.getState();
  const layout = { groups, active, hidden, folded, icons, floats };
  const shown = visibleGroups(layout, !!doc.editing);
  const floating = visibleFloats(layout, !!doc.editing);

  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  // Where a drag at (x, y) would end: in the dock when over it, else floating in the work area.
  const targetAt = (d: DragState, x: number, y: number): PlaceTarget => {
    const dock = dockRef.current;
    // A tab over the tab row of a floating group joins it (the topmost one first).
    if (d.kind === "tab" && dock?.parentElement) {
      const heads = [...dock.parentElement.querySelectorAll<HTMLElement>(".dock-float[data-group]")].reverse();
      for (const el of heads) {
        const head = el.querySelector<HTMLElement>(".dock-head")!.getBoundingClientRect();
        if (x >= head.left && x <= head.right && y >= head.top && y <= head.bottom) return joinAt(el, el.dataset.group as PanelId, d, x);
      }
    }
    if (dock) {
      const r = dock.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        if (icons) return iconDropAt(dock, d, y);
        return listRef.current ? dropAt(listRef.current, d, x, y) : { gap: null };
      }
    }
    const ws = dock?.parentElement?.getBoundingClientRect();
    if (!ws) return { gap: null };
    const fx = Math.max(0, Math.min(ws.width - FLOAT_W, x - ws.left - d.grabX));
    const fy = Math.max(0, Math.min(ws.height - 28, y - ws.top - d.grabY));
    return { float: { x: Math.round(fx), y: Math.round(fy) } };
  };

  // A drag becomes a move past 4 px; the place it would land is marked while it lasts.
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return;
      setDrag({ ...d, moved: true, target: targetAt(d, e.clientX, e.clientY) });
    };
    let done = false;
    // The drag always ends: on release (placing it), or cancelled by Escape, a lost pointer, the window losing
    // focus, or a move with no button held (the release happened where the app could not see it).
    const finish = (placeIt: boolean) => {
      if (done) return;
      done = true;
      const d = dragRef.current;
      try {
        if (placeIt && d?.moved && d.target) st.place(d.kind, d.id, d.target);
      } finally {
        // Let the click that follows a drag pass without switching tabs.
        setTimeout(() => setDrag(null), 0);
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onMoveOrEnd = (e: PointerEvent) => (e.buttons === 0 ? finish(false) : onMove(e));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    };
    window.addEventListener("pointermove", onMoveOrEnd);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMoveOrEnd);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [drag?.id, drag?.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // The flyout closes on Escape or a click outside the dock.
  const dockRef = useRef<HTMLElement>(null);
  const width = useDockWidth((s) => s.width);
  const setWidth = useDockWidth((s) => s.setWidth);
  // The width the dock shares with the work area: the workspace without the AI panel.
  const room = () => {
    const ws = dockRef.current?.parentElement;
    return ws ? ws.clientWidth - (ws.querySelector<HTMLElement>(".ai-panel")?.offsetWidth ?? 0) : window.innerWidth;
  };
  // A smaller window, or the AI panel opening, narrows a wide dock so the work area keeps its room.
  useEffect(() => {
    const fit = () => {
      const w = useDockWidth.getState().width;
      const c = clampDockWidth(w, room());
      if (c !== w) setWidth(c);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  });
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const [x0, w0, space] = [e.clientX, width, room()];
    let w = w0;
    const move = (ev: PointerEvent) => {
      w = clampDockWidth(w0 + (x0 - ev.clientX), space);
      setWidth(w);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setWidth(w, true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: MouseEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) st.setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && st.setFlyout(null);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [flyout, st]);

  // The flyout lines up with the group of icons it belongs to (it stays put while switching its tabs), moved up
  // as far as needed to fit above the bottom of the dock.
  const flyRef = useRef<HTMLElement>(null);
  const [flyTop, setFlyTop] = useState(0);
  useLayoutEffect(() => {
    if (!icons || !flyout || !dockRef.current) return;
    const group = dockRef.current.querySelector<HTMLElement>(`[data-icon="${flyout}"]`)?.closest<HTMLElement>(".dock-icon-group");
    const room = dockRef.current.clientHeight - (flyRef.current?.offsetHeight ?? 0);
    setFlyTop(Math.max(0, Math.min(group?.offsetTop ?? 0, room)));
  });

  const startDrag = (from: DragState["from"]) => (kind: DragState["kind"], id: PanelId, e: React.PointerEvent) => {
    // A floating group is held where it was grabbed; anything else hangs from the pointer by its tab row.
    const box = (e.currentTarget as HTMLElement).closest<HTMLElement>(".dock-float")?.getBoundingClientRect();
    const grab = from === "float" && kind === "group" && box ? { grabX: e.clientX - box.left, grabY: e.clientY - box.top } : { grabX: 24, grabY: 12 };
    // Hold the pointer, so the release is seen even when it happens outside the window.
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    setDrag({ kind, id, from, startX: e.clientX, startY: e.clientY, ...grab, moved: false, target: null });
  };

  // Floating groups, and while a drag would float something, an outline where it would land.
  const target = drag?.moved ? drag.target : null;
  const floatTo = target && "float" in target ? target.float : null;
  const movingFloat = drag?.from === "float" && drag.kind === "group" ? drag.id : null;
  const floatLayer = (
    <>
      {floating.map((g) => {
        const live = floatTo && movingFloat && g.panels.includes(movingFloat) ? floatTo : null;
        return (
          <section
            key={g.panels[0]}
            data-group={g.panels[0]}
            className={`dock-float${live ? " moving" : ""}`}
            style={{ left: `min(${(live ?? g).x}px, calc(100% - ${FLOAT_W}px))`, top: `min(${(live ?? g).y}px, calc(100% - 28px))` }}
            onPointerDownCapture={() => st.raise(g.panels[0])}
            aria-label={`${PANEL_TITLES[g.active]} panel`}
          >
            <GroupHead
              group={g}
              counts={counts}
              drag={drag}
              onTab={(id) => {
                st.choose(id);
                if (g.folded) st.setFolded(id, false);
              }}
              onClose={() => st.setHidden(g.active, true)}
              closeLabel={`Close ${PANEL_TITLES[g.active]} (Window menu brings it back)`}
              onFold={() => st.setFolded(g.active, !g.folded)}
              onStartDrag={startDrag("float")}
              onDock={() => st.place("group", g.panels[0], { gap: null })}
            />
            {g.folded ? null : <PanelBody id={g.active} doc={doc} selectedGlyph={selectedGlyph} />}
          </section>
        );
      })}
      {floatTo && !movingFloat && drag ? (
        <div className="dock-float-ghost" style={{ left: floatTo.x, top: floatTo.y }}>
          {drag.kind === "tab" ? PANEL_TITLES[drag.id] : `${PANEL_TITLES[drag.id]} group`}
        </div>
      ) : null}
    </>
  );

  if (icons) {
    const openGroup = flyout ? shown.find((g) => g.panels.includes(flyout)) : undefined;
    return (
      <>
      {floatLayer}
      <aside className="dock icons" ref={dockRef} aria-label="Panels">
        <button className="dock-mode" onMouseDown={keepFocus} onClick={() => st.setIcons(false)} title="Show panels" aria-label="Show panels">
          <ChevronsLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {shown.map((g) => {
          // Icons drag like tabs and the grip above a group drags the whole group: to reorder, regroup or float.
          const gapHere = target && "gap" in target && target.gap === g.panels[0];
          const joinHere = target && "join" in target && g.panels.includes(target.join) ? target : null;
          const lifted = drag?.moved && drag.from === "dock" && drag.kind === "group" && g.panels.includes(drag.id);
          return (
            <div
              className={`dock-icon-group${gapHere ? " drop-before" : ""}${joinHere ? " drop-join" : ""}${lifted ? " lifted" : ""}`}
              key={g.panels[0]}
              data-group={g.panels[0]}
            >
              <div
                className="dock-icon-grip"
                onPointerDown={(e) => e.button === 0 && startDrag("dock")("group", g.panels[0], e)}
                title="Drag to move this group, or out of the dock to float it"
              />
              {g.panels.map((id) => {
                const Icon = PANEL_ICONS[id];
                const on = flyout === id;
                const before = joinHere && joinHere.before === id;
                return (
                  <button
                    key={id}
                    data-icon={id}
                    className={`dock-icon${on ? " on" : ""}${before ? " drop-icon" : ""}${drag?.moved && drag.id === id && drag.kind === "tab" ? " lifted" : ""}`}
                    onMouseDown={keepFocus}
                    onPointerDown={(e) => e.button === 0 && startDrag("dock")("tab", id, e)}
                    onClick={() => !drag?.moved && st.setFlyout(on ? null : id)}
                    title={`${PANEL_TITLES[id]}: drag to reorder, onto another group, or out to float it`}
                    aria-label={PANEL_TITLES[id]}
                    aria-expanded={on}
                  >
                    <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                );
              })}
              {joinHere && joinHere.before === null ? <span className="drop-icon-end" /> : null}
            </div>
          );
        })}
        <div className={`dock-end${target && "gap" in target && target.gap === null ? " drop-before" : ""}`} />
        {openGroup && flyout ? (
          <section className="dock-flyout" ref={flyRef} style={{ top: flyTop }} aria-label={PANEL_TITLES[flyout]}>
            <GroupHead
              group={{ ...openGroup, active: flyout, folded: false }}
              counts={counts}
              drag={null}
              onTab={(id) => st.choose(id)}
              onClose={() => st.setFlyout(null)}
              closeLabel="Close"
            />
            <PanelBody id={flyout} doc={doc} selectedGlyph={selectedGlyph} />
          </section>
        ) : null}
      </aside>
      </>
    );
  }

  return (
    <>
    {floatLayer}
    <aside className="dock" ref={dockRef} aria-label="Panels" style={{ width }}>
      <div
        className="dock-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Panel width"
        aria-valuenow={width}
        title="Drag to change the panels' width; double-click for the default"
        onPointerDown={startResize}
        onDoubleClick={() => setWidth(clampDockWidth(DOCK_WIDTH.initial, room()), true)}
      />
      <div className="dock-top">
        <button className="dock-mode" onMouseDown={keepFocus} onClick={() => st.setIcons(true)} title="Collapse to icons" aria-label="Collapse panels to icons">
          <ChevronsRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div className={`dock-list${drag?.moved ? " dragging" : ""}`} ref={listRef}>
        {!shown.length ? <p className="dock-hint dock-empty">Drag a floating panel here to dock it.</p> : null}
        {shown.map((g) => {
          const gapHere = target && "gap" in target && target.gap === g.panels[0];
          const lifted = drag?.moved && drag.from === "dock" && drag.kind === "group" && g.panels.includes(drag.id);
          return (
            <section key={g.panels[0]} data-group={g.panels[0]} className={`dock-group${gapHere ? " drop-before" : ""}${lifted ? " lifted" : ""}`}>
              <GroupHead
                group={g}
                counts={counts}
                drag={drag}
                onTab={(id) => {
                  st.choose(id);
                  if (g.folded) st.setFolded(id, false);
                }}
                onClose={() => st.setHidden(g.active, true)}
                closeLabel={`Close ${PANEL_TITLES[g.active]} (Window menu brings it back)`}
                onFold={() => st.setFolded(g.active, !g.folded)}
                onStartDrag={startDrag("dock")}
              />
              {g.folded ? null : <PanelBody id={g.active} doc={doc} selectedGlyph={selectedGlyph} />}
            </section>
          );
        })}
        <div className={`dock-end${target && "gap" in target && target.gap === null ? " drop-before" : ""}`} />
      </div>
    </aside>
    </>
  );
}
