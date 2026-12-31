import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { contextItems, useContextMenu } from "../contextMenu";
import { useEditorBus } from "../editorBus";
import { useMenus, type Item } from "./MenuBar";

/** The right-click menu on the glyph canvas and the glyph grid, drawn like the menu bar's menus. */
export default function ContextMenu() {
  const open = useContextMenu((s) => s.open);
  const hide = useContextMenu((s) => s.hide);
  const selectedPoints = useEditorBus((s) => s.selectedPoints);
  const menus = useMenus();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [sub, setSub] = useState<number | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const items = open ? contextItems(menus, open.kind, selectedPoints) : [];

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    setSub(null);
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && hide();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        hide();
        returnFocus.current?.focus();
      }
    };
    const onBlur = () => hide();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onBlur);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onBlur);
    };
  }, [open, hide]);

  // Keep the menu inside the window: open up or to the left when there is no room.
  useLayoutEffect(() => {
    if (!open || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    setPos({
      x: open.x + r.width > window.innerWidth - 4 ? Math.max(4, open.x - r.width) : open.x,
      y: open.y + r.height > window.innerHeight - 4 ? Math.max(4, window.innerHeight - 4 - r.height) : open.y,
    });
  }, [open, items.length]);

  if (!open || !items.length) return null;

  const run = (fn: () => unknown) => {
    hide();
    returnFocus.current?.focus();
    fn();
  };

  const render = (list: Item[], nested: boolean) =>
    list.map((it, j) => {
      if (it === "sep") return <div key={`sep${j}`} className="menubar-sep" role="separator" />;
      if ("sub" in it) {
        const shown = !nested && sub === j;
        return (
          <div key={it.label} className="menubar-subwrap" onMouseEnter={() => !nested && setSub(j)}>
            <button role="menuitem" aria-haspopup="menu" aria-expanded={shown} className={shown ? "open" : ""} onClick={() => setSub(sub === j ? null : j)}>
              <span className="menubar-check" aria-hidden="true" />
              <span className="menubar-label">{it.label}</span>
              <span className="menubar-shortcut menubar-arrow" aria-hidden="true">›</span>
            </button>
            {shown ? (
              <div className={`menubar-dropdown menubar-sub${pos && pos.x + 2 * (ref.current?.offsetWidth ?? 0) > window.innerWidth ? " to-left" : ""}`} role="menu" aria-label={it.label}>
                {render(it.sub, true)}
              </div>
            ) : null}
          </div>
        );
      }
      return (
        <button
          key={it.label}
          role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={it.checked === undefined ? undefined : it.checked}
          onMouseEnter={() => !nested && setSub(null)}
          onClick={() => run(it.run)}
        >
          <span className="menubar-check" aria-hidden="true">{it.checked ? "✓" : ""}</span>
          <span className="menubar-label">{it.label}</span>
          <span className="menubar-shortcut">{it.shortcut ?? ""}</span>
        </button>
      );
    });

  return (
    <div
      ref={ref}
      className="menubar-dropdown context-menu"
      role="menu"
      aria-label={open.kind === "grid" ? "Glyph" : "Outline"}
      style={{ left: pos?.x ?? open.x, top: pos?.y ?? open.y, visibility: pos ? "visible" : "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {render(items, false)}
    </div>
  );
}
