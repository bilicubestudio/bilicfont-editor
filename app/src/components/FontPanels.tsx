// The font-level panels of the dock: the font, its metrics, and the selected glyph.
import { useEffect, useState, type ReactNode } from "react";
import { renameFamily } from "../actions";
import { formatUnicode, MARK_COLORS, nameProblem, parseUnicode, renameGlyph, setGlyphUnicode, setMarkColor } from "../glyphOps";
import { engine, type MetricsChange } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import { useCidDialog, useCidInfo } from "../cid";
import { useHintsDialog } from "../hints";
import { useFontInfoDialog } from "./FontInfoDialog";
import { useGlyphInfoDialog } from "./GlyphInfoDialog";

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
  const cid = useCidInfo((st) => st.byFont[s.id]);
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
      {cid?.isCid ? (
        <Row
          k="CID"
          v={
            <button className="link" onClick={() => useCidDialog.getState().show("info")} title="CID font info: the character collection this font follows">
              {`${cid.registry}-${cid.ordering}-${cid.supplement}`}
              {cid.subfonts.length > 1 ? `, ${cid.subfonts.length} subfonts` : ""}
            </button>
          }
        />
      ) : null}
      <Row k="Glyphs" v={s.glyphCount} />
      <Row k="File" className="file" v={s.savePath ?? s.sourcePath ?? "Not saved yet"} />
      <button className="panel-action" onClick={() => useFontInfoDialog.getState().show(true)} title="Names, metrics, OS/2 values, name table and notes">
        Font info…
      </button>
      <button className="panel-action" onClick={() => useHintsDialog.getState().show(true)} title="Blue zones and stem widths for AutoHint and PostScript rasterizers">
        Hinting values…
      </button>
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
  const run = useApp((st) => st.run);
  const [name, setName] = useState(glyph?.name ?? "");
  const [code, setCode] = useState(formatUnicode(glyph?.unicode));
  useEffect(() => setName(glyph?.name ?? ""), [glyph?.name]);
  useEffect(() => setCode(formatUnicode(glyph?.unicode)), [glyph?.name, glyph?.unicode]);
  const selection = useApp((st) => st.selection);
  const several = !doc.editing && selection.length > 1;
  if (several) {
    const colors = new Set(doc.grid?.glyphs.filter((g) => selection.includes(g.name)).map((g) => g.color));
    return (
      <div className="dock-rows">
        <p className="dock-hint">{selection.length} glyphs selected. Delete, Duplicate, Paste and mark colors act on all of them.</p>
        <MarkColors names={selection} current={colors.size === 1 ? [...colors][0] ?? null : undefined} />
      </div>
    );
  }
  if (!glyph) return <p className="dock-hint">Select a glyph to see its details. Double-click it to edit.</p>;
  const taken = (n: string) => n !== glyph.name && !!doc.grid?.glyphs.some((g) => g.name === n);
  const nameIssue = name.trim() === glyph.name ? null : nameProblem(name.trim(), taken);
  const unicode = parseUnicode(code);
  const commitName = () => {
    const n = name.trim();
    if (n === glyph.name) return;
    if (nameIssue) {
      setName(glyph.name);
      useApp.setState({ error: nameIssue });
      return;
    }
    run("Renaming", () => renameGlyph(glyph.name, n));
  };
  const commitCode = () => {
    if (unicode === undefined) {
      setCode(formatUnicode(glyph.unicode));
      useApp.setState({ error: "Unicode: type a hex value such as 00E9, or the character itself." });
      return;
    }
    if (unicode === glyph.unicode) return setCode(formatUnicode(glyph.unicode));
    run("Setting Unicode", () => setGlyphUnicode(glyph.name, unicode)).then((ok) => !ok && setCode(formatUnicode(glyph.unicode)));
  };
  const enterBlurs = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    if (e.key === "Escape") {
      setName(glyph.name);
      setCode(formatUnicode(glyph.unicode));
      (e.target as HTMLInputElement).blur();
    }
  };
  return (
    <div className="dock-rows">
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enterBlurs} spellCheck={false}
          aria-invalid={!!nameIssue} title={nameIssue ?? "Glyph name; components, kerning and features follow a rename"} />
      </label>
      <label className="field">
        <span>Unicode{unicode != null ? ` ${String.fromCodePoint(unicode)}` : ""}</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} onBlur={commitCode} onKeyDown={enterBlurs} spellCheck={false}
          placeholder="None" aria-invalid={unicode === undefined} title="Hex such as 00E9, or the character itself; empty for none" />
      </label>
      <Row k="Advance width" v={glyph.width} />
      <Row k="Components" v={glyph.hasComponents ? "Yes" : "No"} />
      <MarkColors names={[glyph.name]} current={glyph.color ?? null} />
      <button className="panel-action" onClick={() => useGlyphInfoDialog.getState().show(true, glyph.name)} title="Extra Unicode values, glyph class, comment, substitutions, ligature carets (Ctrl+I)">
        More glyph info
      </button>
      {doc.editing ? null : (
        <button className="panel-action" onClick={() => openGlyph(glyph.name)} title="Open in the glyph editor (double-click or Enter in the grid)">
          Edit glyph
        </button>
      )}
    </div>
  );
}

/** Mark color swatches. current is the shared color (null for none), or undefined when the glyphs differ. */
function MarkColors({ names, current }: { names: string[]; current: string | null | undefined }) {
  return (
    <div className="mark-colors" role="group" aria-label="Mark color">
      <span>Mark</span>
      {MARK_COLORS.map((c) => (
        <button
          key={c.value}
          className="mark-swatch"
          style={{ ["--mark" as string]: c.value }}
          aria-pressed={current === c.value}
          title={c.name}
          onClick={() => setMarkColor(c.value, names)}
        />
      ))}
      <button className="mark-swatch none" aria-pressed={current === null} title="No color" onClick={() => setMarkColor(null, names)} />
    </div>
  );
}
