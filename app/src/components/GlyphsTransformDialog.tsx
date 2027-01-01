// Transform glyphs (M17.12): steps applied in order to whole glyphs (the grid selection, or the glyph being edited),
// around each glyph's origin or centre, with the width, kerning and background following when asked.
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine } from "../engine";
import { DEFAULT_OPTIONS, OPS, fieldsOf, newStep, toSteps, type Step, type StepOp, type TransformOptions } from "../glyphTransform";
import { useApp } from "../store";

export const useGlyphsTransform = create<{ names: string[] | null; open: (names: string[] | null) => void }>((set) => ({
  names: null,
  open: (names) => set({ names }),
}));

// The steps and options typed last time come back.
let lastSteps: Step[] = [newStep("scale")];
let lastOptions: TransformOptions = DEFAULT_OPTIONS;

export default function GlyphsTransformDialog() {
  const names = useGlyphsTransform((s) => s.names);
  const open = useGlyphsTransform((s) => s.open);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [steps, setSteps] = useState<Step[]>(lastSteps);
  const [opts, setOpts] = useState<TransformOptions>(lastOptions);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (names && !d.open) {
      setSteps(lastSteps);
      setOpts(lastOptions);
      d.showModal();
    }
    if (!names && d.open) d.close();
  }, [names]);

  if (!doc) return null;
  const { steps: out, problem } = toSteps(steps);
  const put = (i: number, s: Partial<Step>) => setSteps(steps.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const move = (i: number, by: number) => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setSteps(next);
  };
  const close = () => open(null);
  const submit = async () => {
    if (problem || !names?.length) return;
    lastSteps = steps;
    lastOptions = opts;
    const fontId = doc.summary.id;
    const r = await run("Transforming glyphs", () => engine.transformGlyphs(fontId, names, out, opts));
    if (r) setHistory(fontId, r.history);
    close();
  };
  const who = !names ? "" : names.length === 1 ? names[0] : `${names.length} glyphs`;
  const field = (i: number, key: "x" | "y" | "angle", label: string, unit: string) => (
    <label className="gt-field">
      <span>{label}</span>
      <input className="num" inputMode="decimal" value={steps[i][key]} onChange={(e) => put(i, { [key]: e.target.value })} onFocus={(e) => e.target.select()} />
      <span className="gt-unit">{unit}</span>
    </label>
  );

  return (
    <dialog ref={ref} className="dialog gt-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="gt-title">
      <h2 id="gt-title">Transform {who}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">Whole glyphs change: outline, components and anchors. The steps run from top to bottom.</p>
        <ol className="gt-steps">
          {steps.map((s, i) => {
            const f = fieldsOf(s.op);
            return (
              <li key={i}>
                <select aria-label={`Step ${i + 1}`} value={s.op} onChange={(e) => put(i, newStep(e.target.value as StepOp))}>
                  {OPS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
                </select>
                <span className="gt-values">
                  {f ? (
                    <>
                      {field(i, "x", f.x, f.unit)}
                      {field(i, "y", f.y, f.unit)}
                    </>
                  ) : s.op === "rotate" ? (
                    field(i, "angle", "Angle", "°")
                  ) : (
                    <select aria-label="Flip" value={s.axis} onChange={(e) => put(i, { axis: e.target.value as Step["axis"] })}>
                      <option value="horizontal">Left to right</option>
                      <option value="vertical">Upside down</option>
                    </select>
                  )}
                </span>
                <span className="gt-row-tools">
                  <button type="button" className="icon" title="Move up" aria-label="Move step up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
                  <button type="button" className="icon" title="Move down" aria-label="Move step down" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
                  <button type="button" className="icon" title="Remove step" aria-label="Remove step" onClick={() => setSteps(steps.filter((_, j) => j !== i))}><X size={14} /></button>
                </span>
              </li>
            );
          })}
        </ol>
        <button type="button" className="gt-add" onClick={() => setSteps([...steps, newStep("move")])}><Plus size={14} /> Add step</button>
        <label className="field">
          <span>Around</span>
          <select value={opts.origin} onChange={(e) => setOpts({ ...opts, origin: e.target.value as TransformOptions["origin"] })}>
            <option value="origin">Each glyph's origin (0, 0)</option>
            <option value="center">Each glyph's centre</option>
          </select>
        </label>
        <div className="gt-options">
          <label className="bar-check"><input type="checkbox" checked={opts.width} onChange={(e) => setOpts({ ...opts, width: e.target.checked })} />Transform the width too</label>
          <label className="bar-check"><input type="checkbox" checked={opts.kerning} onChange={(e) => setOpts({ ...opts, kerning: e.target.checked })} />Scale the kerning too</label>
          <label className="bar-check"><input type="checkbox" checked={opts.background} onChange={(e) => setOpts({ ...opts, background: e.target.checked })} />Transform the background layer too</label>
          <label className="bar-check"><input type="checkbox" checked={opts.round} onChange={(e) => setOpts({ ...opts, round: e.target.checked })} />Round to whole units</label>
        </div>
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Transform</button>
        </div>
      </form>
    </dialog>
  );
}
