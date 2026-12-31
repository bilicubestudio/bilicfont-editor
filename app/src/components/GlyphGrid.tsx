import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { GlyphCell, GlyphGrid as Grid } from "../engine";
import { addBasicLatin } from "../actions";
import { clickSelect, dragSelect, NO_SELECTION, type GridSelection } from "../gridSelection";
import { useContextMenu } from "../contextMenu";
import { useApp } from "../store";
import { useIncompatible } from "../family";
import { copyGlyphsToClipboard, pasteIntoGlyphs } from "../glyphOps";

function printable(cell: GlyphCell) {
  if (cell.unicode == null) return null;
  const ch = String.fromCodePoint(cell.unicode);
  // A combining mark is shown on a dotted circle, the way Unicode charts show it.
  if (/\p{M}/u.test(ch)) return `\u25CC${ch}`;
  return /\p{L}|\p{N}|\p{P}|\p{S}/u.test(ch) ? ch : null;
}

function codepoint(u: number | null) {
  return u == null ? "" : "U+" + u.toString(16).toUpperCase().padStart(4, "0");
}

interface CellProps {
  cell: GlyphCell;
  grid: Grid;
  selected: boolean;
  primary: boolean;
  incompatible: boolean;
  onPress: (name: string, e: React.PointerEvent) => void;
  onEnter: (name: string) => void;
  onOpen: (name: string) => void;
  onMenu: (name: string, e: React.MouseEvent) => void;
}

const Cell = memo(function Cell({ cell, grid, selected, primary, incompatible, onPress, onEnter, onOpen, onMenu }: CellProps) {
  // Square viewBox one em tall, centred on the advance width, y flipped (font units are y-up).
  const em = grid.ascent + grid.descent;
  const x0 = cell.width / 2 - em / 2;
  return (
    <button
      className={`glyph-cell${selected ? " selected" : ""}${primary ? " primary" : ""}${cell.color ? " marked" : ""}${incompatible ? " incompatible" : ""}`}
      style={cell.color ? { ["--mark" as string]: cell.color } : undefined}
      data-glyph={cell.name}
      onPointerDown={(e) => e.button === 0 && onPress(cell.name, e)}
      onPointerEnter={() => onEnter(cell.name)}
      onDoubleClick={() => onOpen(cell.name)}
      onContextMenu={(e) => onMenu(cell.name, e)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(cell.name)}
      aria-pressed={selected}
      title={`${cell.name} ${codepoint(cell.unicode)}, width ${cell.width}${incompatible ? "\nDoes not match every master (see Masters)" : ""}`}
    >
      <span className="glyph-caption">
        <span className="char">{printable(cell) ?? ""}</span>
        {printable(cell) === cell.name ? null : <span className="name">{cell.name}</span>}
      </span>
      <svg viewBox={`${x0} ${-grid.ascent} ${em} ${em}`} aria-hidden="true">
        <line className="baseline" x1={x0} x2={x0 + em} y1={0} y2={0} />
        <line className="advance" x1={0} x2={0} y1={-grid.ascent} y2={grid.descent} />
        <line className="advance" x1={cell.width} x2={cell.width} y1={-grid.ascent} y2={grid.descent} />
        {cell.svgPath ? (
          <path d={cell.svgPath} transform="scale(1,-1)" />
        ) : printable(cell) ? (
          // An empty glyph shows its character faintly, standing on the baseline, so the set reads at a glance.
          <text className="placeholder" x={cell.width / 2} y={0} fontSize={em * 0.7} textAnchor="middle">{printable(cell)}</text>
        ) : null}
      </svg>
    </button>
  );
});

interface Props {
  grid: Grid | null;
  onOpen: (name: string) => void;
}

