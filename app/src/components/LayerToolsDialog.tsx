// Copy layer to layer and Compare layers (M18.6), for the open glyph, the glyphs picked in the grid, or all glyphs.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type LayerInfo } from "../engine";
import { useApp } from "../store";

type Mode = "copy" | "compare";
/** glyphs undefined: every glyph. */
export const useLayerTools = create<{ mode: Mode | null; glyphs?: string[]; open: (mode: Mode | null, glyphs?: string[]) => void }>((set) => ({
  mode: null,
  open: (mode, glyphs) => set({ mode, glyphs }),
}));

type Result = { differ: { glyph: string; why: string }[]; same: number; compared: number };
let last = { from: "Fore", to: "Back", how: "replace" as "replace" | "add", tolerance: "0" };

/** Clear background for these glyphs (undefined: all); the open glyph editor reloads if it shows one of them. */
export async function clearBackground(glyphs: string[] | undefined) {
  const { activeId, docs, run, setHistory, bumpRevisions } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (!doc) return;
  const fontId = doc.summary.id;
  const r = await run("Clear background", () => engine.clearLayer(fontId, "Back", glyphs));
  if (!r) return;
  setHistory(fontId, r.history);
  if (r.changed.length) bumpRevisions(fontId, r.changed);
  else useApp.setState({ error: "Clear background: the background layer is already empty." });
}

export default function LayerToolsDialog() {
  const mode = useLayerTools((s) => s.mode);
  const glyphs = useLayerTools((s) => s.glyphs);
  const open = useLayerTools((s) => s.open);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const run = useApp((s) => s.run);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [v, setV] = useState(last);
  const [result, setResult] = useState<Result | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const fontId = doc?.summary.id;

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

  useEffect(() => {
    if (!mode || !fontId) return;
    engine.layers(fontId).then(setLayers).catch(() => setLayers([]));
  }, [mode, fontId]);

  if (!doc || !fontId) return null;
  const close = () => open(null);
  const who = !glyphs ? "all glyphs" : glyphs.length === 1 ? glyphs[0] : `${glyphs.length} glyphs`;
  const tolerance = Number(v.tolerance);
  const problem = v.from === v.to ? "Pick two different layers." : mode === "compare" && !(tolerance >= 0) ? "The tolerance is a number of font units, 0 or more." : null;
  const submit = async () => {
    if (problem) return;
    last = v;
    if (mode === "copy") {
      const r = await run("Copying layer", () => engine.copyLayer(fontId, v.from, v.to, glyphs, v.how));
      if (!r) return;
      useApp.getState().setHistory(fontId, r.history);
      if (r.changed.length) useApp.getState().bumpRevisions(fontId, r.changed);
      else useApp.setState({ error: `Nothing to copy: ${v.from} is empty${glyphs ? " in " + who : ""}.` });
      close();
    } else {
      const r = await run("Comparing layers", () => engine.compareLayers(fontId, v.from, v.to, glyphs, tolerance));
      if (r) setResult(r);
    }
  };
  const go = (g: string) => {
    close();
    useApp.getState().openGlyph(g);
  };
  const select = () => {
    if (!result) return;
    const names = result.differ.map((d) => d.glyph);
    close();
    useApp.getState().setView("glyphs");
    useApp.getState().setGridSelection({ selection: names, primary: names[0], anchor: names[0] });
  };
  const layerSelect = (label: string, key: "from" | "to") => (
    <label className="field">
      <span>{label}</span>
      <select value={v[key]} onChange={(e) => { setV({ ...v, [key]: e.target.value }); setResult(null); }}>
        {layers.map((l) => <option key={l.name} value={l.name}>{l.name === "Fore" ? "Fore (foreground)" : l.name === "Back" ? "Back (background)" : l.name}</option>)}
      </select>
    </label>
  );

  return (
    <dialog ref={ref} className="dialog layer-tools-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="lt-title">
      <h2 id="lt-title">{mode === "copy" ? `Copy layer in ${who}` : `Compare layers in ${who}`}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {layerSelect(mode === "copy" ? "From" : "Compare", "from")}
        {layerSelect(mode === "copy" ? "To" : "With", "to")}
        {mode === "copy" ? (
          <label className="field">
            <span>What the target keeps</span>
            <select value={v.how} onChange={(e) => setV({ ...v, how: e.target.value as "replace" | "add" })}>
              <option value="replace">Nothing: replace its outline</option>
              <option value="add">Its outline: add to it</option>
            </select>
          </label>
        ) : (
          <label className="field">
            <span>Points may differ by (units)</span>
            <input className="num" inputMode="decimal" value={v.tolerance} onChange={(e) => { setV({ ...v, tolerance: e.target.value }); setResult(null); }} onFocus={(e) => e.target.select()} />
          </label>
        )}
        {result ? (
          result.differ.length ? (
            <>
              <p className="hint">{result.compared === 1 ? "The two layers differ." : `${result.differ.length} of ${result.compared} glyphs differ${result.same ? `; ${result.same} match` : ""}.`}</p>
              <ul className="lt-results">
                {result.differ.map((d) => (
                  <li key={d.glyph}><button type="button" className="link" onClick={() => go(d.glyph)}>{d.glyph}</button><span>{d.why}</span></li>
                ))}
              </ul>
            </>
          ) : (
            <p className="hint">{result.compared === 1 ? "The two layers match." : result.compared ? `The two layers match in all ${result.compared} glyphs that have an outline.` : "Both layers are empty here."}</p>
          )
        ) : null}
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          {result?.differ.length ? <button type="button" onClick={select}>Select in grid</button> : null}
          <button type="button" onClick={close}>{result ? "Close" : "Cancel"}</button>
          <button type="submit" className="default" disabled={!!problem}>{mode === "copy" ? "Copy" : "Compare"}</button>
        </div>
      </form>
    </dialog>
  );
}
