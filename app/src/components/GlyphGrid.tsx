import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { GlyphCell, GlyphGrid as Grid } from "../engine";
import { addGlyphs } from "../actions";
import { STARTER_SETS } from "../glyphSets";
import { clickSelect, dragSelect, NO_SELECTION, type GridSelection } from "../gridSelection";
import { useContextMenu } from "../contextMenu";
import { useApp } from "../store";
import { useIncompatible } from "../family";
import { copyGlyphsToClipboard, openAddGlyphs, pasteIntoGlyphs } from "../glyphOps";
import { sampleText } from "../glyphNames";
import { colorParts, layerOwner, type ColorPart } from "../colorLayers";
import { useColorInfo, useColorView } from "../colorView";
import ColorGlyph from "./ColorGlyph";
import { useGridReveal } from "../gridReveal";
import { codepoint, gridCaption, useGridView } from "../gridView";

function printable(cell: GlyphCell) {
  return sampleText(cell.unicode);
}


interface CellProps {
  cell: GlyphCell;
  /** The font's ascent and descent: numbers, not the grid, so a cell draws again only when it changes. */
  ascent: number;
  descent: number;
  /** Caption text, left and right (see gridView). */
  left: string;
  right: string;
  /** The left caption is the character itself, drawn in ink. */
  charLabel: boolean;
  baseline: boolean;
  advance: boolean;
  /** Heights of the x-height and cap-height lines to draw, or null. */
  xLine: number | null;
  capLine: number | null;
  selected: boolean;
  primary: boolean;
  incompatible: boolean;
  /** The shapes that draw a colour glyph in its palette colours, or null to draw its outline. */
  parts: ColorPart[] | null;
  /** The colour glyph a layer glyph belongs to. */
  layerOf: string | null;
  onPress: (name: string, e: React.PointerEvent) => void;
  onEnter: (name: string) => void;
  onOpen: (name: string) => void;
  onMenu: (name: string, e: React.MouseEvent) => void;
}

const Cell = memo(function Cell({ cell, ascent, descent, left, right, charLabel, baseline, advance, xLine, capLine, selected, primary, incompatible, parts, layerOf, onPress, onEnter, onOpen, onMenu }: CellProps) {
  // Square viewBox one em tall, centred on the advance width, y flipped (font units are y-up).
  const em = ascent + descent;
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
      title={`${cell.name} ${codepoint(cell.unicode)}, width ${cell.width}${layerOf ? `\nA colour layer of ${layerOf}` : ""}${incompatible ? "\nDoes not match every master (see Masters)" : ""}`}
    >
      <span className="glyph-caption">
        <span className={charLabel ? "char" : "name"}>{left}</span>
        {right ? <span className="name">{right}</span> : null}
      </span>
      <svg viewBox={`${x0} ${-ascent} ${em} ${em}`} aria-hidden="true">
        {baseline ? <line className="baseline" x1={x0} x2={x0 + em} y1={0} y2={0} /> : null}
        {xLine != null ? <line className="height" x1={x0} x2={x0 + em} y1={-xLine} y2={-xLine} /> : null}
        {capLine != null ? <line className="height" x1={x0} x2={x0 + em} y1={-capLine} y2={-capLine} /> : null}
        {advance ? (
          <>
            <line className="advance" x1={0} x2={0} y1={-ascent} y2={descent} />
            <line className="advance" x1={cell.width} x2={cell.width} y1={-ascent} y2={descent} />
          </>
        ) : null}
        {parts?.length ? (
          <ColorGlyph parts={parts} />
        ) : cell.svgPath ? (
          <path d={cell.svgPath} transform="scale(1,-1)" />
        ) : printable(cell) ? (
          // An empty glyph shows its character faintly, standing on the baseline, so the set reads at a glance.
          <text className="placeholder" x={cell.width / 2} y={0} fontSize={em * 0.7} textAnchor="middle">{printable(cell)}</text>
        ) : null}
      </svg>
    </button>
  );
});

/** An empty font: pick the character set to start from. Each set adds empty glyphs, named and ready to draw. */
function StarterSets() {
  const [pick, setPick] = useState(STARTER_SETS[1].id);
  const set = STARTER_SETS.find((s) => s.id === pick)!;
  return (
    <div className="grid-empty starter">
      <h2>Start with a character set</h2>
      <p>This font has no glyphs yet. Pick the languages it should cover; you can add more any time from Glyph › Add glyphs.</p>
      <div className="starter-sets" role="radiogroup" aria-label="Character set">
        {STARTER_SETS.map((s) => (
          <label key={s.id} className={`starter-set${s.id === pick ? " on" : ""}`}>
            <input type="radio" name="starter" checked={s.id === pick} onChange={() => setPick(s.id)} />
            <span className="starter-name">{s.label}</span>
            <span className="starter-count">{s.unicodes.length} glyphs</span>
            <span className="starter-covers">{s.covers}</span>
            <span className="starter-sample" aria-hidden="true">{s.sample}</span>
          </label>
        ))}
      </div>
      <div className="starter-actions">
        <button className="default" onClick={() => addGlyphs(set.unicodes)}>
          Add {set.unicodes.length} glyphs
        </button>
        <button className="link" onClick={openAddGlyphs}>Choose characters yourself…</button>
      </div>
    </div>
  );
}

