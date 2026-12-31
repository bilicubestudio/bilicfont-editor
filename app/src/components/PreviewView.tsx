import { useEffect, useState } from "react";
import { engine, type Preview } from "../engine";
import { useApp, type OpenDoc } from "../store";
import { useFontFamily } from "../family";
import TextLine from "./TextLine";

const SAMPLES: Record<string, string> = {
  Pangram: "The quick brown fox jumps over the lazy dog\nSPHINX OF BLACK QUARTZ, JUDGE MY VOW",
  Hamburgefonstiv: "Hamburgefonstiv HAMBURGEFONSTIV\nHandgloves 0123456789",
  Alphabet: "ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789 .,:;!?&@#%",
  Paragraph:
    "Type is a beautiful group of letters, not a group of beautiful letters.\nGood spacing gives a text an even colour; good kerning\nkeeps the awkward pairs from drawing attention to themselves.",
};
const WATERFALL = [12, 16, 20, 24, 32, 48, 64, 96];

export default function PreviewView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [text, setText] = useState(() => localStorage.getItem("bilicfont.previewText") ?? SAMPLES.Pangram);
  const [size, setSize] = useState(48);
  const [kerning, setKerning] = useState(true);
  const [waterfall, setWaterfall] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Masters (M15.4): a place on the family's axes to preview, or null for this master as it is.
  const fam = useFontFamily(fontId);
  const [loc, setLoc] = useState<Record<string, number> | null>(null);
  const [incompatible, setIncompatible] = useState<string[]>([]);
  const masters = fam && fam.masters.length > 1 ? fam : null;
  const here = masters?.masters.find((m) => m.fontId === fontId)?.location ?? null;
  const shownLoc = loc ?? here ?? {};
  // Any master's change redraws an in-between preview.
  const stamp = useApp((s) => (masters ? masters.masters.map((m) => (m.fontId ? s.docs[m.fontId]?.changes ?? -1 : -1)).join(",") : ""));
  useEffect(() => setLoc(null), [fontId]);

  useEffect(() => {
    localStorage.setItem("bilicfont.previewText", text);
    const t = setTimeout(() => {
      const ask = masters && loc ? engine.familyPreview(masters.id, text, loc, kerning) : engine.preview(fontId, text, kerning);
      ask
        .then((p) => { if (live) { setPreview(p); setFailure(null); setIncompatible("incompatible" in p ? (p.incompatible as string[]) : []); } })
        .catch((e) => { if (live) { setPreview(null); setFailure(String((e as Error).message ?? e)); } });
    }, 150);
    let live = true;
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, kerning, doc.summary, doc.changes, masters, loc, stamp]);

  return (
    <section className="preview-view">
      <div className="overview-bar">
        <select className="bar-select" value="" onChange={(e) => e.target.value && setText(SAMPLES[e.target.value])} aria-label="Sample text">
          <option value="">Sample text</option>
          {Object.keys(SAMPLES).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="bar-check">
          <input type="checkbox" checked={kerning} onChange={(e) => setKerning(e.target.checked)} /> Kerning
        </label>
        <label className="bar-check">
          <input type="checkbox" checked={waterfall} onChange={(e) => setWaterfall(e.target.checked)} /> Waterfall
        </label>
        {masters ? (
          <span className="axis-sliders" role="group" aria-label="Location on the axes">
            <select
              className="bar-select"
              aria-label="Master or instance"
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                if (v === "\u0001") return setLoc(null);
                const [kind, name] = [v[0], v.slice(1)];
                const found = kind === "m" ? masters.masters.find((m) => m.name === name) : masters.instances.find((i) => i.name === name);
                if (found) setLoc(found.location);
              }}
            >
              <option value="">Go to…</option>
              <option value={"\u0001"}>This master</option>
              {masters.masters.map((m) => (
                <option key={`m${m.name}`} value={`m${m.name}`}>Master {m.name}</option>
              ))}
              {masters.instances.map((i) => (
                <option key={`i${i.name}`} value={`i${i.name}`}>{i.name}</option>
              ))}
            </select>
            {masters.axes.map((a) => (
              <label key={a.tag} className="size-control" title={`${a.name}: preview anywhere between the masters`}>
                <span className="count">
                  {a.name} {Math.round(shownLoc[a.name] ?? a.default)}
                </span>
                <input
                  type="range"
                  min={a.minimum}
                  max={a.maximum}
                  step={1}
                  value={shownLoc[a.name] ?? a.default}
                  onChange={(e) => setLoc({ ...shownLoc, [a.name]: Number(e.target.value) })}
                />
              </label>
            ))}
          </span>
        ) : null}
        <label className="size-control" title="Size">
          <span className="count">{size} px</span>
          <input type="range" min={8} max={200} value={size} onChange={(e) => setSize(Number(e.target.value))} disabled={waterfall} />
        </label>
      </div>
      <textarea
        className="preview-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        spellCheck={false}
        aria-label="Preview text"
        placeholder="Type to preview. Use /name for a glyph by name."
      />
      <div className="preview-stage">
        {preview
          ? waterfall
            ? WATERFALL.map((px) => (
                <div key={px} className="preview-row">
                  <span className="preview-size">{px}</span>
                  <TextLine preview={preview} line={0} size={px} />
                </div>
              ))
            : preview.lines.map((_, i) => (
                <div key={i} className="preview-row">
                  <TextLine preview={preview} line={i} size={size} />
                </div>
              ))
          : failure ? <div className="grid-empty">{failure}</div> : null}
      </div>
      {loc && incompatible.length ? (
        <div className="view-help dialog-warning">
          {incompatible.length} glyphs do not match every master and show as this master: {incompatible.slice(0, 12).join(" ")}
          {incompatible.length > 12 ? " …" : ""}
        </div>
      ) : null}
      <div className="view-help">Missing characters show as .notdef. Ligatures and other substitutions are not applied in this preview yet.</div>
    </section>
  );
}
