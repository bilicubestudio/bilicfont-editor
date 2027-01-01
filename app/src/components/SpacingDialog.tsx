// Spacing tools (M14.5): a fixed width for several glyphs, and spacing from the control glyphs H O n o. M18.2 adds
// sidebearings for several glyphs.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine } from "../engine";
import { useApp } from "../store";
import { targetGlyphs } from "../glyphOps";
import { bearingsArgs, type Change, type Side } from "../metricsBulk";

type Mode = "width" | "controls" | "bearings";
type Values = Record<"upper" | "lower", { straight?: number; round?: number }>;

export const useSpacingDialog = create<{ mode: Mode | null; open: (mode: Mode | null) => void }>((set) => ({
  mode: null,
  open: (mode) => set({ mode }),
}));

/** The glyphs a spacing tool works on: the grid selection, or every glyph when nothing is selected. */
function targets(): string[] | undefined {
  const sel = useApp.getState().selection;
  return sel.length ? sel : undefined;
}

export async function centerInWidth(): Promise<void> {
  const doc = useApp.getState().activeId ? useApp.getState().docs[useApp.getState().activeId!] : null;
  const glyphs = targets();
  if (!doc || !glyphs) return;
  const { run, setHistory } = useApp.getState();
  const r = await run("Centering in width", () => engine.centerInWidth(doc.summary.id, glyphs));
  if (r) setHistory(doc.summary.id, r.history);
}

