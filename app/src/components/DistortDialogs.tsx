// Element > Transformations > Non-linear transform / Perspective, and Element > Insert text outlines (M19.4).
// Each dialog asks the engine for a dry run as the values change and draws the first glyphs before (light) and
// after (dark), so a formula can be tried out before anything changes.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { fontChoiceLabel } from "../betweenFonts";
import { componentsNote, fontLabel, formulaPresets, matchFonts, missingNote, outlineBox, parseNum, perspectiveProblem } from "../distort";
import { engine, type Contour, type DistortResult, type SystemFont } from "../engine";
import { contoursPathD } from "../previewStrip";
import { useApp } from "../store";

export type DistortMode = "nonlinear" | "perspective";

export const useDistortDialog = create<{ mode: DistortMode; names: string[] | null; open: (mode: DistortMode, names: string[] | null) => void }>((set) => ({
  mode: "nonlinear",
  names: null,
  open: (mode, names) => set({ mode, names }),
}));

export const useInsertTextDialog = create<{ glyph: string | null; open: (glyph: string | null) => void }>((set) => ({
  glyph: null,
  open: (glyph) => set({ glyph }),
}));

function useModal(open: boolean, onOpen: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      onOpen();
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

const message = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  return m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? "" : ".");
};

/** Runs a dry run a moment after the inputs stop changing; keeps only the newest answer. */
function useDryRun<T>(key: string | null, runIt: () => Promise<T>) {
  const [state, setState] = useState<{ result: T | null; problem: string | null; busy: boolean }>({ result: null, problem: null, busy: false });
  const turn = useRef(0);
  useEffect(() => {
    if (key === null) {
      setState({ result: null, problem: null, busy: false });
      return;
    }
    const mine = ++turn.current;
    setState((s) => ({ ...s, busy: true }));
    const t = setTimeout(() => {
      runIt().then(
        (result) => mine === turn.current && setState({ result, problem: null, busy: false }),
        (e) => mine === turn.current && setState({ result: null, problem: message(e), busy: false }),
      );
    }, 350);
    return () => clearTimeout(t);
  }, [key]);
  return state;
}

/** Outlines in font units, y up: the ones in `faint` drawn light behind the others. */
function OutlinePreview({ faint, solid, width, label }: { faint: Contour[]; solid: Contour[]; width: number; label: string }) {
  const b = outlineBox([faint, solid], width);
  if (!b) return <div className="distort-preview empty" aria-label={label}>Nothing to show</div>;
  return (
    <svg className="distort-preview" viewBox={`${b.x} ${-b.y - b.h} ${b.w} ${b.h}`} role="img" aria-label={label}>
      <g transform="scale(1 -1)">
        <line className="dp-base" x1={b.x} x2={b.x + b.w} y1={0} y2={0} />
        {width > 0 ? <line className="dp-base" x1={width} x2={width} y1={b.y} y2={b.y + b.h} /> : null}
        <line className="dp-base" x1={0} x2={0} y1={b.y} y2={b.y + b.h} />
        <path className="dp-faint" d={contoursPathD(faint)} />
        <path className="dp-solid" d={contoursPathD(solid)} />
      </g>
    </svg>
  );
}

let lastFormula = { x: "x + y/5", y: "y" };
let lastPerspective = { tilt: "30", turn: "0", distance: "", origin: "center" as "center" | "baseline" };
let lastOptions = { background: false, round: true };

