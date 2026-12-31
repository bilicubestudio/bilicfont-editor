import { useEffect, useRef, useState } from "react";
import { useDock } from "../dock/dockStore";
import { BUILTIN_WORKSPACES, PANEL_TITLES, type PanelId } from "../dock/layout";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { closeFont, exportFont, newFont, openFont, saveFont, saveFontAs, stepHistory } from "../actions";
import { useApp, type FontView } from "../store";
import { useUpdater } from "../updater";
import { label, type ActionId, type ToolId } from "../editor/keymap";
import { PATH_MENU_OPS, PATHFINDER_OPS, sendEditorCommand, useEditorBus } from "../editorBus";
import {
  copyGlyphsToClipboard, deleteGlyphs, duplicateGlyphs, openNewGlyph, openRenameGlyph, pasteClipboardIntoGlyphs, setMarkColor,
} from "../glyphOps";

type Item =
  | { label: string; shortcut?: string; run: () => unknown; disabled?: boolean; checked?: boolean }
  | "sep";
type Menu = { title: string; items: Item[] };

const TOOL_NAMES: [ToolId, string][] = [
  ["selection", "Selection"],
  ["direct", "Direct Selection"],
  ["pen", "Pen"],
  ["addAnchor", "Add Anchor Point"],
  ["deleteAnchor", "Delete Anchor Point"],
  ["anchorPoint", "Anchor Point"],
  ["pointReduce", "Point Reduce Brush"],
  ["pencil", "Pencil"],
  ["brush", "Brush"],
  ["shapeBuilder", "Shape Builder"],
  ["rectangle", "Rectangle"],
  ["ellipse", "Ellipse"],
  ["knife", "Knife"],
  ["eraser", "Eraser"],
  ["freeTransform", "Free Transform"],
  ["rotate", "Rotate"],
  ["reflect", "Reflect"],
  ["scale", "Scale"],
  ["measure", "Measure"],
  ["hand", "Hand"],
  ["zoom", "Zoom"],
];

const FONT_VIEWS: [FontView, string][] = [
  ["glyphs", "Glyphs"],
  ["metrics", "Metrics"],
  ["preview", "Preview"],
  ["features", "Features"],
  ["validation", "Validation"],
  ["design", "Design"],
];

