import { useEffect, useState } from "react";
import { engine, type Preview } from "../engine";
import type { OpenDoc } from "../store";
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

  useEffect(() => {
    localStorage.setItem("bilicfont.previewText", text);
    const t = setTimeout(() => {
      engine
        .preview(fontId, text, kerning)
        .then((p) => { if (live) { setPreview(p); setFailure(null); } })
        .catch((e) => { if (live) { setPreview(null); setFailure(String((e as Error).message ?? e)); } });
    }, 150);
    let live = true;
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, kerning, doc.summary, doc.history]);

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
      <div className="view-help">Missing characters show as .notdef. Ligatures and other substitutions are not applied in this preview yet.</div>
    </section>
  );
}
