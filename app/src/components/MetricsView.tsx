import { useEffect, useState } from "react";
import { engine, type Preview } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import TextLine from "./TextLine";
import { useMetricsText } from "../metricsText";
import { visibleLabels } from "../metricsLayout";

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
  /** The selected gap: the index of the glyph on its right. */
  const [gap, setGap] = useState<number | null>(null);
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
  // Small numbers sit on the edge or gap they belong to; the selected glyph or gap gets fields to edit.
  const at = (x: number) => x * k;
  const RESERVE = "00000000"; // room a field takes, as a label
  const gaps = glyphs.map((_g, i) => i).filter((i) => i > 0 && glyphs[i].name && glyphs[i - 1]?.name);
  const kernShown = visibleLabels(
    gaps.map((i) => ({ x: at(glyphs[i].x), align: "center" as const, text: gap === i ? RESERVE : glyphs[i].kern ? String(glyphs[i].kern) : "" })),
    (j) => gaps[j] === gap,
  );
  const named = glyphs.map((_g, i) => i).filter((i) => glyphs[i].name);
  const sideLabel = (i: number, side: "left" | "right") => {
    const v = side === "left" ? glyphs[i].leftSideBearing : glyphs[i].rightSideBearing;
    return selected === i ? RESERVE : v == null ? "" : String(v);
  };
  const leftShown = visibleLabels(named.map((i) => ({ x: at(glyphs[i].x) + 2, align: "start" as const, text: sideLabel(i, "left") })), (j) => named[j] === selected);
  const rightShown = visibleLabels(
    named.map((i) => ({ x: at(glyphs[i].x + glyphs[i].width) - 2, align: "end" as const, text: sideLabel(i, "right") })),
    (j) => named[j] === selected,
  );
  const pickGap = (i: number) => {
    setGap(i);
    setSelected(null);
  };

  const onGlyph = (i: number, open: boolean) => {
    const name = glyphs[i]?.name;
    if (!name) return;
    setSelected(i);
    setGap(null);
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
          <div className="metrics-line" style={{ width: Math.max(at(line.width) + 60, 200) }}>
            <TextLine preview={preview} line={0} size={size} selected={selected} onGlyph={onGlyph} boxes />
            <div className="metrics-fields kern-fields" title="Kerning between two glyphs: click a gap to change it">
              {gaps.map((i, j) => {
                const g = glyphs[i];
                const prev = glyphs[i - 1];
                if (gap === i) {
                  return (
                    <div key={i} className={`metric-edit kern${g.kern ? " set" : ""}`} style={{ left: at(g.x) }}>
                      <NumberField value={g.kern} onCommit={(v) => setKern(prev.name!, g.name!, v)} title={`Kerning ${prev.name} ${g.name}`} />
                    </div>
                  );
                }
                return (
                  <button
                    key={i}
                    type="button"
                    className={`metric-gap${g.kern ? " set" : ""}`}
                    style={{ left: at(g.x) }}
                    onClick={() => pickGap(i)}
                    title={`Kerning ${prev.name} ${g.name}: ${g.kern}`}
                  >
                    {g.kern && kernShown[j] ? g.kern : ""}
                  </button>
                );
              })}
            </div>
            {(["left", "right"] as const).map((side) => (
              <div key={side} className={`metrics-fields side-row ${side}`} title={side === "left" ? "Left sidebearings" : "Right sidebearings"}>
                {named.map((i, j) => {
                  const g = glyphs[i];
                  const value = side === "left" ? g.leftSideBearing : g.rightSideBearing;
                  const x = side === "left" ? at(g.x) : at(g.x + g.width);
                  if (selected === i) {
                    return (
                      <div key={i} className={`metric-edit side ${side}`} style={{ left: x }}>
                        <NumberField
                          value={value ?? null}
                          disabled={value == null}
                          onCommit={(v) => setSide(g.name!, side, v)}
                          title={`${side === "left" ? "Left" : "Right"} sidebearing of ${g.name}`}
                        />
                      </div>
                    );
                  }
                  const shown = (side === "left" ? leftShown : rightShown)[j];
                  return value != null && shown ? (
                    <span
                      key={i}
                      className={`metric-num ${side}`}
                      style={{ left: x }}
                      onClick={() => onGlyph(i, false)}
                      title={`${side === "left" ? "Left" : "Right"} sidebearing of ${g.name}: ${value}`}
                    >
                      {value}
                    </span>
                  ) : null;
                })}
              </div>
            ))}
            <div className="metrics-fields name-row">
              {named.map((i) => {
                const g = glyphs[i];
                return (
                  <div key={i} className={`metric-name${selected === i ? " selected" : ""}`} style={{ left: at(g.x), width: at(g.width) }} onClick={() => onGlyph(i, false)}>
                    {g.missing ? "missing" : g.name}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid-empty">{failure ?? (text.trim() ? "Laying out…" : "Type some text to see its spacing.")}</div>
        )}
      </div>
      <div className="view-help">
        Under each glyph: its left and right sidebearings (the space on each side), then its name. Between glyphs: their kerning. Click a glyph or a gap to change its numbers; double-click a glyph to draw it.
      </div>
    </section>
  );
}