interface Props {
  grid: Grid | null;
  onOpen: (name: string) => void;
}

/** What a click may land on without dropping the grid selection: the cells and anything that can be used. */
const KEEPS_SELECTION = [
  ".glyph-cell", "button", "input", "select", "textarea", "label", "a", "summary", "option",
  "[role=tab]", "[role=menu]", "[role=menuitem]", "[role=menubar]", "[role=radio]", "[role=checkbox]", "[role=option]", "[role=slider]", "[role=button]", "[role=dialog]", "[role=alertdialog]", "[role=listbox]", "[role=combobox]", "[role=textbox]", "[role=switch]", "[role=spinbutton]", "[role=separator]",
  "[contenteditable]", "dialog", ".starter-sets",
].join(", ");

export default function GlyphGrid({ grid, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [size, setSize] = useState(88);
  const selection = useApp((s) => s.selection);
  const primary = useApp((s) => s.selectedGlyph);
  const incompatible = useIncompatible(grid?.fontId);
  const colorOn = useColorView((s) => s.on);
  const palette = useColorView((s) => s.palette);
  const info = useColorInfo((s) => (grid ? s.byFont[grid.fontId] : undefined));
  const changes = useApp((s) => (grid ? s.docs[grid.fontId]?.changes ?? 0 : 0));
  const xHeight = useApp((s) => (grid ? s.docs[grid.fontId]?.summary.xHeight ?? null : null));
  const capHeight = useApp((s) => (grid ? s.docs[grid.fontId]?.summary.capHeight ?? null : null));
  const label = useGridView((s) => s.label);
  const lines = useGridView((s) => s.lines);
  // The glyph index is the glyph's place in the font, whatever the search shows.
  const indexOf = useMemo(() => new Map((grid?.glyphs ?? []).map((g, i) => [g.name, i])), [grid]);
  useEffect(() => {
    if (grid) useColorInfo.getState().load(grid.fontId);
  }, [grid?.fontId, changes]);
  // Each colour glyph's shapes, from the layer glyphs' outlines in the grid, and each layer glyph's colour glyph.
  const colored = useMemo(() => {
    const parts = new Map<string, ColorPart[] | null>();
    if (!grid || !info || !colorOn) return parts;
    const pathOf = new Map(grid.glyphs.map((g) => [g.name, g.svgPath]));
    for (const base of Object.keys(info.layers)) parts.set(base, colorParts(info.layers, info.palettes, palette, base, (n) => pathOf.get(n)));
    return parts;
  }, [grid, info, colorOn, palette]);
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

  // A plain click on any empty spot of the window, not only around the cells, drops the selection, as in a file
  // manager. Controls keep it, since many act on the selected glyphs (panels, menus, dialogs, the search field).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (!(t instanceof Element) || t.closest(KEEPS_SELECTION)) return;
      if (useApp.getState().selection.length) useApp.getState().setGridSelection(NO_SELECTION);
    };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  }, []);

  // Escape drops the selection wherever focus is (a click on a cell can leave it on the window or a panel), unless
  // something else took the key first: an open menu, a dialog, a field being typed in.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (el?.closest("dialog, [role=menu], .context-menu") || document.querySelector("dialog[open]")) return;
      const s = useApp.getState();
      if (!s.selection.length) return;
      e.preventDefault();
      s.setGridSelection(NO_SELECTION);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  // Go to glyph, Next glyph and Edit → Select by … scroll their glyph into view.
  const reveal = useGridReveal((s) => s.n);
  useEffect(() => {
    const name = useGridReveal.getState().name;
    if (!reveal || !name) return;
    document.querySelector(`.glyph-cell[data-glyph="${CSS.escape(name)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [reveal]);

  if (!grid) return <div className="grid-empty">Loading glyphs…</div>;

  const onGridKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setGridSelection({ selection: order, primary: primary && order.includes(primary) ? primary : (order[0] ?? null), anchor: order[0] ?? null });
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
        <StarterSets />
      ) : (
        <div className="glyph-grid" onKeyDown={onGridKey} aria-multiselectable="true">
          {cells.map((cell) => {
            const [left, right] = gridCaption(label, cell, printable(cell), indexOf.get(cell.name) ?? 0);
            return (
            <Cell
              key={cell.name}
              cell={cell}
              ascent={grid.ascent}
              descent={grid.descent}
              left={left}
              right={lines.width ? String(cell.width) : right}
              charLabel={label === "character" && left !== "" && left !== cell.name}
              baseline={lines.baseline}
              advance={lines.advance}
              xLine={lines.xHeight && xHeight ? xHeight : null}
              capLine={lines.capHeight && capHeight ? capHeight : null}
              selected={selected.has(cell.name)}
              primary={cell.name === primary && selection.length > 1}
              incompatible={incompatible.has(cell.name)}
              parts={colored.get(cell.name) ?? null}
              layerOf={info ? (layerOwner(info, cell.name)?.base ?? null) : null}
              onPress={onPress}
              onEnter={onEnter}
              onOpen={onOpen}
              onMenu={onMenu}
            />
            );
          })}
        </div>
      )}
    </section>
  );
}
