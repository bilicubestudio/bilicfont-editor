import { useEffect, useState } from "react";
import { engine, type Preview } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import TextLine from "./TextLine";
import { useMetricsText } from "../metricsText";
import { KERN_WIDTH, packSlots, SIDE_MIN } from "../metricsLayout";

const STRINGS = ["HOHOH nonon", "HAHVHAVAH", "nnannbnncnn", "/H/O/H/O", "Typography Kerning", "AVAWATAYLTLY"];

/** Spacing and kerning on a line of text: sidebearings under each glyph, kerning between pairs. */
export default function MetricsView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const text = useMetricsText((s) => s.text);
  const setText = useMetricsText((s) => s.setText);
  const [size, setSize] = useState(160);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const setHistory = useApp((s) => s.setHistory);
  const selectGlyph = useApp((s) => s.selectGlyph);
  const openGlyph = useApp((s) => s.openGlyph);
  const run = useApp((s) => s.run);

  useEffect(() => {
    const line = text.replace(/\n/g, " ");
    const t = setTimeout(() => {
      engine
        .preview(fontId, line)
        .then((p) => { if (live) { setPreview(p); setFailure(null); } })
        .catch((e) => { if (live) { setPreview(null); setFailure(String((e as Error).message ?? e)); } });
    }, 120);
    let live = true;
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, doc.summary, doc.changes]);

  const refreshHistory = () => engine.history(fontId).then((h) => setHistory(fontId, h));
  const setSide = (name: string, side: "left" | "right", value: number) =>
    run("Changing spacing", () => engine.setSidebearings(fontId, name, { [side]: value })).then(refreshHistory);
  const setKern = (left: string, right: string, value: number) =>
    run("Kerning", () => engine.setKerning(fontId, left, right, Math.round(value))).then((r) => r && setHistory(fontId, r.history));

  const line = preview?.lines[0];
  const k = preview ? size / preview.unitsPerEm : 0;
  const glyphs = line?.glyphs ?? [];
  const sel = selected != null ? glyphs[selected] : null;
  // Fields sit under their glyph (or gap) but are pushed apart when glyphs are narrow or tightly kerned.
  const sideW = glyphs.map((g) => Math.max(g.width * k, SIDE_MIN));
  const named = glyphs.map((_g, i) => i).filter((i) => glyphs[i].name);
  const sideLeft: number[] = [];
  packSlots(named.map((i) => ({ center: (glyphs[i].x + glyphs[i].width / 2) * k, width: sideW[i] }))).forEach((l, j) => (sideLeft[named[j]] = l));
  const kerned = glyphs.map((_g, i) => i).filter((i) => i > 0 && glyphs[i].name && glyphs[i - 1]?.name);
  const kernLeft: number[] = [];
  packSlots(kerned.map((i) => ({ center: glyphs[i].x * k, width: KERN_WIDTH }))).forEach((l, j) => (kernLeft[kerned[j]] = l));
  const fieldsEnd = Math.max(0, ...named.map((i) => sideLeft[i] + sideW[i]), ...kerned.map((i) => kernLeft[i] + KERN_WIDTH));

  const onGlyph = (i: number, open: boolean) => {
    const name = glyphs[i]?.name;
    if (!name) return;
    setSelected(i);
    selectGlyph(name);
    if (open) openGlyph(name);
  };

  return (
    <section className="metrics-view">
      <div className="overview-bar">
        <input className="search wide" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to space" title="Type text, or /name for a glyph by name" />
        <select className="bar-select" value="" onChange={(e) => e.target.value && setText(e.target.value)} aria-label="Spacing strings">
          <option value="">Spacing strings</option>
          {STRINGS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {sel?.name ? <span className="count">{sel.name}, width {sel.width}</span> : null}
        <label className="size-control" title="Size">
          <span aria-hidden="true">A</span>
          <input type="range" min={80} max={480} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          <span aria-hidden="true" className="big">A</span>
        </label>
      </div>
      <div className="metrics-stage">
        {preview && line ? (
          <div className="metrics-line" style={{ width: Math.max(line.width * k, fieldsEnd, 200) }}>
            <TextLine preview={preview} line={0} size={size} selected={selected} onGlyph={onGlyph} boxes />
            <div className="metrics-fields kern-fields">
              {glyphs.map((g, i) => {
                const prev = glyphs[i - 1];
                if (i === 0 || !g.name || !prev?.name) return null;
                return (
                  <div key={i} className={`metric-field kern${g.kern ? " set" : ""}`} style={{ left: kernLeft[i], width: KERN_WIDTH }}>
                    <NumberField value={g.kern} onCommit={(v) => setKern(prev.name!, g.name!, v)} title={`Kerning ${prev.name} ${g.name}`} />
                  </div>
                );
              })}
            </div>
            <div className="metrics-fields side-row">
              {glyphs.map((g, i) =>
                g.name ? (
                  <div key={i} className="metric-glyph" style={{ left: sideLeft[i], width: sideW[i] }}>
                    <NumberField
                      value={g.leftSideBearing ?? null}
                      disabled={g.leftSideBearing == null}
                      onCommit={(v) => setSide(g.name!, "left", v)}
                      title={`Left sidebearing of ${g.name}`}
                    />
                    <NumberField
                      value={g.rightSideBearing ?? null}
                      disabled={g.rightSideBearing == null}
                      onCommit={(v) => setSide(g.name!, "right", v)}
                      title={`Right sidebearing of ${g.name}`}
                    />
                  </div>
                ) : null,
              )}
            </div>
            <div className="metrics-fields name-row">
              {glyphs.map((g, i) =>
                g.name ? (
                  <div key={i} className={`metric-name${selected === i ? " selected" : ""}`} style={{ left: sideLeft[i], width: sideW[i] }}>
                    {g.missing ? "missing" : g.name}
                  </div>
                ) : null,
              )}
            </div>
          </div>
        ) : (
          <div className="grid-empty">{failure ?? (text.trim() ? "Laying out…" : "Type some text to see its spacing.")}</div>
        )}
      </div>
      <div className="view-help">
        Left and right fields are the sidebearings; the field between two glyphs is their kerning. Double-click a glyph to edit it.
      </div>
    </section>
  );
}