export function DistortDialog() {
  const { mode, names } = useDistortDialog();
  const close = () => useDistortDialog.getState().open(mode, null);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const em = doc?.summary.unitsPerEm ?? 1000;
  const [formula, setFormula] = useState(lastFormula);
  const [persp, setPersp] = useState(lastPerspective);
  const [opts, setOpts] = useState(lastOptions);
  const ref = useModal(!!names, () => {
    setFormula(lastFormula);
    setPersp({ ...lastPerspective, distance: lastPerspective.distance || String(em * 2) });
    setOpts(lastOptions);
  });
  const fontId = doc?.summary.id ?? "";
  const inputProblem =
    mode === "nonlinear"
      ? !formula.x.trim() || !formula.y.trim() ? "Both formulas are needed: x or y alone leaves that direction as it is." : null
      : perspectiveProblem(persp, em);
  const request = () =>
    mode === "nonlinear"
      ? { x: formula.x, y: formula.y, ...opts }
      : { tilt: parseNum(persp.tilt) ?? 0, turn: parseNum(persp.turn) ?? 0, distance: parseNum(persp.distance) ?? undefined, origin: persp.origin, ...opts };
  const call = (dryRun: boolean): Promise<DistortResult> =>
    mode === "nonlinear"
      ? engine.nonlinear(fontId, names ?? [], { ...(request() as { x: string; y: string; background: boolean; round: boolean }), dryRun })
      : engine.perspective(fontId, names ?? [], { ...(request() as { tilt: number; turn: number; distance?: number; origin: "center" | "baseline"; background: boolean; round: boolean }), dryRun });
  const key = names && doc && !inputProblem ? JSON.stringify([mode, fontId, names, request()]) : null;
  const dry = useDryRun(key, () => call(true));
  if (!names || !doc) return <dialog ref={ref} className="dialog" />;

  const problem = inputProblem ?? dry.problem;
  const who = names.length === 1 ? names[0] : `${names.length} glyphs`;
  const title = mode === "nonlinear" ? `Non-linear transform ${who}` : `Perspective ${who}`;
  const submit = async () => {
    if (problem) return;
    if (mode === "nonlinear") lastFormula = formula;
    else lastPerspective = persp;
    lastOptions = opts;
    const r = await run(mode === "nonlinear" ? "Transforming glyphs" : "Putting glyphs in perspective", () => call(false));
    if (r?.history) setHistory(fontId, r.history);
    // The app's own edits reach an open glyph editor only through its revision.
    if (r) useApp.getState().bumpRevisions(fontId, names);
    if (r) close();
  };
  const field = (label: string, value: string, set: (v: string) => void, unit: string) => (
    <label className="distort-num">
      <span>{label}</span>
      <input className="num" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} />
      <span className="gt-unit">{unit}</span>
    </label>
  );

  return (
    <dialog ref={ref} className="dialog distort-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="distort-title">
      <h2 id="distort-title">{title}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="distort-body">
          <div className="distort-fields">
            {mode === "nonlinear" ? (
              <>
                <p className="hint">Every point moves to the position the formulas give, worked out from its own x and y in font units. Curves are refitted.</p>
                <label className="field distort-formula">
                  <span>x becomes</span>
                  <input spellCheck={false} value={formula.x} onChange={(e) => setFormula({ ...formula, x: e.target.value })} />
                </label>
                <label className="field distort-formula">
                  <span>y becomes</span>
                  <input spellCheck={false} value={formula.y} onChange={(e) => setFormula({ ...formula, y: e.target.value })} />
                </label>
                <div className="distort-presets">
                  <span>Try</span>
                  {formulaPresets(em).map((p) => (
                    <button type="button" key={p.label} onClick={() => setFormula({ x: p.x, y: p.y })}>{p.label}</button>
                  ))}
                </div>
                <p className="hint small">Use + − * / ^ (power), brackets, and sin cos tan log exp sqrt abs floor ceil rint. Angles are in radians.</p>
              </>
            ) : (
              <>
                <p className="hint">The glyphs lean back or turn as if seen from a viewer standing at a distance. Nearer is stronger.</p>
                {field("Tilt", persp.tilt, (v) => setPersp({ ...persp, tilt: v }), "° the top goes back")}
                {field("Turn", persp.turn, (v) => setPersp({ ...persp, turn: v }), "° the right side goes back")}
                {field("Distance", persp.distance, (v) => setPersp({ ...persp, distance: v }), "units")}
                <label className="field">
                  <span>Around</span>
                  <select value={persp.origin} onChange={(e) => setPersp({ ...persp, origin: e.target.value as "center" | "baseline" })}>
                    <option value="center">Each glyph's centre</option>
                    <option value="baseline">Each glyph's middle on the baseline</option>
                  </select>
                </label>
              </>
            )}
            <div className="gt-options">
              <label className="bar-check"><input type="checkbox" checked={opts.background} onChange={(e) => setOpts({ ...opts, background: e.target.checked })} />Change the background layer too</label>
              <label className="bar-check"><input type="checkbox" checked={opts.round} onChange={(e) => setOpts({ ...opts, round: e.target.checked })} />Round to whole units</label>
            </div>
          </div>
          <div className="distort-previews">
            {(dry.result?.preview ?? []).slice(0, 1).map((p) => (
              <OutlinePreview key={p.name} faint={p.before} solid={p.after} width={p.width} label={`${p.name} before and after`} />
            ))}
            {!dry.result?.preview.length ? <div className="distort-preview empty">{dry.busy ? "Working…" : problem ? "No preview" : "Nothing to show"}</div> : null}
            <span className="distort-caption">{dry.result?.preview[0] ? `${dry.result.preview[0].name}: before light, after dark` : " "}</span>
          </div>
        </div>
        {componentsNote(dry.result) ? <p className="hint small">{componentsNote(dry.result)}</p> : null}
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>{mode === "nonlinear" ? "Transform" : "Apply"}</button>
        </div>
      </form>
    </dialog>
  );
}

