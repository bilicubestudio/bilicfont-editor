import { useEffect, useState } from "react";
import { engine, type Preview } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import TextLine from "./TextLine";

const STRINGS = ["HOHOH nonon", "HAHVHAVAH", "nnannbnncnn", "/H/O/H/O", "Typography Kerning", "AVAWATAYLTLY"];

/** Spacing and kerning on a line of text: sidebearings under each glyph, kerning between pairs. */
export default function MetricsView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [text, setText] = useState(() => localStorage.getItem("bilicfont.metricsText") ?? STRINGS[0]);
  const [size, setSize] = useState(160);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const setHistory = useApp((s) => s.setHistory);
  const selectGlyph = useApp((s) => s.selectGlyph);
  const openGlyph = useApp((s) => s.openGlyph);
  const run = useApp((s) => s.run);

  useEffect(() => {
    localStorage.setItem("bilicfont.metricsText", text);
    const line = text.replace(/\n/g, " ");
    const t = setTimeout(() => {
      engine
        .preview(fontId, line)
        .then((p) => { if (live) { setPreview(p); setFailure(null); } })
        .catch((e) => { if (live) { setPreview(null); setFailure(String((e as Error).message ?? e)); } });
    }, 120);
    let live = true;
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, doc.summary, doc.history]);

  const refreshHistory = () => engine.history(fontId).then((h) => setHistory(fontId, h));
  const setSide = (name: string, side: "left" | "right", value: number) =>
    run("Changing spacing", () => engine.setSidebearings(fontId, name, { [side]: value })).then(refreshHistory);
  const setKern = (left: string, right: string, value: number) =>
    run("Kerning", () => engine.setKerning(fontId, left, right, Math.round(value))).then((r) => r && setHistory(fontId, r.history));

  const line = preview?.lines[0];
  const k = preview ? size / preview.unitsPerEm : 0;
  const glyphs = line?.glyphs ?? [];
  const sel = selected != null ? glyphs[selected] : null;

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
          <div className="metrics-line" style={{ width: Math.max(line.width * k, 200) }}>
            <TextLine preview={preview} line={0} size={size} selected={selected} onGlyph={onGlyph} boxes />
            <div className="metrics-fields kern-row">
              {glyphs.map((g, i) => {
                const prev = glyphs[i - 1];
                if (i === 0 || !g.name || !prev?.name) return null;
                return (
                  <div key={i} className={`metric-field kern${g.kern ? " set" : ""}`} style={{ left: g.x * k }}>
                    <NumberField value={g.kern} onCommit={(v) => setKern(prev.name!, g.name!, v)} title={`Kerning ${prev.name} ${g.name}`} />
                  </div>
                );
              })}
            </div>
            <div className="metrics-fields side-row">
              {glyphs.map((g, i) =>
                g.name ? (
                  <div key={i} className="metric-glyph" style={{ left: g.x * k, width: g.width * k }}>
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
                  <div key={i} className={`metric-name${selected === i ? " selected" : ""}`} style={{ left: g.x * k, width: g.width * k }}>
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