function useMenus(): Menu[] {
  const ready = useApp((s) => s.engineStatus === "ready");
  const activeId = useApp((s) => s.activeId);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const aiPanel = useApp((s) => s.aiPanel);
  const editorOpen = useEditorBus((s) => s.handler !== null);
  const snap = useEditorBus((s) => s.snap);
  const dockHidden = useDock((s) => s.hidden);
  const dockIcons = useDock((s) => s.icons);
  const workspaces = useDock((s) => s.workspaces);
  const workspace = useDock((s) => s.workspace);
  const grid = useEditorBus((s) => s.grid);
  const toggleGrid = useEditorBus((s) => s.toggleGrid);
  const toggleSnap = useEditorBus((s) => s.toggleSnap);
  const tunni = useEditorBus((s) => s.tunni);
  const toggleTunni = useEditorBus((s) => s.toggleTunni);
  const comb = useEditorBus((s) => s.comb);
  const toggleComb = useEditorBus((s) => s.toggleComb);
  const glyphPreview = useEditorBus((s) => s.preview);
  const toggleGlyphPreview = useEditorBus((s) => s.togglePreview);
  const boundingBox = useEditorBus((s) => s.boundingBox);
  const toggleBoundingBox = useEditorBus((s) => s.toggleBoundingBox);
  const tool = useEditorBus((s) => s.tool);
  const canPathfind = useEditorBus((s) => s.canPathfind);
  const hasContours = useEditorBus((s) => s.hasContours);
  const appVersion = useUpdater((s) => s.appVersion);
  const selectedGlyph = useApp((s) => s.selectedGlyph);
  const selection = useApp((s) => s.selection);
  const glyphTarget = doc ? (doc.editing ?? selectedGlyph) : null;
  // In the grid the Glyph menu acts on every selected glyph; in the editor on the open one.
  const targets = doc?.editing ? [doc.editing] : selection.length ? selection : glyphTarget ? [glyphTarget] : [];
  const count = targets.length > 1 ? ` ${targets.length} glyphs` : "";
  const inGrid = !!doc && !doc.editing && doc.view === "glyphs";
  const marked = !!doc?.grid?.glyphs.some((g) => g.color && targets.includes(g.name));
  const history = doc?.history;
  const hasDoc = !!doc;
  const act = (id: ActionId) => () => sendEditorCommand({ kind: "action", id });

  return [
    {
      title: "File",
      items: [
        { label: "New font", shortcut: "Ctrl+N", run: newFont, disabled: !ready },
        { label: "Open…", shortcut: "Ctrl+O", run: openFont, disabled: !ready },
        "sep",
        { label: "Save", shortcut: "Ctrl+S", run: saveFont, disabled: !hasDoc },
        { label: "Save as…", shortcut: "Ctrl+Shift+S", run: saveFontAs, disabled: !hasDoc },
        { label: "Export…", shortcut: "Ctrl+E", run: exportFont, disabled: !hasDoc },
        "sep",
        ...(doc?.editing
          ? [{ label: `Close ${doc.editing}`, shortcut: "Ctrl+W", run: () => useApp.getState().closeGlyph() }]
          : []),
        { label: "Close font", shortcut: doc?.editing ? undefined : "Ctrl+W", run: () => activeId && closeFont(activeId), disabled: !hasDoc },
        "sep",
        { label: "Exit", run: () => getCurrentWindow().close() },
      ],
    },
    {
      title: "Edit",
      items: [
        {
          label: history?.undoLabel ? `Undo ${history.undoLabel}` : "Undo",
          shortcut: "Ctrl+Z",
          run: () => stepHistory(false),
          disabled: !history?.canUndo,
        },
        {
          label: history?.redoLabel ? `Redo ${history.redoLabel}` : "Redo",
          shortcut: "Ctrl+Shift+Z",
          run: () => stepHistory(true),
          disabled: !history?.canRedo,
        },
        "sep",
        { label: "Cut", shortcut: label("edit.cut"), run: act("edit.cut"), disabled: !editorOpen || !hasContours },
        { label: "Copy", shortcut: label("edit.copy"), run: act("edit.copy"), disabled: !editorOpen || !hasContours },
        { label: "Paste", shortcut: label("edit.paste"), run: act("edit.paste"), disabled: !editorOpen },
        { label: "Select all", shortcut: label("edit.selectAll"), run: act("edit.selectAll"), disabled: !editorOpen },
      ],
    },
    {
      title: "View",
      items: [
        { label: "Zoom in", shortcut: label("view.zoomIn"), run: act("view.zoomIn"), disabled: !editorOpen },
        { label: "Zoom out", shortcut: label("view.zoomOut"), run: act("view.zoomOut"), disabled: !editorOpen },
        { label: "Fit glyph", shortcut: label("view.fit"), run: act("view.fit"), disabled: !editorOpen },
        { label: "Actual size", shortcut: label("view.actualSize"), run: act("view.actualSize"), disabled: !editorOpen },
        { label: "Snapping", shortcut: label("view.snap"), run: toggleSnap, checked: snap },
        { label: "Snap to grid", shortcut: label("view.grid"), run: toggleGrid, checked: grid },
        { label: "Tunni lines", shortcut: label("view.tunni"), run: toggleTunni, checked: tunni },
        { label: "Curvature comb", shortcut: label("view.comb"), run: toggleComb, checked: comb },
        { label: "Glyph preview", shortcut: label("view.preview"), run: toggleGlyphPreview, checked: glyphPreview, disabled: !editorOpen },
        { label: "Bounding box", shortcut: label("view.boundingBox"), run: toggleBoundingBox, checked: boundingBox },
        "sep",
        ...FONT_VIEWS.map(([id, name]): Item => ({
          label: name,
          run: () => useApp.getState().setView(id),
          disabled: !hasDoc,
          checked: hasDoc && !doc.editing && doc.view === id,
        })),
      ],
    },
    {
      title: "Tools",
      items: TOOL_NAMES.map(([id, name]): Item => ({
        label: name,
        shortcut: label(`tool.${id}`),
        run: act(`tool.${id}`),
        disabled: !editorOpen,
        checked: editorOpen && tool === id,
      })),
    },
    {
      title: "Path",
      items: [
        ...PATHFINDER_OPS.map(({ op, name }): Item => ({
          label: name,
          run: () => sendEditorCommand({ kind: "pathOp", op }),
          disabled: !canPathfind,
        })),
        "sep",
        { label: "Join", shortcut: label("path.join"), run: act("path.join"), disabled: !hasContours },
        { label: "Balance handles", shortcut: label("path.balance"), run: act("path.balance"), disabled: !hasContours },
        { label: "Harmonize", shortcut: label("path.harmonize"), run: act("path.harmonize"), disabled: !hasContours },
        { label: "Convert to corner", shortcut: label("path.toCorner"), run: act("path.toCorner"), disabled: !hasContours },
        { label: "Convert to smooth", shortcut: label("path.toSmooth"), run: act("path.toSmooth"), disabled: !hasContours },
        { label: "Remove selected anchors", shortcut: label("path.removeAnchors"), run: act("path.removeAnchors"), disabled: !hasContours },
        { label: "Cut path at selected anchors", shortcut: label("path.cutAtAnchors"), run: act("path.cutAtAnchors"), disabled: !hasContours },
        { label: "Offset path", run: () => sendEditorCommand({ kind: "offset" }), disabled: !hasContours },
        { label: "Outline stroke", run: () => sendEditorCommand({ kind: "outlineStroke" }), disabled: !hasContours },
        "sep",
        ...PATH_MENU_OPS.map(({ op, name }): Item => ({
          label: name,
          run: () => sendEditorCommand({ kind: "pathOp", op }),
          disabled: !hasContours,
        })),
      ],
    },
    {
      title: "Glyph",
      items: [
        { label: "New glyph…", run: openNewGlyph, disabled: !hasDoc },
        { label: glyphTarget ? `Rename ${glyphTarget}…` : "Rename glyph…", shortcut: "F2", run: () => openRenameGlyph(), disabled: !glyphTarget },
        { label: `Duplicate${count}`, shortcut: doc?.editing ? undefined : "Ctrl+D", run: () => duplicateGlyphs(), disabled: !targets.length },
        { label: `Delete${count}`, shortcut: doc?.editing ? undefined : "Del", run: () => deleteGlyphs(), disabled: !targets.length },
        "sep",
        { label: "Copy outline", shortcut: inGrid ? "Ctrl+C" : undefined, run: () => copyGlyphsToClipboard(), disabled: !inGrid || !glyphTarget },
        { label: `Paste into${count || " glyph"}`, shortcut: inGrid ? "Ctrl+V" : undefined, run: () => pasteClipboardIntoGlyphs(), disabled: !inGrid || !targets.length },
        { label: "Clear mark color", run: () => setMarkColor(null), disabled: !marked },
      ],
    },
    {
      title: "Window",
      items: [
        { label: "AI designer", run: () => useApp.getState().setAiPanel(!aiPanel), disabled: !hasDoc, checked: aiPanel },
        { label: "AI apps (MCP)…", run: () => useApp.getState().setAiOpen(true), disabled: !ready },
        "sep",
        // Panels in alphabetical order, as in other design apps; a tick shows the panel is in the dock.
        ...(Object.keys(PANEL_TITLES) as PanelId[])
          .sort((a, b) => PANEL_TITLES[a].localeCompare(PANEL_TITLES[b]))
          .map((id): Item => ({
            label: PANEL_TITLES[id],
            run: () => (dockHidden.includes(id) ? useDock.getState().reveal(id, true) : useDock.getState().setHidden(id, true)),
            disabled: !hasDoc,
            checked: !dockHidden.includes(id),
          })),
        "sep",
        { label: "Panels as icons", run: () => useDock.getState().setIcons(!dockIcons), disabled: !hasDoc, checked: dockIcons },
        { label: "Reset panels", run: () => useDock.getState().reset(), disabled: !hasDoc },
        "sep",
        // Workspaces: saved arrangements of the panels; the tick marks the one last chosen.
        ...[...BUILTIN_WORKSPACES, ...workspaces].map((w): Item => ({
          label: `Workspace: ${w.name}`,
          run: () => useDock.getState().useWorkspace(w.name),
          disabled: !hasDoc,
          checked: workspace === w.name,
        })),
        { label: "Save workspace…", run: () => useDock.getState().setSavingWorkspace(true), disabled: !hasDoc },
        ...(workspaces.some((w) => w.name === workspace)
          ? [{ label: `Delete workspace ${workspace}`, run: () => useDock.getState().deleteWorkspace(workspace) } as Item]
          : []),
      ],
    },
    {
      title: "Help",
      items: [
        { label: "Check for updates…", run: () => useUpdater.getState().checkNow(true) },
        "sep",
        { label: appVersion ? `BilicFont Editor ${appVersion}` : "BilicFont Editor", run: () => {}, disabled: true },
      ],
    },
  ];
}

