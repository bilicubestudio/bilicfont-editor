import { useEffect, useState, type ReactNode } from "react";
import { renameFamily } from "../actions";
import type { OpenDoc } from "../store";

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export default function Inspector({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const s = doc.summary;
  const [family, setFamily] = useState(s.familyName);
  useEffect(() => setFamily(s.familyName), [s.familyName, s.id]);

  const glyph = selectedGlyph ? doc.grid?.glyphs.find((g) => g.name === selectedGlyph) : null;

  return (
    <aside className="inspector">
      <h2>Font</h2>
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
      <Row k="Ascent / descent" v={`${s.ascent} / ${s.descent}`} />
      <Row k="Outlines" v={s.isQuadratic ? "Quadratic (TrueType)" : "Cubic (PostScript)"} />
      <Row k="Glyphs" v={s.glyphCount} />
      <Row k="File" v={<span className="path">{s.savePath ?? s.sourcePath ?? "Not saved yet"}</span>} />

      <h2>Glyph</h2>
      {glyph ? (
        <>
          <Row k="Name" v={glyph.name} />
          <Row k="Unicode" v={glyph.unicode == null ? "—" : `U+${glyph.unicode.toString(16).toUpperCase().padStart(4, "0")}`} />
          <Row k="Advance width" v={glyph.width} />
          <Row k="Built from components" v={glyph.hasComponents ? "Yes" : "No"} />
          <p className="hint">Editing glyph outlines arrives in the next milestone.</p>
        </>
      ) : (
        <p className="hint">Select a glyph in the grid to see its details.</p>
      )}
    </aside>
  );
}
