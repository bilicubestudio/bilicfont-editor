import { useEffect, useState, type ReactNode } from "react";
import { renameFamily } from "../actions";
import { useApp, type OpenDoc } from "../store";

function Row({ k, v, className }: { k: string; v: ReactNode; className?: string }) {
  return (
    <div className={`row${className ? ` ${className}` : ""}`}>
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function hex(u: number) {
  return `U+${u.toString(16).toUpperCase().padStart(4, "0")}`;
}

export default function Inspector({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const s = doc.summary;
  const [family, setFamily] = useState(s.familyName);
  useEffect(() => setFamily(s.familyName), [s.familyName, s.id]);

  const glyph = selectedGlyph ? doc.grid?.glyphs.find((g) => g.name === selectedGlyph) : null;
  const openGlyph = useApp((st) => st.openGlyph);

  return (
    <aside className="inspector">
      <h2 className="panel-head">Font</h2>
      <div className="panel-body">
        <label className="field">
          <span>Family name</span>
          <input
            value={family}
            onChange={(e) => setFamily(e.target.value)}
            onBlur={() => family !== s.familyName && renameFamily(s.id, family)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <Row k="PostScript name" v={s.fontName} />
        <Row k="Weight" v={s.weight} />
        <Row k="Units per em" v={s.unitsPerEm} />
        <Row k="Ascender" v={s.ascent} />
        <Row k="Descender" v={-s.descent} />
        <Row k="Outlines" v={s.isQuadratic ? "TrueType (quadratic)" : "PostScript (cubic)"} />
        <Row k="Glyphs" v={s.glyphCount} />
        <Row k="File" className="file" v={s.savePath ?? s.sourcePath ?? "Not saved yet"} />
      </div>

      <h2 className="panel-head">Glyph</h2>
      <div className="panel-body">
        {glyph ? (
          <>
            <Row k="Name" v={glyph.name} />
            <Row k="Unicode" v={glyph.unicode == null ? "None" : hex(glyph.unicode)} />
            <Row k="Advance width" v={glyph.width} />
            <Row k="Components" v={glyph.hasComponents ? "Yes" : "No"} />
            {doc.editing ? null : (
              <button className="panel-action" onClick={() => openGlyph(glyph.name)} title="Open in the glyph editor (double-click or Enter in the grid)">
                Edit glyph
              </button>
            )}
          </>
        ) : (
          <p className="hint">Select a glyph to see its details. Double-click it to edit.</p>
        )}
      </div>
    </aside>
  );
}