let lastText = { text: "Aa", size: "", x: "0", y: "0", tracking: "0", kerning: true, replace: false, width: "keep" as "keep" | "fit", source: "" };
let systemFonts: SystemFont[] | null = null;

const sourceKey = (f: SystemFont) => `file:${f.path}|${f.index ?? ""}`;

export function InsertTextDialog() {
  const glyph = useInsertTextDialog((s) => s.glyph);
  const close = () => useInsertTextDialog.getState().open(null);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const docs = useApp((s) => s.docs);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const em = doc?.summary.unitsPerEm ?? 1000;
  const [v, setV] = useState(lastText);
  const [fonts, setFonts] = useState<SystemFont[]>(systemFonts ?? []);
  const [query, setQuery] = useState("");
  const ref = useModal(!!glyph, () => {
    setV({ ...lastText, size: lastText.size || String(em) });
    setQuery("");
    if (!systemFonts)
      engine.systemFonts().then((r) => {
        systemFonts = r.fonts;
        setFonts(r.fonts);
      }, () => setFonts([]));
  });
  const fontId = doc?.summary.id ?? "";
  const others = Object.values(docs).filter((d) => d.summary.id !== fontId);
  const shown = matchFonts(fonts, query);
  // The chosen source, or the first installed font that matches when nothing is chosen yet.
  const chosen = v.source || (shown[0] ? sourceKey(shown[0]) : others[0] ? `open:${others[0].summary.id}` : "");
  const source = chosen.startsWith("open:")
    ? { fontId: chosen.slice(5) }
    : (() => {
        const f = fonts.find((x) => sourceKey(x) === chosen);
        return f ? { path: f.path, index: f.index } : null;
      })();
  const nums = { size: parseNum(v.size), x: parseNum(v.x), y: parseNum(v.y), tracking: parseNum(v.tracking) };
  const inputProblem =
    !v.text.trim() ? "Type the text to set." :
    v.text.length > 500 ? "The text is at most 500 characters." :
    !source ? "Choose the font to set the text in." :
    nums.size === null || nums.size <= 0 ? "The size is a number of units above 0." :
    nums.x === null || nums.y === null || nums.tracking === null ? "Position and tracking are numbers of units." : null;
  const options = () => ({
    text: v.text, source: source!, size: nums.size!, x: nums.x!, y: nums.y!, tracking: nums.tracking!,
    kerning: v.kerning, replace: v.replace, width: v.width,
  });
  const key = glyph && doc && !inputProblem ? JSON.stringify([fontId, glyph, options()]) : null;
  const dry = useDryRun(key, () => engine.insertText(fontId, glyph!, { ...options(), dryRun: true }));
  const [current, setCurrent] = useState<{ contours: Contour[]; width: number } | null>(null);
  useEffect(() => {
    if (!glyph || !fontId) return setCurrent(null);
    engine.glyph(fontId, glyph).then((g) => setCurrent({ contours: g.contours, width: g.width }), () => setCurrent(null));
  }, [glyph, fontId]);
  if (!glyph || !doc) return <dialog ref={ref} className="dialog" />;

  const problem = inputProblem ?? dry.problem;
  const submit = async () => {
    if (problem) return;
    lastText = { ...v, source: chosen };
    const r = await run("Setting the text", () => engine.insertText(fontId, glyph, { ...options(), dryRun: false }));
    if (r?.history) setHistory(fontId, r.history);
    if (r) useApp.getState().bumpRevisions(fontId, [glyph]);  // an open editor of this glyph reads it again
    if (r) close();
  };
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  const num = (label: string, key: "size" | "x" | "y" | "tracking", unit: string) => (
    <label className="distort-num">
      <span>{label}</span>
      <input className="num" inputMode="decimal" value={v[key]} onChange={(e) => set({ [key]: e.target.value })} onFocus={(e) => e.target.select()} />
      <span className="gt-unit">{unit}</span>
    </label>
  );
  const width = v.width === "fit" && dry.result ? dry.result.width : current?.width ?? 0;

  return (
    <dialog ref={ref} className="dialog distort-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="it-title">
      <h2 id="it-title">Insert text outlines in {glyph}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="distort-body">
          <div className="distort-fields">
            <label className="field">
              <span>Text</span>
              <textarea className="it-text" rows={2} value={v.text} onChange={(e) => set({ text: e.target.value })} />
            </label>
            <label className="field">
              <span>Font</span>
              <input type="search" placeholder="Find an installed font" value={query} onChange={(e) => { setQuery(e.target.value); set({ source: "" }); }} />
            </label>
            <select className="it-fonts" size={6} aria-label="Font to set the text in" value={chosen} onChange={(e) => set({ source: e.target.value })}>
              {others.length ? (
                <optgroup label="Open fonts">
                  {others.map((d) => <option key={d.summary.id} value={`open:${d.summary.id}`}>{fontChoiceLabel(d.summary, Object.values(docs).map((x) => x.summary))}</option>)}
                </optgroup>
              ) : null}
              <optgroup label={fonts.length ? "Installed fonts" : "Reading the installed fonts…"}>
                {shown.map((f) => <option key={sourceKey(f)} value={sourceKey(f)}>{fontLabel(f)}</option>)}
              </optgroup>
            </select>
            <div className="distort-row">
              {num("Size", "size", "units")}
              {num("Tracking", "tracking", "units")}
            </div>
            <div className="distort-row">
              {num("Start x", "x", "")}
              {num("Baseline y", "y", "")}
            </div>
            <div className="gt-options">
              <label className="bar-check"><input type="checkbox" checked={v.kerning} onChange={(e) => set({ kerning: e.target.checked })} />Use the font's kerning</label>
              <label className="bar-check"><input type="checkbox" checked={v.replace} onChange={(e) => set({ replace: e.target.checked })} />Replace the glyph's outline</label>
              <label className="bar-check"><input type="checkbox" checked={v.width === "fit"} onChange={(e) => set({ width: e.target.checked ? "fit" : "keep" })} />Fit the width to the text</label>
            </div>
          </div>
          <div className="distort-previews">
            {dry.result ? (
              <OutlinePreview faint={v.replace ? [] : current?.contours ?? []} solid={dry.result.preview} width={width} label={`${glyph} with the text`} />
            ) : (
              <div className="distort-preview empty">{dry.busy ? "Working…" : "No preview"}</div>
            )}
            <span className="distort-caption">{dry.result ? (v.replace ? "The new outline" : "Light: the glyph now, dark: the text") : " "}</span>
          </div>
        </div>
        {dry.result && missingNote(dry.result.missing) ? <p className="hint small">{missingNote(dry.result.missing)}</p> : null}
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Insert</button>
        </div>
      </form>
    </dialog>
  );
}
