import { useEffect, useRef, useState } from "react";
import { engine, EngineError, type Contour, type ShapeMatch } from "../engine";
import { useFindReplace } from "../findReplace";
import { useApp } from "../store";

type Source = "picked" | "glyph";

/**
 * Edit → Find / Replace: look for a shape (contours picked in the editor, or a glyph's whole outline) in every glyph,
 * select the glyphs that have it, or swap it for another glyph's outline, or take it away.
 */
export default function FindReplaceDialog() {
  const { open, picked, close } = useFindReplace();
  const fontId = useApp((s) => s.activeId);
  const glyphs = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid?.glyphs : undefined));
  const selection = useApp((s) => s.selection);
  const editing = useApp((s) => (s.activeId ? s.docs[s.activeId]?.editing : null));
  const ref = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<Source>("glyph");
  const [findGlyph, setFindGlyph] = useState("");
  const [deleteIt, setDeleteIt] = useState(false);
  const [withGlyph, setWithGlyph] = useState("");
  const [tolerance, setTolerance] = useState("1");
  const [flips, setFlips] = useState(false);
  const [rotate, setRotate] = useState(false);
  const [scale, setScale] = useState(false);
  const [onlySelected, setOnlySelected] = useState(false);
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setSource(picked ? "picked" : "glyph");
      if (!picked && editing) setFindGlyph(editing);
      setNote(null);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const names = new Set((glyphs ?? []).map((g) => g.name));
  const several = !editing && selection.length > 1;
  const tol = Number(tolerance);
  const problem =
    source === "picked" && !picked?.contours.length
      ? "Pick contours in the glyph editor first, or find a glyph's outline."
      : source === "glyph" && !names.has(findGlyph.trim())
        ? "Type the name of the glyph whose outline to find."
        : !(tol >= 0 && tol <= 100)
          ? "Tolerance is a number of font units from 0 to 100."
          : null;
  const replaceProblem = !deleteIt && !names.has(withGlyph.trim()) ? "Type the name of the glyph whose outline goes in, or pick Nothing." : null;

  const outline = async (name: string): Promise<Contour[]> => (await engine.glyph(fontId!, name)).contours;
  const pattern = async () => (source === "picked" ? picked!.contours : outline(findGlyph.trim()));
  const opts = (): ShapeMatch => ({ tolerance: tol, flips, rotate, scale, ...(several && onlySelected ? { names: selection } : {}) });
  const list = (gs: string[]) => (gs.length === 1 ? gs[0] : `${gs.length} glyphs: ${gs.slice(0, 10).join(", ")}${gs.length > 10 ? ", …" : ""}`);

  const attempt = async (task: () => Promise<void>) => {
    if (!fontId || busy) return;
    setBusy(true);
    setNote(null);
    try {
      await task();
    } catch (err) {
      setNote({ text: err instanceof EngineError || err instanceof Error ? err.message : String(err), warn: true });
    } finally {
      setBusy(false);
    }
  };

  const find = () =>
    attempt(async () => {
      const res = await engine.findShape(fontId!, await pattern(), opts());
      const times = res.matches.reduce((n, m) => n + m.count, 0);
      if (!res.glyphs.length) return setNote({ text: "No glyph has this shape.", warn: false });
      if (!editing) useApp.getState().setGridSelection({ selection: res.glyphs, primary: res.glyphs[0], anchor: res.glyphs[0] });
      setNote({ text: `Found ${times === 1 ? "once" : `${times} times`}, in ${list(res.glyphs)}.${editing ? "" : " They are selected in the grid."}`, warn: false });
    });

  const replace = () =>
    attempt(async () => {
      const replacement = deleteIt ? [] : await outline(withGlyph.trim());
      const res = await engine.replaceShapes(fontId!, await pattern(), replacement, opts());
      if (!res.glyphs.length) return setNote({ text: "No glyph has this shape, so nothing changed.", warn: false });
      const { setHistory, bumpRevisions } = useApp.getState();
      setHistory(fontId!, res.history);
      bumpRevisions(fontId!, res.glyphs);
      setNote({ text: `${deleteIt ? "Deleted" : "Replaced"} ${res.replaced === 1 ? "once" : `${res.replaced} times`}, in ${list(res.glyphs)}. Undo takes it back.`, warn: false });
    });

  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label className="bar-check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} /> {label}
    </label>
  );

  return (
    <dialog ref={ref} className="dialog find-dialog" onClose={close} aria-labelledby="find-dialog-title">
      <h2 id="find-dialog-title">Find / replace shapes</h2>
      <datalist id="find-glyph-names">
        {(glyphs ?? []).slice(0, 3000).map((g) => <option key={g.name} value={g.name} />)}
      </datalist>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); find(); }}>
        <fieldset className="find-group">
          <legend>Find</legend>
          <label className="bar-check">
            <input type="radio" checked={source === "picked"} disabled={!picked} onChange={() => setSource("picked")} />{" "}
            {picked ? `The ${picked.contours.length === 1 ? "contour" : `${picked.contours.length} contours`} picked in ${picked.glyph}` : "Contours picked in the editor"}
          </label>
          <label className="bar-check find-row">
            <input type="radio" checked={source === "glyph"} onChange={() => setSource("glyph")} /> The outline of glyph
            <input list="find-glyph-names" value={findGlyph} spellCheck={false} onFocus={() => setSource("glyph")} onChange={(e) => setFindGlyph(e.target.value)} />
          </label>
        </fieldset>
        <fieldset className="find-group">
          <legend>Replace with</legend>
          <label className="bar-check find-row">
            <input type="radio" checked={!deleteIt} onChange={() => setDeleteIt(false)} /> The outline of glyph
            <input list="find-glyph-names" value={withGlyph} spellCheck={false} onFocus={() => setDeleteIt(false)} onChange={(e) => setWithGlyph(e.target.value)} />
          </label>
          <label className="bar-check">
            <input type="radio" checked={deleteIt} onChange={() => setDeleteIt(true)} /> Nothing: delete the shape
          </label>
        </fieldset>
        <div className="find-options">
          <label className="bar-check find-row">
            Tolerance
            <input type="number" min={0} max={100} step="any" value={tolerance} onChange={(e) => setTolerance(e.target.value)} /> units
          </label>
          {check("Mirrored", flips, setFlips)}
          {check("Rotated", rotate, setRotate)}
          {check("Scaled", scale, setScale)}
          {several ? check(`Only in the ${selection.length} selected glyphs`, onlySelected, setOnlySelected) : null}
        </div>
        <p className={`dock-hint${note?.warn || problem ? " dialog-warning" : ""}`}>
          {problem ??
            note?.text ??
            "The replacement goes where the shape was found, placed the way it sits next to the shape in their glyphs. Only outlines are compared, not components."}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Close</button>
          <button type="button" disabled={!!problem || !!replaceProblem || busy} title={replaceProblem ?? undefined} onClick={replace}>
            {deleteIt ? "Delete all" : "Replace all"}
          </button>
          <button type="submit" className="default" disabled={!!problem || busy}>Find</button>
        </div>
      </form>
    </dialog>
  );
}
