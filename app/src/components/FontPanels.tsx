// The font-level panels of the dock: the font, its metrics, and the selected glyph.
import { useEffect, useState, type ReactNode } from "react";
import { renameFamily } from "../actions";
import { engine, type MetricsChange } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";

function MetricRow({ k, value, onCommit, title }: { k: string; value: number | null; onCommit: (v: number) => void; title?: string }) {
  return (
    <div className="row edit">
      <span className="k">{k}</span>
      <NumberField value={value} onCommit={onCommit} title={title ?? k} />
    </div>
  );
}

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

function useMetricSetter(doc: OpenDoc) {
  const run = useApp((st) => st.run);
  const setHistory = useApp((st) => st.setHistory);
  const id = doc.summary.id;
  return (change: MetricsChange) =>
    run("Changing metrics", () => engine.setMetrics(id, change)).then(() => engine.history(id).then((h) => setHistory(id, h)));
}

/** Font panel: names and where the font lives. */
export function FontPanel({ doc }: { doc: OpenDoc }) {
  const s = doc.summary;
  const [family, setFamily] = useState(s.familyName);
  useEffect(() => setFamily(s.familyName), [s.familyName, s.id]);
  return (
    <div className="dock-rows">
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
      <Row k="Outlines" v={s.isQuadratic ? "TrueType (quadratic)" : "PostScript (cubic)"} />
      <Row k="Glyphs" v={s.glyphCount} />
      <Row k="File" className="file" v={s.savePath ?? s.sourcePath ?? "Not saved yet"} />
    </div>
  );
}

/** Metrics panel: the font's vertical metrics. */
export function MetricsPanel({ doc }: { doc: OpenDoc }) {
  const s = doc.summary;
  const setMetric = useMetricSetter(doc);
  return (
    <div className="dock-rows">
      <MetricRow k="Units per em" value={s.unitsPerEm} onCommit={(v) => setMetric({ unitsPerEm: Math.round(v) })} title="Units per em (scales every glyph)" />
      <MetricRow k="Ascender" value={s.ascent} onCommit={(v) => setMetric({ ascent: Math.round(v) })} />
      <MetricRow k="Descender" value={-s.descent} onCommit={(v) => setMetric({ descent: Math.abs(Math.round(v)) })} />
      <MetricRow k="Cap height" value={s.capHeight} onCommit={(v) => setMetric({ capHeight: Math.round(v) })} />
      <MetricRow k="x-height" value={s.xHeight} onCommit={(v) => setMetric({ xHeight: Math.round(v) })} />
      <MetricRow k="Line gap" value={s.lineGap} onCommit={(v) => setMetric({ lineGap: Math.max(0, Math.round(v)) })} />
      <MetricRow k="Italic angle" value={s.italicAngle} onCommit={(v) => setMetric({ italicAngle: v })} />
    </div>
  );
}

/** Glyph panel: the selected or open glyph. */
export function GlyphInfoPanel({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const glyph = selectedGlyph ? doc.grid?.glyphs.find((g) => g.name === selectedGlyph) : null;
  const openGlyph = useApp((st) => st.openGlyph);
  if (!glyph) return <p className="dock-hint">Select a glyph to see its details. Double-click it to edit.</p>;
  return (
    <div className="dock-rows">
      <Row k="Name" v={glyph.name} />
      <Row k="Unicode" v={glyph.unicode == null ? "None" : hex(glyph.unicode)} />
      <Row k="Advance width" v={glyph.width} />
      <Row k="Components" v={glyph.hasComponents ? "Yes" : "No"} />
      {doc.editing ? null : (
        <button className="panel-action" onClick={() => openGlyph(glyph.name)} title="Open in the glyph editor (double-click or Enter in the grid)">
          Edit glyph
        </button>
      )}
    </div>
  );
}
