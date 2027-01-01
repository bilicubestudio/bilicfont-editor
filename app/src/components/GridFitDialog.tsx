// Hints → Grid fit preview (M20.3): the open or selected glyphs as a screen draws them at a size in pixels per em,
// with the font's hints applied (FreeType, as FontForge's own grid-fit view). Each pixel is a square, shaded by how
// much of it is covered; the outline after grid fitting is drawn over it. Widths by size lists each glyph's advance
// at 9 to 48 pixels per em as the hints round it, against the unhinted width.
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type GridFitGlyph, type HintedWidths } from "../engine";
import { bitmapRows, cellSize, contourSegments } from "../editor/gridfit";
import { useApp } from "../store";

export const useGridFit = create<{ names: string[] | null; show: (names: string[] | null) => void }>((set) => ({
  names: null,
  show: (names) => set({ names }),
}));

type Mode = "mono" | "gray" | "none";
const MODES: [Mode, string, string][] = [
  ["mono", "Black and white", "Full hinting, as on a screen without smoothing"],
  ["gray", "Greyscale", "Light hinting with smoothed edges"],
  ["none", "No hinting", "The outline scaled as it is, to compare"],
];

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function GlyphPixels({ glyph, ppem, ascent, descent }: { glyph: GridFitGlyph; ppem: number; ascent: number; descent: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const s = cellSize(ppem);
  const bm = glyph.bitmap;
  const x0 = Math.min(0, bm ? bm.left : 0) - 1;
  const x1 = Math.max(Math.ceil(glyph.advance ?? 0), bm ? bm.left + bm.width : 0) + 1;
  const yTop = Math.max(Math.ceil(ascent), bm ? bm.top : 0) + 1;
  const yBottom = Math.min(Math.floor(descent), bm ? bm.top - bm.rows.length : 0) - 1;
  const w = (x1 - x0) * s, h = (yTop - yBottom) * s;

  useEffect(() => {
    const c = ref.current;
    if (!c || !bm) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = css("--canvas");
    ctx.fillRect(0, 0, w, h);
    const X = (x: number) => (x - x0) * s, Y = (y: number) => (yTop - y) * s;
    // Pixels, shaded by coverage.
    const ink = css("--ink");
    bitmapRows(bm.rows).forEach((row, r) => row.forEach((v, col) => {
      if (!v) return;
      ctx.globalAlpha = v / 255;
      ctx.fillStyle = ink;
      ctx.fillRect(X(bm.left + col), Y(bm.top - r), s, s);
    }));
    ctx.globalAlpha = 1;
    // The pixel grid, the baseline and the advance.
    if (s >= 5) {
      ctx.strokeStyle = css("--hair");
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = x0; x <= x1; x++) { ctx.moveTo(X(x) + 0.5, 0); ctx.lineTo(X(x) + 0.5, h); }
      for (let y = yBottom; y <= yTop; y++) { ctx.moveTo(0, Y(y) + 0.5); ctx.lineTo(w, Y(y) + 0.5); }
      ctx.stroke();
    }
    ctx.strokeStyle = css("--baseline");
    ctx.beginPath();
    ctx.moveTo(0, Y(0) + 0.5); ctx.lineTo(w, Y(0) + 0.5);
    ctx.stroke();
    ctx.strokeStyle = css("--width-handle");
    ctx.beginPath();
    for (const x of [0, glyph.advance ?? 0]) { ctx.moveTo(X(x) + 0.5, 0); ctx.lineTo(X(x) + 0.5, h); }
    ctx.stroke();
    // The outline after grid fitting.
    ctx.strokeStyle = css("--select");
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const contour of glyph.outline ?? []) {
      for (const sg of contourSegments(contour.points)) {
        if (sg.k === "M") ctx.moveTo(X(sg.x), Y(sg.y));
        else if (sg.k === "L") ctx.lineTo(X(sg.x), Y(sg.y));
        else if (sg.k === "Q") ctx.quadraticCurveTo(X(sg.cx), Y(sg.cy), X(sg.x), Y(sg.y));
        else if (sg.k === "C") ctx.bezierCurveTo(X(sg.c1x), Y(sg.c1y), X(sg.c2x), Y(sg.c2y), X(sg.x), Y(sg.y));
        else ctx.closePath();
      }
    }
    ctx.stroke();
  }, [glyph, bm, s, w, h, x0, yTop]);

  if (glyph.missing || !bm) return <figure className="gf-glyph"><div className="gf-missing">Not in the font</div><figcaption>{glyph.name}</figcaption></figure>;
  return (
    <figure className="gf-glyph">
      <canvas ref={ref} style={{ width: w, height: h }} aria-label={`${glyph.name} at ${ppem} pixels per em`} />
      <figcaption>
        {glyph.name} <span title="Advance in pixels as the hints round it, then unhinted">{glyph.advance} px ({glyph.linearAdvance})</span>
      </figcaption>
    </figure>
  );
}