export default function SpacingDialog() {
  const mode = useSpacingDialog((s) => s.mode);
  const open = useSpacingDialog((s) => s.open);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const selection = useApp((s) => s.selection);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const ref = useRef<HTMLDialogElement>(null);
  const [width, setWidth] = useState("");
  const [align, setAlign] = useState("center");
  const [widthMode, setWidthMode] = useState<"set" | "increment" | "scale">("set");
  const [values, setValues] = useState<Values>({ upper: {}, lower: {} });
  const [side, setSide] = useState<Side>("both");
  const [bearing, setBearing] = useState("");
  const [bearingMode, setBearingMode] = useState<Change>("set");
  const [report, setReport] = useState<{ changes: number; skipped: number; sides: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fontId = doc?.summary.id;
  const bearingTargets = mode === "bearings" ? targetGlyphs() : [];
  const count = mode === "bearings" ? bearingTargets.length : selection.length;
  const scope = mode === "bearings" && count === 1 ? bearingTargets[0] : count ? `${count} selected glyph${count > 1 ? "s" : ""}` : "all glyphs";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (mode && !d.open) {
      setError(null);
      setReport(null);
      if (mode === "width") {
        const cells = doc?.grid?.glyphs.filter((g) => selection.includes(g.name)) ?? [];
        setWidthMode("set");
        setWidth(cells.length ? String(Math.max(...cells.map((g) => g.width))) : "");
      }
      if (mode === "bearings") {
        setBearingMode("set");
        setBearing("");
      }
      d.showModal();
    }
    if (!mode && d.open) d.close();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Spacing from controls: what would change with the values shown, before anything is written.
  useEffect(() => {
    if (mode !== "controls" || !fontId) return;
    let live = true;
    const t = setTimeout(() => {
      engine
        .spaceFromControls(fontId, targets(), values, true)
        .then((r) => {
          if (!live) return;
          setValues((v) => ({
            upper: { straight: v.upper.straight ?? r.controls.upper?.straight, round: v.upper.round ?? r.controls.upper?.round },
            lower: { straight: v.lower.straight ?? r.controls.lower?.straight, round: v.lower.round ?? r.controls.lower?.round },
          }));
          setReport({ changes: r.changes.length, skipped: r.skipped.length, sides: r.changes.slice(0, 12).map((c) => `${c.glyph} ${c.side} ${c.from}→${c.to}`) });
          setError(null);
        })
        .catch((e) => live && setError(String((e as Error).message ?? e)));
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [mode, fontId, values, selection]);

  if (!doc || !fontId) return null;
  const close = () => {
    open(null);
    setValues({ upper: {}, lower: {} });
  };
  const submit = async () => {
    if (mode === "width") {
      const w = Number(width.replace(",", "."));
      if (!width.trim() || Number.isNaN(w) || !count || (widthMode === "scale" && w <= 0)) return;
      const r = await run("Setting width", () => engine.setGlyphWidths(fontId, selection, widthMode === "set" ? Math.round(w) : w, align, widthMode));
      if (r) setHistory(fontId, r.history);
    } else if (mode === "bearings") {
      const v = Number(bearing.replace(",", "."));
      if (!bearing.trim() || Number.isNaN(v) || !count || (bearingMode === "scale" && v < 0)) return;
      const r = await run("Setting sidebearings", () => engine.setBearings(fontId, bearingTargets, bearingsArgs(side, bearingMode, v)));
      if (!r) return;
      setHistory(fontId, r.history);
    } else {
      const r = await run("Spacing from controls", () => engine.spaceFromControls(fontId, targets(), values, false));
      if (r) setHistory(fontId, r.history);
    }
    close();
  };
  const num = (caseName: "upper" | "lower", kind: "straight" | "round", label: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        className="num"
        inputMode="numeric"
        aria-label={`${kind === "straight" ? "Straight" : "Round"} sidebearing (${label})`}
        title={`${kind === "straight" ? "Straight" : "Round"} sidebearing for ${caseName === "upper" ? "capitals" : "lowercase"}, from ${label}`}
        value={values[caseName][kind] ?? ""}
        onChange={(e) => {
          const v = e.target.value.trim() === "" ? undefined : Number(e.target.value);
          if (v !== undefined && Number.isNaN(v)) return;
          setValues({ ...values, [caseName]: { ...values[caseName], [kind]: v } });
        }}
      />
    </label>
  );

  return (
    <dialog ref={ref} className="dialog spacing-dialog" onClose={close} aria-labelledby="spacing-dialog-title">
      <h2 id="spacing-dialog-title">{mode === "width" ? "Set width" : mode === "bearings" ? "Set sidebearings" : "Space from controls"}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {mode === "width" ? (
          <>
            <p>
              {widthMode === "set"
                ? `Give ${scope} the same width, for tabular figures or a monospace font.`
                : widthMode === "increment"
                  ? `Make ${scope} wider by the same amount; a negative number makes them narrower.`
                  : `Scale the width of ${scope}, each from its own width.`}
            </p>
            <label className="field">
              <span>Change</span>
              <select
                value={widthMode}
                onChange={(e) => {
                  const m = e.target.value as typeof widthMode;
                  setWidthMode(m);
                  if (m !== "set") setWidth(m === "increment" ? "0" : "100");
                  else {
                    const cells = doc?.grid?.glyphs.filter((g) => selection.includes(g.name)) ?? [];
                    setWidth(cells.length ? String(Math.max(...cells.map((g) => g.width))) : "");
                  }
                }}
              >
                <option value="set">Set to</option>
                <option value="increment">Add</option>
                <option value="scale">Scale by</option>
              </select>
            </label>
            <label className="field">
              <span>{widthMode === "set" ? "Width" : widthMode === "increment" ? "Units" : "Percent"}</span>
              <input className="num" value={width} onChange={(e) => setWidth(e.target.value)} inputMode="decimal" autoFocus />
            </label>
            <label className="field">
              <span>Outline</span>
              <select value={align} onChange={(e) => setAlign(e.target.value)}>
                <option value="center">Centered</option>
                <option value="keep">Keep the sidebearing ratio</option>
                <option value="left">Keep the left sidebearing</option>
                <option value="right">Keep the right sidebearing</option>
              </select>
            </label>
            {!count ? <p className="dock-hint dialog-warning">Select the glyphs in the grid first.</p> : null}
          </>
        ) : mode === "bearings" ? (
          <>
            <p>
              {bearingMode === "set"
                ? `Give ${scope} the same sidebearing. The left one moves the outline, the right one changes the width.`
                : bearingMode === "increment"
                  ? `Loosen ${scope} by the same amount; a negative number tightens them.`
                  : `Scale the sidebearings of ${scope}, each from its own.`}{" "}
              Empty glyphs stay as they are.
            </p>
            <label className="field">
              <span>Side</span>
              <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
                <option value="both">Both</option>
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="field">
              <span>Change</span>
              <select
                value={bearingMode}
                onChange={(e) => {
                  const m = e.target.value as Change;
                  setBearingMode(m);
                  setBearing(m === "increment" ? "0" : m === "scale" ? "100" : "");
                }}
              >
                <option value="set">Set to</option>
                <option value="increment">Add</option>
                <option value="scale">Scale by</option>
              </select>
            </label>
            <label className="field">
              <span>{bearingMode === "scale" ? "Percent" : "Units"}</span>
              <input className="num" value={bearing} onChange={(e) => setBearing(e.target.value)} inputMode="decimal" autoFocus />
            </label>
            {!count ? <p className="dock-hint dialog-warning">Select the glyphs in the grid first.</p> : null}
          </>
        ) : (
          <>
            <p>
              Straight sides of {scope} take the value of H (capitals) or n (lowercase), round sides the value of O or o. Diagonal and open sides
              stay as they are.
            </p>
            <div className="spacing-values">
              <span />
              <span>Straight (H, n)</span>
              <span>Round (O, o)</span>
              <span>Capitals</span>
              {num("upper", "straight", "H")}
              {num("upper", "round", "O")}
              <span>Lowercase</span>
              {num("lower", "straight", "n")}
              {num("lower", "round", "o")}
            </div>
            <p className={`dock-hint${error ? " dialog-warning" : ""}`}>
              {error ??
                (report
                  ? report.changes
                    ? `${report.changes} sidebearing${report.changes > 1 ? "s" : ""} change: ${report.sides.join(", ")}${report.changes > report.sides.length ? ", …" : ""}. ${report.skipped} side${report.skipped === 1 ? "" : "s"} left as they are.`
                    : `Nothing to change. ${report.skipped} side${report.skipped === 1 ? "" : "s"} left as they are.`
                  : "…")}
            </p>
          </>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button
            type="submit"
            className="default"
            disabled={mode === "width" ? !count || !width.trim() : mode === "bearings" ? !count || !bearing.trim() : !report?.changes || !!error}
          >
            {mode === "width" ? "Set width" : mode === "bearings" ? "Set sidebearings" : "Apply"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
