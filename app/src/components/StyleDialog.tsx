// Element → Style (M17.1): change weight, italic, oblique, condense/extend, change x-height and change glyph.
// Acts on the open glyph, else the selected glyphs, else every glyph, as one undo step.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine } from "../engine";
import { hintScope, hintTargets } from "../hints";
import { defaults, STYLES, toParams, type StyleKind, type StyleValues } from "../styleForm";
import { useApp } from "../store";

export const useStyleDialog = create<{ kind: StyleKind | null; show: (kind: StyleKind | null) => void }>((set) => ({
  kind: null,
  show: (kind) => set({ kind }),
}));

export default function StyleDialog() {
  const kind = useStyleDialog((s) => s.kind);
  const show = useStyleDialog((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const xHeight = useApp((s) => (s.activeId ? (s.docs[s.activeId]?.summary.xHeight ?? 0) : 0));
  const unitsPerEm = useApp((s) => (s.activeId ? (s.docs[s.activeId]?.summary.unitsPerEm ?? 1000) : 1000));
  const run = useApp((s) => s.run);
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<StyleValues>({});
  const [scope, setScope] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const spec = STYLES.find((s) => s.kind === kind) ?? null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (kind && !d.open) {
      setValues(defaults(kind, xHeight, unitsPerEm));
      setScope(hintScope());
      setNote(null);
      d.showModal();
    }
    if (!kind && d.open) d.close();
  }, [kind, xHeight, unitsPerEm]);

  const close = () => show(null);
  const { params, problem } = spec ? toParams(spec, values) : { params: {}, problem: null };

  const submit = async () => {
    if (!spec || !fontId || problem) return;
    const res = await run(spec.title, () => engine.style(fontId, spec.command, params, hintTargets()));
    if (!res) return;
    const app = useApp.getState();
    app.setHistory(fontId, res.history);
    if (res.glyphs.length) app.bumpRevisions(fontId, res.glyphs);
    const skipped = res.skipped ?? [];
    const count = res.changed ?? res.glyphs.length;
    const verb = res.created ? "Made" : "Changed";
    if (skipped.length || (res.created && !res.glyphs.length)) {
      const names = skipped.slice(0, 6).join(", ") + (skipped.length > 6 ? ` and ${skipped.length - 6} more` : "");
      setNote(
        `${verb} ${count} glyph${count === 1 ? "" : "s"}.` +
          (skipped.length ? ` FontForge could not make ${names}; they were left out.` : " Nothing new was made from these glyphs."),
      );
      return;
    }
    close();
  };

  return (
    <dialog ref={ref} className="dialog style-dialog" onClose={close} aria-labelledby="style-dialog-title">
      <h2 id="style-dialog-title">{spec?.title ?? "Style"}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">{spec?.note}</p>
        <div className="style-fields">
          {kind === "xheight" && (
            <div className="style-row">
              <span>Current x-height</span>
              <span className="style-unit">{xHeight} units</span>
            </div>
          )}
          {spec?.fields.map((f) =>
            f.kind === "bool" ? (
              <label className="style-row style-check" key={f.key} title={f.title}>
                <span />
                <span className="fi-checkbox">
                  <input type="checkbox" checked={!!values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })} />
                  {f.label}
                </span>
              </label>
            ) : (
              <div className="style-row" key={f.key} title={f.title}>
                <label htmlFor={`style-${f.key}`}>{f.label}</label>
                <div className="fi-input">
                  {f.kind === "choice" ? (
                    <select id={`style-${f.key}`} value={String(values[f.key] ?? "")} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                      {f.options!.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <input
                        id={`style-${f.key}`}
                        className="num"
                        inputMode="decimal"
                        value={String(values[f.key] ?? "")}
                        placeholder={f.optional}
                        onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      />
                      <span className="style-unit">{f.unit}</span>
                    </>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>{problem ?? note ?? `${spec?.makes ? "Makes copies of" : "Changes"} ${scope}. Undo reverts it in one step.`}</p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>{note ? "Close" : "Cancel"}</button>
          <button type="submit" className="default" disabled={!!problem}>{spec?.apply ?? "Apply"}</button>
        </div>
      </form>
    </dialog>
  );
}