export default function GridFitDialog() {
  const names = useGridFit((s) => s.names);
  const show = useGridFit((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const summary = useApp((s) => (s.activeId ? s.docs[s.activeId]?.summary : undefined));
  const ref = useRef<HTMLDialogElement>(null);
  const [ppem, setPpem] = useState(16);
  const [mode, setMode] = useState<Mode>("mono");
  const [tab, setTab] = useState<"preview" | "widths">("preview");
  const [glyphs, setGlyphs] = useState<GridFitGlyph[]>([]);
  const [widths, setWidths] = useState<HintedWidths | null>(null);
  const [hinting, setHinting] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (names && !dlg.open) { setWidths(null); dlg.showModal(); }
    if (!names && dlg.open) dlg.close();
  }, [names]);

  useEffect(() => {
    if (!names || !fontId || tab !== "preview") return;
    let live = true;
    engine.gridFit(fontId, names, ppem, mode).then(
      (r) => { if (live) { setGlyphs(r.glyphs); setHinting(r.hinting); setProblem(null); } },
      (e) => { if (live) setProblem(e instanceof Error ? e.message : String(e)); },
    );
    return () => { live = false; };
  }, [names, fontId, ppem, mode, tab]);

  useEffect(() => {
    if (!names || !fontId || tab !== "widths" || widths) return;
    let live = true;
    engine.hintedWidths(fontId, names.slice(0, 8), mode === "gray" ? "gray" : "mono").then(
      (r) => { if (live) { setWidths(r); setProblem(null); } },
      (e) => { if (live) setProblem(e instanceof Error ? e.message : String(e)); },
    );
    return () => { live = false; };
  }, [names, fontId, tab, widths, mode]);

  const upem = summary?.unitsPerEm ?? 1000;
  const ascent = ((summary?.ascent ?? 800) * ppem) / upem;
  const descent = (-(summary?.descent ?? 200) * ppem) / upem;
  const size = (n: number) => setPpem(Math.max(6, Math.min(96, Math.round(n) || 16)));

  return (
    <dialog ref={ref} className="dialog grid-fit" onClose={() => show(null)} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="gf-title">
      <h2 id="gf-title">Grid fit preview</h2>
      <div className="gf-bar">
        <div className="segmented" role="tablist" aria-label="Show">
          <button type="button" className={tab === "preview" ? "on" : ""} onClick={() => setTab("preview")}>Pixels</button>
          <button type="button" className={tab === "widths" ? "on" : ""} onClick={() => setTab("widths")}>Widths by size</button>
        </div>
        {tab === "preview" && (
          <label className="gf-size">
            <span>Size</span>
            <button type="button" className="icon" aria-label="Smaller" onClick={() => size(ppem - 1)}><Minus size={13} strokeWidth={1.5} /></button>
            <input className="num" inputMode="numeric" value={ppem} onChange={(e) => size(Number(e.target.value))} onFocus={(e) => e.target.select()} />
            <button type="button" className="icon" aria-label="Larger" onClick={() => size(ppem + 1)}><Plus size={13} strokeWidth={1.5} /></button>
            <span className="gf-unit">px per em</span>
          </label>
        )}
        <div className="segmented" aria-label="Rendering">
          {MODES.filter(([m]) => tab === "preview" || m !== "none").map(([m, label, tip]) => (
            <button type="button" key={m} title={tip} className={mode === m ? "on" : ""} onClick={() => { setMode(m); setWidths(null); }}>{label}</button>
          ))}
        </div>
      </div>
      {tab === "preview" ? (
        <div className="gf-glyphs">
          {glyphs.map((g) => <GlyphPixels key={g.name} glyph={g} ppem={ppem} ascent={ascent} descent={descent} />)}
        </div>
      ) : (
        <div className="gf-widths">
          {widths && (
            <table className="bf-table">
              <thead>
                <tr><th>px per em</th>{widths.glyphs.map((g) => <th key={g.name}>{g.name}</th>)}</tr>
              </thead>
              <tbody>
                {widths.sizes.map((s, i) => (
                  <tr key={s}>
                    <td>{s}</td>
                    {widths.glyphs.map((g) => {
                      const w = g.widths[i];
                      const off = Math.abs(w.hinted - w.unhinted) >= 1;
                      return (
                        <td key={g.name} className={off ? "gf-off" : ""} title={`Unhinted ${w.unhinted} px`}>
                          {w.hinted}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
        {problem ?? (tab === "preview"
          ? `${hinting === "truetype" ? "TrueType instructions" : "PostScript hints"} applied by FreeType. The blue line is the outline after grid fitting; the amber lines are the advance.`
          : "Advance widths in whole pixels as the hints round them; shaded where they are a pixel or more from the unhinted width.")}
      </p>
      <div className="dialog-buttons">
        <button type="button" className="default" onClick={() => show(null)}>Close</button>
      </div>
    </dialog>
  );
}
