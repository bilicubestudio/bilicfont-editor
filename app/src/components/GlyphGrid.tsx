import { memo, useMemo, useState } from "react";
import type { GlyphCell, GlyphGrid as Grid } from "../engine";
import { addBasicLatin } from "../actions";

function printable(cell: GlyphCell) {
  if (cell.unicode == null) return null;
  const ch = String.fromCodePoint(cell.unicode);
  return /\p{L}|\p{N}|\p{P}|\p{S}/u.test(ch) ? ch : null;
}

function codepoint(u: number | null) {
  return u == null ? "" : "U+" + u.toString(16).toUpperCase().padStart(4, "0");
}

interface CellProps {
  cell: GlyphCell;
  grid: Grid;
  selected: boolean;
  onSelect: (name: string) => void;
  onOpen: (name: string) => void;
}

const Cell = memo(function Cell({ cell, grid, selected, onSelect, onOpen }: CellProps) {
  // Square viewBox one em tall, centred on the advance width, y flipped (font units are y-up).
  const em = grid.ascent + grid.descent;
  const x0 = cell.width / 2 - em / 2;
  return (
    <button
      className={`glyph-cell${selected ? " selected" : ""}`}
      onClick={() => onSelect(cell.name)}
      onDoubleClick={() => onOpen(cell.name)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(cell.name)}
      title={`${cell.name} ${codepoint(cell.unicode)}, width ${cell.width}`}
    >
      <span className="glyph-caption">
        <span className="char">{printable(cell) ?? ""}</span>
        {printable(cell) === cell.name ? null : <span className="name">{cell.name}</span>}
      </span>
      <svg viewBox={`${x0} ${-grid.ascent} ${em} ${em}`} aria-hidden="true">
        <line className="baseline" x1={x0} x2={x0 + em} y1={0} y2={0} />
        <line className="advance" x1={0} x2={0} y1={-grid.ascent} y2={grid.descent} />
        <line className="advance" x1={cell.width} x2={cell.width} y1={-grid.ascent} y2={grid.descent} />
        {cell.svgPath ? <path d={cell.svgPath} transform="scale(1,-1)" /> : null}
      </svg>
    </button>
  );
});

interface Props {
  grid: Grid | null;
  selected: string | null;
  onSelect: (name: string) => void;
  onOpen: (name: string) => void;
}

export default function GlyphGrid({ grid, selected, onSelect, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [size, setSize] = useState(88);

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

  if (!grid) return <div className="grid-empty">Loading glyphs…</div>;

  return (
    <section className="overview" style={{ ["--cell" as string]: `${size}px` }}>
      <div className="overview-bar">
        <input
          className="search"
          placeholder="Find glyph: name, character or U+0041"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="count">
          {cells.length === grid.glyphs.length ? `${grid.glyphs.length} glyphs` : `${cells.length} of ${grid.glyphs.length}`}
        </span>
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
        <div className="glyph-grid">
          {cells.map((cell) => (
            <Cell key={cell.name} cell={cell} grid={grid} selected={cell.name === selected} onSelect={onSelect} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  );
}