export default function GlyphGrid({ grid, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [size, setSize] = useState(88);
  const selection = useApp((s) => s.selection);
  const primary = useApp((s) => s.selectedGlyph);
  const incompatible = useIncompatible(grid?.fontId);
  const setGridSelection = useApp((s) => s.setGridSelection);
  const selected = useMemo(() => new Set(selection), [selection]);
  // A drag across cells: where it started, the selection before it, and whether Ctrl adds to that.
  const drag = useRef<{ start: string; before: GridSelection; ctrl: boolean } | null>(null);

  const cells = useMemo(() => {
    if (!grid) return [];
    const q = query.trim().toLowerCase();
    if (!q) return grid.glyphs;
    const asHex = q.replace(/^u\+/, "");
    return grid.glyphs.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.unicode != null && (String.fromCodePoint(g.unicode) === query.trim() || g.unicode.toString(16) === asHex)),
    );
  }, [grid, query]);

  const order = useMemo(() => cells.map((c) => c.name), [cells]);
  const current = (): GridSelection => {
    const s = useApp.getState();
    return { selection: s.selection, primary: s.selectedGlyph, anchor: s.selectionAnchor };
  };
  const live = useRef({ order, setGridSelection });
  live.current = { order, setGridSelection };

  const onPress = useMemo(
    () => (name: string, e: React.PointerEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const before = current();
      live.current.setGridSelection(clickSelect(live.current.order, before, name, { shift: e.shiftKey, ctrl }));
      drag.current = e.shiftKey ? null : { start: name, before, ctrl };
    },
    [],
  );
  const onEnter = useMemo(
    () => (name: string) => {
      const d = drag.current;
      if (!d) return;
      live.current.setGridSelection(dragSelect(live.current.order, d.before, d.start, name, d.ctrl));
    },
    [],
  );
  // Right-click: a glyph outside the selection becomes the selection, as in a file manager; then the glyph menu opens.
  const onMenu = useMemo(
    () => (name: string, e: React.MouseEvent) => {
      e.preventDefault();
      const before = current();
      if (!before.selection.includes(name)) live.current.setGridSelection(clickSelect(live.current.order, before, name, { shift: false, ctrl: false }));
      useContextMenu.getState().show(e.clientX, e.clientY, "grid");
    },
    [],
  );
  // Copy and paste in the grid: the selected glyph's outline as SVG, pasted into every selected glyph.
  useEffect(() => {
    const skip = (e: Event) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable || !!el.closest("dialog"));
    };
    const copy = (e: ClipboardEvent) => {
      if (skip(e) || !useApp.getState().selectedGlyph) return;
      e.preventDefault();
      void copyGlyphsToClipboard();
    };
    const paste = (e: ClipboardEvent) => {
      if (skip(e) || !e.clipboardData || !useApp.getState().selection.length) return;
      const text = e.clipboardData.getData("image/svg+xml") || e.clipboardData.getData("text/plain");
      e.preventDefault();
      void pasteIntoGlyphs(text);
    };
    document.addEventListener("copy", copy);
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("paste", paste);
    };
  }, []);
  useEffect(() => {
    const end = () => (drag.current = null);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  if (!grid) return <div className="grid-empty">Loading glyphs…</div>;

  const onGridKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setGridSelection({ selection: order, primary: primary && order.includes(primary) ? primary : (order[0] ?? null), anchor: order[0] ?? null });
    } else if (e.key === "Escape" && selection.length) {
      e.preventDefault();
      setGridSelection(NO_SELECTION);
    }
  };
  const shown = cells.length === grid.glyphs.length ? `${grid.glyphs.length} glyphs` : `${cells.length} of ${grid.glyphs.length}`;

  return (
    <section className="overview" style={{ ["--cell" as string]: `${size}px` }}>
      <div className="overview-bar">
        <input
          className="search"
          placeholder="Find glyph: name, character or U+0041"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="count">{selection.length > 1 ? `${shown}, ${selection.length} selected` : shown}</span>
        <label className="size-control" title="Cell size">
          <span aria-hidden="true">A</span>
          <input type="range" min={56} max={180} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          <span aria-hidden="true" className="big">A</span>
        </label>
      </div>
      {grid.glyphs.length === 0 ? (
        <div className="grid-empty">
          <p>This font has no glyphs yet.</p>
          <button className="default" onClick={addBasicLatin}>Add Basic Latin glyphs</button>
          <p className="formats">Adds the 95 printable ASCII characters, from space to tilde, ready to draw.</p>
        </div>
      ) : (
        <div className="glyph-grid" onKeyDown={onGridKey} aria-multiselectable="true">
          {cells.map((cell) => (
            <Cell
              key={cell.name}
              cell={cell}
              grid={grid}
              selected={selected.has(cell.name)}
              primary={cell.name === primary && selection.length > 1}
              incompatible={incompatible.has(cell.name)}
              onPress={onPress}
              onEnter={onEnter}
              onOpen={onOpen}
              onMenu={onMenu}
            />
          ))}
        </div>
      )}
    </section>
  );
}