export default function MenuBar() {
  const menus = useMenus();
  const [open, setOpen] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // What had focus before the menu took it (the canvas, a field): it gets focus back after a command, so shortcuts
  // like Ctrl+Z keep working without another click.
  const returnFocus = useRef<HTMLElement | null>(null);
  const rememberFocus = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && !barRef.current?.contains(el)) returnFocus.current = el;
  };
  const giveFocusBack = () =>
    requestAnimationFrame(() => {
      const el = returnFocus.current;
      const now = document.activeElement;
      // Leave focus alone if the command moved it somewhere on purpose (a dialog, a field).
      const stray = !now || now === document.body || barRef.current?.contains(now);
      if (el?.isConnected && stray) el.focus();
    });

  // Close on a click elsewhere or when the window loses focus.
  useEffect(() => {
    if (open === null) return;
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    const onBlur = () => setOpen(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  const items = (i: number) => [...(barRef.current?.querySelectorAll<HTMLButtonElement>(`[data-menu="${i}"] [role^="menuitem"]:not(:disabled)`) ?? [])];
  const focusItem = (i: number, which: "first" | "last") =>
    requestAnimationFrame(() => {
      const list = items(i);
      (which === "first" ? list[0] : list[list.length - 1])?.focus();
    });
  const openMenu = (i: number, focus?: "first" | "last") => {
    rememberFocus();
    setOpen(i);
    if (focus) focusItem(i, focus);
  };
  const close = (refocus: boolean) => {
    const was = open;
    setOpen(null);
    if (refocus && was !== null) barRef.current?.querySelectorAll<HTMLButtonElement>(".menubar-title")[was]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const n = menus.length;
    if (e.key === "Escape" && open !== null) {
      e.preventDefault();
      close(true);
    } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && open !== null) {
      e.preventDefault();
      openMenu((open + (e.key === "ArrowRight" ? 1 : n - 1)) % n, "first");
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && open !== null) {
      e.preventDefault();
      const list = items(open);
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? (e.key === "ArrowDown" ? 0 : list.length - 1) : (at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length;
      list[next]?.focus();
    }
  };

  return (
    <div className="menubar" role="menubar" aria-label="Main menu" ref={barRef} onKeyDown={onKeyDown} onMouseDownCapture={rememberFocus}>
      {menus.map((m, i) => (
        <div key={m.title} className="menubar-menu" data-menu={i}>
          <button
            className={`menubar-title${open === i ? " open" : ""}`}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            onMouseDown={(e) => {
              e.preventDefault();
              setOpen(open === i ? null : i);
            }}
            onMouseEnter={() => open !== null && open !== i && setOpen(i)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                openMenu(i, "first");
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                openMenu(i, "last");
              }
            }}
          >
            {m.title}
          </button>
          {open === i ? (
            <div className="menubar-dropdown" role="menu" aria-label={m.title}>
              {m.items.map((it, j) =>
                it === "sep" ? (
                  <div key={`sep${j}`} className="menubar-sep" role="separator" />
                ) : (
                  <button
                    key={it.label}
                    role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                    aria-checked={it.checked === undefined ? undefined : it.checked}
                    disabled={it.disabled}
                    onClick={() => {
                      close(false);
                      it.run();
                      giveFocusBack();
                    }}
                  >
                    <span className="menubar-check" aria-hidden="true">{it.checked ? "✓" : ""}</span>
                    <span className="menubar-label">{it.label}</span>
                    <span className="menubar-shortcut">{it.shortcut ?? ""}</span>
                  </button>
                ),
              )}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
