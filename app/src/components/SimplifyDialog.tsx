// Simplify more (M18.5): Simplify with its choices, for the open glyph (picked contours, or all) or for the glyphs
// picked in the grid. The choices made last time come back.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { sendEditorCommand } from "../editorBus";
import { engine, type PathOpOptions } from "../engine";
import { useApp } from "../store";

/** null: closed; "editor": the open glyph; a list: those glyphs in the grid. */
export const useSimplifyDialog = create<{ target: "editor" | string[] | null; open: (t: "editor" | string[] | null) => void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
}));

const FLAGS: { flag: string; label: string }[] = [
  { flag: "ignoreslopes", label: "Let smooth points change their angle" },
  { flag: "ignoreextrema", label: "Let extrema points go" },
  { flag: "smoothcurves", label: "Make nearly smooth points smooth" },
  { flag: "choosehv", label: "Snap nearly level or upright handles" },
  { flag: "forcelines", label: "Make nearly straight curves straight" },
  { flag: "nearlyhvlines", label: "Make nearly level or upright lines exact" },
  { flag: "mergelines", label: "Merge lines that run on in the same direction" },
  { flag: "setstarttoextremum", label: "Start each contour at an extremum" },
  { flag: "removesingletonpoints", label: "Remove contours of a single point" },
];

let last = { error: "1", lineLengthMax: "0", flags: [] as string[] };

export default function SimplifyDialog() {
  const target = useSimplifyDialog((s) => s.target);
  const open = useSimplifyDialog((s) => s.open);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [v, setV] = useState(last);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (target && !d.open) {
      setV(last);
      d.showModal();
    }
    if (!target && d.open) d.close();
  }, [target]);

  if (!doc) return null;
  const error = Number(v.error), lineLengthMax = Number(v.lineLengthMax || "0");
  const problem = !(error >= 0) || v.error.trim() === "" ? "Give how far the outline may move, in font units (0 or more)."
    : !(lineLengthMax >= 0) ? "The longest line to merge is a length of 0 or more." : null;
  const close = () => open(null);
  const submit = async () => {
    if (problem || !target) return;
    last = v;
    const options: PathOpOptions = { error, flags: v.flags, ...(lineLengthMax ? { lineLengthMax } : {}) };
    if (target === "editor") sendEditorCommand({ kind: "pathOp", op: "simplify", options });
    else {
      const fontId = doc.summary.id;
      const r = await run("Simplifying", () => engine.glyphsPathOp(fontId, target, "simplify", options));
      if (r) setHistory(fontId, r.history);
    }
    close();
  };
  const who = target === "editor" ? doc.editing ?? "" : !target ? "" : target.length === 1 ? target[0] : `${target.length} glyphs`;
  const toggle = (flag: string, on: boolean) => setV({ ...v, flags: on ? [...v.flags, flag] : v.flags.filter((f) => f !== flag) });

  return (
    <dialog ref={ref} className="dialog simplify-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="simplify-title">
      <h2 id="simplify-title">Simplify {who}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">Points that the outline can do without are taken out, as long as it moves no further than this.</p>
        <label className="field">
          <span>Most the outline may move</span>
          <input className="num" inputMode="decimal" value={v.error} onChange={(e) => setV({ ...v, error: e.target.value })} onFocus={(e) => e.target.select()} autoFocus />
        </label>
        <div className="gt-options">
          {FLAGS.map((f) => (
            <label key={f.flag} className="bar-check">
              <input type="checkbox" checked={v.flags.includes(f.flag)} onChange={(e) => toggle(f.flag, e.target.checked)} />
              {f.label}
            </label>
          ))}
        </div>
        {v.flags.includes("mergelines") ? (
          <label className="field">
            <span>Longest line to merge (0: any)</span>
            <input className="num" inputMode="decimal" value={v.lineLengthMax} onChange={(e) => setV({ ...v, lineLengthMax: e.target.value })} onFocus={(e) => e.target.select()} />
          </label>
        ) : null}
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Simplify</button>
        </div>
      </form>
    </dialog>
  );
}
