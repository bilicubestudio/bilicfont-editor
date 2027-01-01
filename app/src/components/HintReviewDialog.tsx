// Hints → Review hints: the open glyph's stem hints as a list to edit by hand. Horizontal and vertical stems are a
// start and a width (font units); diagonal stems, made with Add diagonal hint, can be removed here. Saving marks the
// glyph Don't autohint unless that box is cleared, so AutoHint keeps what was set by hand.
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GlyphHints } from "../engine";
import { setGlyphHints, useHintReview, useOpenHints } from "../hints";

type Row = { start: string; width: string };
const toRows = (stems: [number, number][]): Row[] => stems.map(([s, w]) => ({ start: String(s), width: String(w) }));

/** The rows as stems, or the first problem in words. */
export function parseStems(rows: Row[], label: string): [number, number][] | string {
  const out: [number, number][] = [];
  for (const r of rows) {
    const start = Number(r.start.trim()), width = Number(r.width.trim());
    if (r.start.trim() === "" || r.width.trim() === "" || Number.isNaN(start) || Number.isNaN(width)) {
      return `${label}: each stem needs a start and a width in font units.`;
    }
    if (width === 0) return `${label}: a stem has a width (-20 and -21 mark ghost hints at a top and a bottom edge).`;
    out.push([start, width]);
  }
  return out;
}

/** "163 wide, slanted 45°": a diagonal stem's width across its edges and the angle of its edges. */
export function diagonalLabel([lx, ly, rx, ry, ux, uy]: GlyphHints["d"][number]): string {
  const width = Math.round(Math.abs((rx - lx) * uy - (ry - ly) * ux));
  const angle = Math.round((Math.atan2(uy, ux) * 180) / Math.PI);
  return `${width} wide, slanted ${angle}°`;
}

export default function HintReviewDialog() {
  const open = useHintReview((s) => s.open);
  const show = useHintReview((s) => s.show);
  const { fontId, glyph, hints } = useOpenHints();
  const ref = useRef<HTMLDialogElement>(null);
  const [h, setH] = useState<Row[]>([]);
  const [v, setV] = useState<Row[]>([]);
  const [d, setD] = useState<GlyphHints["d"]>([]);
  const [manual, setManual] = useState(true);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open && hints) {
      setH(toRows(hints.h));
      setV(toRows(hints.v));
      setD(hints.d);
      // A glyph reviewed by hand is usually kept from AutoHint; a glyph with no hints yet starts that way too.
      setManual(hints.manual || !(hints.h.length || hints.v.length || hints.d.length));
      dlg.showModal();
    }
    if (open && !hints) show(false);
    if (!open && dlg.open) dlg.close();
  }, [open, hints, show]);

  const close = () => show(false);
  const hs = parseStems(h, "Horizontal stems");
  const vs = parseStems(v, "Vertical stems");
  const problem = typeof hs === "string" ? hs : typeof vs === "string" ? vs : null;

  const submit = async () => {
    if (!fontId || !glyph || problem || typeof hs === "string" || typeof vs === "string") return;
    const r = await setGlyphHints(fontId, glyph, { h: hs, v: vs, d, manual }, "Reviewing hints");
    if (r) close();
  };

  const stemList = (label: string, rows: Row[], set: (r: Row[]) => void, startTitle: string) => (
    <fieldset className="hr-group">
      <legend>{label}</legend>
      {rows.length ? (
        <ol className="hr-rows">
          {rows.map((r, i) => (
            <li key={i}>
              <label className="hr-num">
                <span>Start</span>
                <input className="num" inputMode="decimal" value={r.start} title={startTitle} onFocus={(e) => e.target.select()}
                  onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
              </label>
              <label className="hr-num">
                <span>Width</span>
                <input className="num" inputMode="decimal" value={r.width} title="Stem width; -20 marks a ghost hint at a top edge, -21 at a bottom edge" onFocus={(e) => e.target.select()}
                  onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, width: e.target.value } : x)))} />
              </label>
              <button type="button" className="icon" title="Remove this stem" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
                onClick={() => set(rows.filter((_, j) => j !== i))}>
                <Trash2 size={13} strokeWidth={1.5} />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="dock-hint">None.</p>
      )}
      <button type="button" className="hr-add" onClick={() => set([...rows, { start: "0", width: "50" }])}>
        <Plus size={13} strokeWidth={1.5} /> Add stem
      </button>
    </fieldset>
  );

  return (
    <dialog ref={ref} className="dialog hint-review" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="hr-title">
      <h2 id="hr-title">Hints of {glyph}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="hr-body">
          {stemList("Horizontal stems", h, setH, "Bottom edge of the stem (y)")}
          {stemList("Vertical stems", v, setV, "Left edge of the stem (x)")}
          <fieldset className="hr-group">
            <legend>Diagonal stems</legend>
            {d.length ? (
              <ol className="hr-rows">
                {d.map((stem, i) => (
                  <li key={i}>
                    <span className="hr-diag">{diagonalLabel(stem)}</span>
                    <button type="button" className="icon" title="Remove this stem" aria-label={`Remove diagonal stem ${i + 1}`}
                      onClick={() => setD(d.filter((_, j) => j !== i))}>
                      <Trash2 size={13} strokeWidth={1.5} />
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="dock-hint">None. Pick two points on each edge of a slanted stem, then Hints › Add diagonal hint.</p>
            )}
          </fieldset>
        </div>
        <label className="fi-checkbox hr-manual">
          <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} />
          Don't autohint (AutoHint keeps these hints)
        </label>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ?? "Overlapping stems get hint substitution, and counters their hints, when the font is exported."}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
