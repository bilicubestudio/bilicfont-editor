import { useEffect, useRef, useState } from "react";
import { EXPORT_FORMATS, exportAs } from "../actions";
import { engine, type ColorExport, type ColorFormat } from "../engine";
import { useApp } from "../store";
import { useColorInfo } from "../colorView";

export default function ExportDialog() {
  const open = useApp((s) => s.exportOpen);
  const setOpen = useApp((s) => s.setExportOpen);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const setView = useApp((s) => s.setView);
  const [format, setFormat] = useState<string>(() => localStorage.getItem("bilicfont.exportFormat") ?? "otf");
  const [autohint, setAutohint] = useState(true);
  const [round, setRound] = useState(true);
  const [colorFormat, setColorFormat] = useState<ColorFormat>(() => (localStorage.getItem("bilicfont.colorFormat") as ColorFormat) ?? "auto");
  const [svgGlyphs, setSvgGlyphs] = useState(() => localStorage.getItem("bilicfont.svgGlyphs") === "1");
  const info = useColorInfo((s) => (doc ? s.byFont[doc.summary.id] : undefined));
  const [problems, setProblems] = useState<number | null>(null);
  const [result, setResult] = useState<{ path: string; size: number | null; skipped: string[]; color: ColorExport | null } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setResult(null);
      setProblems(null);
      d.showModal();
      if (doc) useColorInfo.getState().load(doc.summary.id);
      if (doc) engine.validate(doc.summary.id).then((r) => setProblems(r.glyphs.length)).catch(() => setProblems(null));
    }
    if (!open && d.open) d.close();
  }, [open, doc]);

  if (!doc) return null;
  const hintable = format !== "ufo";
  // Colour glyphs go into OpenType fonts only; the choice shows when the font has any.
  const colorable = !["ufo", "svg"].includes(format);
  const hasColor = (info?.colorGlyphs.length ?? 0) > 0;
  const graded = info ? Object.values(info.layers).some((s) => s.some((l) => l.paint)) : false;

  const go = async () => {
    localStorage.setItem("bilicfont.exportFormat", format);
    localStorage.setItem("bilicfont.colorFormat", colorFormat);
    localStorage.setItem("bilicfont.svgGlyphs", svgGlyphs ? "1" : "0");
    const r = await exportAs(format, { autohint: hintable && autohint, round, colorFormat, svgGlyphs });
    if (r) setResult({ path: r.path, size: r.size, skipped: r.skippedSkeletons ?? [], color: r.color ?? null });
  };

  return (
    <dialog ref={ref} className="dialog" onClose={() => setOpen(false)} aria-labelledby="export-title">
      <h2 id="export-title">Export {doc.summary.familyName}</h2>
      {result ? (
        <>
          <p>
            Exported to <span className="path">{result.path}</span>
            {result.size ? ` (${Math.max(1, Math.round(result.size / 1024))} KB)` : ""}.
          </p>
          {result.color ? (
            <p>
              In colour ({[result.color.format === "colr1" ? "COLR version 1" : result.color.format === "colr0" ? "COLR version 0" : null, result.color.svg ? "SVG" : null].filter(Boolean).join(" and ")}):{" "}
              {result.color.colorGlyphs === 1 ? "1 colour glyph" : `${result.color.colorGlyphs} colour glyphs`},{" "}
              {result.color.palettes === 1 ? "1 palette" : `${result.color.palettes} palettes`} of {result.color.colors === 1 ? "1 colour" : `${result.color.colors} colours`}. Apps without colour show each glyph's plain outline.
            </p>
          ) : null}
          {result.color?.warnings.map((w) => (
            <p key={w} className="dialog-warning">{w}</p>
          ))}
          {result.color?.notes.map((n) => (
            <p key={n} className="hint">{n}</p>
          ))}
          {result.skipped.length ? (
            <p className="dialog-warning">
              Stroke skeletons not expanded were left out of {result.skipped.length === 1 ? "glyph" : `${result.skipped.length} glyphs`}{" "}
              {result.skipped.slice(0, 8).join(", ")}{result.skipped.length > 8 ? ", …" : ""}. Select them and press Expand to make them outlines.
            </p>
          ) : null}
          <div className="dialog-buttons">
            <button className="default" onClick={() => setOpen(false)} autoFocus>Done</button>
          </div>
        </>
      ) : (
        <>
          <fieldset className="format-list">
            <legend>Format</legend>
            {EXPORT_FORMATS.map((f) => (
              <label key={f.ext} className={format === f.ext ? "on" : ""}>
                <input type="radio" name="format" value={f.ext} checked={format === f.ext} onChange={() => setFormat(f.ext)} />
                <span>{f.label}</span>
                <span className="hint-inline">{f.hint}</span>
              </label>
            ))}
          </fieldset>
          <label className="bar-check">
            <input type="checkbox" checked={autohint && hintable} disabled={!hintable} onChange={(e) => setAutohint(e.target.checked)} />
            Autohint (adds hints, plus TrueType instructions for .ttf)
          </label>
          <label className="bar-check">
            <input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} />
            Round coordinates to whole units
          </label>
          {hasColor ? (
            <div className="export-color">
              <label className="field-row">
                <span>Colour glyphs</span>
                <select value={colorFormat} disabled={!colorable} onChange={(e) => setColorFormat(e.target.value as ColorFormat)}>
                  <option value="auto">{graded ? "COLR version 1 (gradients)" : "COLR version 0 (flat colours)"}, automatic</option>
                  <option value="colr1">COLR version 1: gradients</option>
                  <option value="colr0">COLR version 0: flat colours, widest support</option>
                  <option value="none">No COLR</option>
                </select>
              </label>
              <label className="bar-check">
                <input type="checkbox" checked={svgGlyphs && colorable} disabled={!colorable} onChange={(e) => setSvgGlyphs(e.target.checked)} />
                Also add SVG glyphs (for apps that read SVG fonts)
              </label>
              {colorable && colorFormat === "colr0" && graded ? (
                <p className="dialog-warning">COLR version 0 has no gradients: each gradient is shown in its first colour.</p>
              ) : null}
              {!colorable ? <p className="hint">This format carries no colour; the glyphs export as plain outlines.</p> : null}
            </div>
          ) : null}
          {problems ? (
            <p className="dialog-warning">
              {problems} glyph{problems === 1 ? " has" : "s have"} outline problems.{" "}
              <button className="link" onClick={() => { setOpen(false); setView("validation"); }}>Review them</button>
            </p>
          ) : null}
          <div className="dialog-buttons">
            <button onClick={() => setOpen(false)}>Cancel</button>
            <button className="default" onClick={go} autoFocus>Export…</button>
          </div>
        </>
      )}
    </dialog>
  );
}
