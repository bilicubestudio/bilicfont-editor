// Element > Merge fonts, Compare fonts and Interpolate fonts (M19.1): this font and another open font.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { openFont } from "../actions";
import { compareHeadline, fieldLabel, fontChoiceLabel, mergeMessage, parseAmount } from "../betweenFonts";
import { engine, type CompareResult } from "../engine";
import { useApp } from "../store";

type Mode = "merge" | "compare" | "interpolate";
/** fontId: the font the dialog was opened for (it stays the same when another font is opened from the dialog). */
export const useBetweenFonts = create<{ mode: Mode | null; fontId: string | null; open: (mode: Mode | null, fontId?: string | null) => void }>((set) => ({
  mode: null,
  fontId: null,
  open: (mode, fontId = null) => set({ mode, fontId }),
}));

const TITLES: Record<Mode, string> = { merge: "Merge fonts", compare: "Compare fonts", interpolate: "Interpolate fonts" };
let last = { replace: false, kerning: true, tolerance: "0.5", amount: "50", style: "" };

export default function BetweenFontsDialog() {
  const mode = useBetweenFonts((s) => s.mode);
  const fontId = useBetweenFonts((s) => s.fontId);
  const open = useBetweenFonts((s) => s.open);
  const docs = useApp((s) => s.docs);
  const order = useApp((s) => s.order);
  const run = useApp((s) => s.run);
  const [otherId, setOtherId] = useState<string>("");
  const [v, setV] = useState(last);
  const [result, setResult] = useState<CompareResult | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  const doc = fontId ? docs[fontId] : null;
  const all = order.map((id) => docs[id]?.summary).filter((s): s is NonNullable<typeof s> => !!s);
  const others = all.filter((s) => s.id !== fontId);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (mode && !d.open) {
      setV(last);
      setResult(null);
      d.showModal();
    }
    if (!mode && d.open) d.close();
  }, [mode]);

  // Keep a valid choice: the first other font, or none.
  useEffect(() => {
    if (!mode) return;
    if (!others.some((s) => s.id === otherId)) setOtherId(others[0]?.id ?? "");
  }, [mode, others.map((s) => s.id).join(","), otherId]);

  if (!mode || !doc || !fontId) return <dialog ref={ref} className="dialog" />;
  const close = () => open(null);
  const here = fontChoiceLabel(doc.summary, all);
  const amount = parseAmount(v.amount);
  const tolerance = Number(v.tolerance);
  const problem = !otherId
    ? "Open the other font first."
    : mode === "compare" && !(v.tolerance.trim() !== "" && tolerance >= 0) ? "The tolerance is a number of font units, 0 or more."
    : mode === "interpolate" ? amount.problem
    : null;

  const openOther = async () => {
    const before = new Set(useApp.getState().order);
    await openFont();
    const { order: now, setActive } = useApp.getState();
    const added = now.find((id) => !before.has(id));
    setActive(fontId); // the dialog works on the font it was opened for
    if (added) setOtherId(added);
    setResult(null);
  };

  const submit = async () => {
    if (problem) return;
    last = v;
    const { setHistory, setActive, addDoc } = useApp.getState();
    if (mode === "merge") {
      const r = await run("Merging fonts", () => engine.mergeFonts(fontId, otherId, v.replace, v.kerning));
      if (!r) return;
      setHistory(fontId, r.history);
      setActive(fontId);
      useApp.setState({ error: mergeMessage(r) });
      close();
    } else if (mode === "compare") {
      const r = await run("Comparing fonts", () => engine.compareFonts(fontId, otherId, tolerance));
      if (r) setResult(r);
    } else if (amount.amount !== null) {
      const a = amount.amount;
      const r = await run("Interpolating fonts", async () => {
        const out = await engine.interpolateFonts(fontId, otherId, a, v.style.trim() || undefined);
        await addDoc(out.font);
        return out;
      });
      if (!r) return;
      if (r.skipped.length) {
        const some = r.skipped.slice(0, 8).join(", ") + (r.skipped.length > 8 ? "…" : "");
        useApp.setState({ error: `Interpolate: ${r.skipped.length} glyph${r.skipped.length === 1 ? "" : "s"} did not match in both fonts and came from ${here} as they are: ${some}.` });
      }
      close();
    }
  };

  const showGlyphs = (names: string[]) => {
    if (!names.length) return;
    close();
    const { setActive, setView, setGridSelection } = useApp.getState();
    setActive(fontId);
    setView("glyphs");
    setGridSelection({ selection: names, primary: names[0], anchor: names[0] });
  };
  const goGlyph = (name: string) => {
    close();
    useApp.getState().setActive(fontId);
    useApp.getState().openGlyph(name);
  };
  const set = (patch: Partial<typeof v>) => {
    setV({ ...v, ...patch });
    setResult(null);
  };
  const otherLabel = others.find((s) => s.id === otherId);

  return (
    <dialog ref={ref} className="dialog between-fonts-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="bf-title">
      <h2 id="bf-title">{TITLES[mode]}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="field">
          <span>This font</span>
          <span className="bf-here">{here}</span>
        </div>
        <label className="field">
          <span>{mode === "merge" ? "Take glyphs from" : mode === "compare" ? "Compare with" : "Towards"}</span>
          <span className="bf-other">
            <select value={otherId} disabled={!others.length} onChange={(e) => { setOtherId(e.target.value); setResult(null); }}>
              {others.length ? others.map((s) => <option key={s.id} value={s.id}>{fontChoiceLabel(s, all)}</option>) : <option value="">No other font is open</option>}
            </select>
            <button type="button" onClick={openOther}>Open font…</button>
          </span>
        </label>

        {mode === "merge" && (
          <>
            <label className="field">
              <span>Glyphs</span>
              <select value={v.replace ? "replace" : "missing"} onChange={(e) => set({ replace: e.target.value === "replace" })}>
                <option value="missing">Only those this font does not have</option>
                <option value="replace">All, replacing those with the same name</option>
              </select>
            </label>
            <label className="fi-checkbox bf-check">
              <input type="checkbox" checked={v.kerning} onChange={(e) => set({ kerning: e.target.checked })} /> Bring their kerning
            </label>
            <p className="hint">Components bring their base glyphs, and a different units per em is scaled. One undo step.</p>
          </>
        )}

        {mode === "compare" && (
          <label className="field">
            <span>Points may differ by (units)</span>
            <input className="num" inputMode="decimal" value={v.tolerance} onChange={(e) => set({ tolerance: e.target.value })} onFocus={(e) => e.target.select()} />
          </label>
        )}

        {mode === "interpolate" && (
          <>
            <label className="field">
              <span>Amount (%)</span>
              <input className="num" inputMode="decimal" value={v.amount} onChange={(e) => set({ amount: e.target.value })} onFocus={(e) => e.target.select()} />
            </label>
            <label className="field">
              <span>Style name</span>
              <input value={v.style} placeholder={amount.amount !== null ? `Interpolated ${Math.round(amount.amount * 100)}%` : ""} onChange={(e) => set({ style: e.target.value })} />
            </label>
            <p className="hint">
              0% is {here}, 100% is {otherLabel ? fontChoiceLabel(otherLabel, all) : "the other font"}; below 0 or above 100 goes beyond them. Glyphs
              that do not match in both fonts come from this font as they are. The new font opens unsaved.
            </p>
          </>
        )}

        {result && (
          <div className="bf-results">
            <p className="hint">{compareHeadline(result)}{result.scaled ? " The other font was scaled to this font's units per em." : ""}</p>
            {result.info.length > 0 && (
              <section>
                <h3>Font info</h3>
                <table className="bf-table">
                  <thead><tr><th /><th>Here</th><th>Other font</th></tr></thead>
                  <tbody>
                    {result.info.map((i) => <tr key={i.field}><td>{fieldLabel(i.field)}</td><td>{String(i.here)}</td><td>{String(i.there)}</td></tr>)}
                  </tbody>
                </table>
              </section>
            )}
            {result.differ.length > 0 && (
              <section>
                <h3>Glyphs that differ ({result.counts.differ})</h3>
                <ul className="lt-results">
                  {result.differ.map((d) => (
                    <li key={d.name}><button type="button" className="link" onClick={() => goGlyph(d.name)}>{d.name}</button><span>{d.what.join("; ")}</span></li>
                  ))}
                </ul>
              </section>
            )}
            {(result.onlyHere.length > 0 || result.onlyThere.length > 0) && (
              <section>
                <h3>Glyphs in one font only</h3>
                {result.onlyHere.length > 0 && <p className="bf-names"><strong>Only here ({result.counts.onlyHere}):</strong> {result.onlyHere.join(" ")}</p>}
                {result.onlyThere.length > 0 && <p className="bf-names"><strong>Only in the other ({result.counts.onlyThere}):</strong> {result.onlyThere.join(" ")}</p>}
              </section>
            )}
            {result.kerning && result.kerning.counts.onlyHere + result.kerning.counts.onlyThere + result.kerning.counts.differ > 0 && (
              <section>
                <h3>Kerning</h3>
                <table className="bf-table">
                  <thead><tr><th>Pair</th><th>Here</th><th>Other font</th></tr></thead>
                  <tbody>
                    {result.kerning.differ.map((p) => <tr key={`d${p.left} ${p.right}`}><td>{p.left} {p.right}</td><td>{p.here}</td><td>{p.there}</td></tr>)}
                    {result.kerning.onlyHere.map((p) => <tr key={`h${p.left} ${p.right}`}><td>{p.left} {p.right}</td><td>{p.here}</td><td>none</td></tr>)}
                    {result.kerning.onlyThere.map((p) => <tr key={`t${p.left} ${p.right}`}><td>{p.left} {p.right}</td><td>none</td><td>{p.there}</td></tr>)}
                  </tbody>
                </table>
              </section>
            )}
          </div>
        )}

        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          {result && (result.differ.length > 0 || result.onlyHere.length > 0) ? (
            <button type="button" onClick={() => showGlyphs([...result.differ.map((d) => d.name), ...result.onlyHere])}>Select in grid</button>
          ) : null}
          <button type="button" onClick={close}>{result ? "Close" : "Cancel"}</button>
          <button type="submit" className="default" disabled={!!problem}>{mode === "merge" ? "Merge" : mode === "compare" ? "Compare" : "Interpolate"}</button>
        </div>
      </form>
    </dialog>
  );
}
