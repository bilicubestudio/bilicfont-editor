import { useEffect, useRef, useState } from "react";
import { EXPORT_FORMATS, exportAs } from "../actions";
import { engine } from "../engine";
import { useApp } from "../store";

export default function ExportDialog() {
  const open = useApp((s) => s.exportOpen);
  const setOpen = useApp((s) => s.setExportOpen);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const setView = useApp((s) => s.setView);
  const [format, setFormat] = useState<string>(() => localStorage.getItem("bilicfont.exportFormat") ?? "otf");
  const [autohint, setAutohint] = useState(true);
  const [round, setRound] = useState(true);
  const [problems, setProblems] = useState<number | null>(null);
  const [result, setResult] = useState<{ path: string; size: number | null; skipped: string[]; color: { colorGlyphs: number; palettes: number; colors: number } | null } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setResult(null);
      setProblems(null);
      d.showModal();
      if (doc) engine.validate(doc.summary.id).then((r) => setProblems(r.glyphs.length)).catch(() => setProblems(null));
    }
    if (!open && d.open) d.close();
  }, [open, doc]);

  if (!doc) return null;
  const hintable = format !== "ufo";

  const go = async () => {
    localStorage.setItem("bilicfont.exportFormat", format);
    const r = await exportAs(format, { autohint: hintable && autohint, round });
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
              In colour (COLR and CPAL): {result.color.colorGlyphs === 1 ? "1 colour glyph" : `${result.color.colorGlyphs} colour glyphs`},{" "}
              {result.color.palettes === 1 ? "1 palette" : `${result.color.palettes} palettes`} of {result.color.colors === 1 ? "1 colour" : `${result.color.colors} colours`}. Apps without colour show each glyph's plain outline.
            </p>
          ) : null}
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
