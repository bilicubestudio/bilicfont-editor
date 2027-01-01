// Metrics → Vertical metrics (M20.5): what vertical text (Japanese, Chinese, Mongolian columns) needs.
//   Advances   vertical metrics on or off, the line gap between columns, and the vertical advance of the chosen or
//              all glyphs (set, add or scale). Applied with Save, as one undo step.
//   Kerning    vertical kerning pairs (a glyph and the one below it), class tables, a copy of the horizontal
//              kerning, or none. Each of these applies at once as its own undo step.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type History, type VKerning, type VMetrics } from "../engine";
import { formatClassLines, gridFromFlat, gridNumbers, parseClassLines, resizeGrid } from "../editor/vertical";
import { useApp } from "../store";

export const useVertical = create<{ open: boolean; targets: string[]; show: (open: boolean, targets?: string[]) => void }>((set) => ({
  open: false,
  targets: [],
  show: (open, targets = []) => set({ open, targets }),
}));

type Tab = "advance" | "kern";
type Mode = "set" | "add" | "scale";
interface TableDraft { subtable?: string; top: string; bottom: string; grid: string[][] }

const tableDraft = (t: VKerning["classes"][number]): TableDraft => {
  const top = t.left.slice(1);
  const bottom = t.right.slice(1);
  return { subtable: t.subtable, top: formatClassLines(top), bottom: formatClassLines(bottom), grid: gridFromFlat(t.offsets, top.length, bottom.length) };
};

export default function VerticalDialog() {
  const open = useVertical((s) => s.open);
  const targets = useVertical((s) => s.targets);
  const show = useVertical((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("advance");
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<VMetrics | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [lineGap, setLineGap] = useState("0");
  const [scope, setScope] = useState<"chosen" | "all">("chosen");
  const [mode, setMode] = useState<Mode>("set");
  const [value, setValue] = useState("");
  const [kern, setKern] = useState<VKerning | null>(null);
  const [pair, setPair] = useState({ top: "", bottom: "", value: "" });
  const [copyMode, setCopyMode] = useState<"variants" | "same">("variants");
  const [tables, setTables] = useState<TableDraft[]>([]);
  // The font's change count: a change made while the dialog is open (a slow undo finishing, for one) reloads it.
  const changes = useApp((s) => (fontId ? (s.docs[fontId]?.changes ?? 0) : 0));
  /** What the fields showed after the last load, so a reload updates only the ones not typed in since. */
  const loaded = useRef<{ enabled: boolean; lineGap: string; value: string } | null>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (!open) {
      if (dlg.open) dlg.close();
      return;
    }
    if (!fontId) return show(false);
    setProblem(null);
    setNote(null);
    let live = true;
    (async () => {
      try {
        const [m, k] = await Promise.all([engine.vmetrics(fontId, targets.slice(0, 1)), engine.vkern(fontId)]);
        if (!live) return;
        setMetrics(m);
        const fields = { enabled: m.enabled, lineGap: String(m.lineGap), value: advanceOf(m) };
        loaded.current = fields;
        setEnabled(fields.enabled);
        setLineGap(fields.lineGap);
        setScope(targets.length ? "chosen" : "all");
        setMode("set");
        setValue(fields.value);
        showKern(k);
        if (!dlg.open) dlg.showModal();
      } catch (e) {
        useApp.setState({ error: String((e as Error).message ?? e) });
        show(false);
      }
    })();
    return () => { live = false; };
  }, [open, fontId, targets, show]);

  const advanceOf = (m: VMetrics) => String(targets.length && m.advances ? Object.values(m.advances)[0] : m.commonAdvance);

  // A change to the font while the dialog is open: read it again, keeping what was typed.
  const seen = useRef(changes);
  useEffect(() => {
    if (changes === seen.current) return;
    seen.current = changes;
    if (!open || !fontId || !ref.current?.open || !loaded.current) return;
    let live = true;
    Promise.all([engine.vmetrics(fontId, targets.slice(0, 1)), engine.vkern(fontId)])
      .then(([m, k]) => {
        if (!live || !loaded.current) return;
        const was = loaded.current;
        const now = { enabled: m.enabled, lineGap: String(m.lineGap), value: advanceOf(m) };
        setMetrics(m);
        setEnabled((v) => (v === was.enabled ? now.enabled : v));
        setLineGap((v) => (v === was.lineGap ? now.lineGap : v));
        setValue((v) => (v === was.value ? now.value : v));
        loaded.current = now;
        showKern(k);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [changes]); // eslint-disable-line react-hooks/exhaustive-deps

  const showKern = (k: VKerning) => {
    setKern(k);
    setTables(k.classes.map(tableDraft));
  };
  const close = () => show(false);
  const fail = (e: unknown) => setProblem(e instanceof Error ? e.message : String(e));

  /** A kerning change: applies at once, as its own undo step. */
  const kernAction = async (task: () => Promise<VKerning & { history: History }>, done?: string) => {
    if (!fontId) return;
    setProblem(null);
    setNote(null);
    try {
      const r = await task();
      useApp.getState().setHistory(fontId, r.history);
      showKern(r);
      if (r.enabled) setEnabled(true);
      if (done) setNote(done);
    } catch (e) {
      fail(e);
    }
  };

  const addPair = () => {
    const v = pair.value.trim();
    if (!pair.top.trim() || !pair.bottom.trim()) return setProblem("Type the glyph on top and the glyph below it.");
    if (!/^-?\d+$/.test(v)) return setProblem("Kerning is a whole number, negative to bring the glyphs closer.");
    kernAction(() => engine.setVKern(fontId!, pair.top.trim(), pair.bottom.trim(), Number(v))).then(() => setPair({ top: "", bottom: "", value: "" }));
  };

  const saveTable = (i: number) => {
    const t = tables[i];
    const top = parseClassLines(t.top);
    const bottom = parseClassLines(t.bottom);
    if (!top.length || !bottom.length) return setProblem("A class table needs at least one top class and one bottom class.");
    const grid = gridNumbers(resizeGrid(t.grid, top.length, bottom.length));
    if (typeof grid === "string") return setProblem(grid);
    kernAction(() => engine.setVKernClasses(fontId!, top, bottom, grid, t.subtable), "Class table saved.");
  };
  const editTable = (i: number, patch: Partial<TableDraft>) => setTables(tables.map((t, j) => {
    if (j !== i) return t;
    const next = { ...t, ...patch };
    return { ...next, grid: resizeGrid(next.grid, parseClassLines(next.top).length, parseClassLines(next.bottom).length) };
  }));

  const save = async () => {
    if (!fontId || !metrics) return;
    setProblem(null);
    const { setHistory, bumpRevisions } = useApp.getState();
    const gap = Number(lineGap);
    if (!Number.isInteger(gap) || gap < 0) { setTab("advance"); return setProblem("The line gap is a whole number, 0 or more."); }
    const wanted = value.trim();
    const amount = Number(wanted);
    if (wanted && !Number.isFinite(amount)) { setTab("advance"); return setProblem("The vertical advance is a number."); }
    try {
      // One Save is one undo step: an advance change takes the switch and the line gap along with it.
      const unchanged = mode === "set" && scope === "all" && amount === metrics.commonAdvance && metrics.distinctAdvances === 1;
      const noop = (mode === "add" && amount === 0) || (mode === "scale" && amount === 100);
      const names = scope === "chosen" ? targets : undefined;
      const before = metrics.advances && names?.length === 1 ? metrics.advances[names[0]] : null;
      const advance = !!wanted && enabled && !unchanged && !noop && !(mode === "set" && before === amount);
      if (advance) {
        const r = await engine.setVAdvance(fontId, amount, mode, names, gap !== metrics.lineGap ? gap : undefined);
        setHistory(fontId, r.history);
        if (names) bumpRevisions(fontId, names);
      } else if (enabled !== metrics.enabled || gap !== metrics.lineGap) {
        const r = await engine.setVMetrics(fontId, { enabled, lineGap: gap });
        setHistory(fontId, r.history);
      }
    } catch (e) {
      return fail(e);
    }
    close();
  };

  const chosen = targets.length;
  return (
    <dialog ref={ref} className="dialog vertical-metrics" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="vm-title">
      <h2 id="vm-title">Vertical metrics</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="ot-body vm-body">
          <nav className="fi-tabs" aria-label="Vertical metrics">
            <button type="button" className={tab === "advance" ? "on" : ""} onClick={() => setTab("advance")}>Advances</button>
            <button type="button" className={tab === "kern" ? "on" : ""} onClick={() => setTab("kern")}>Kerning</button>
          </nav>
          <div className="ot-page">
            {tab === "advance" && metrics && (
              <section className="ot-section">
                <label className="ot-check vm-line">
                  <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                  <span>The font has vertical metrics (vhea and vmtx tables)</span>
                </label>
                <div className="ot-glyph">
                  <label><span>Line gap between columns</span>
                    <input className="num" value={lineGap} disabled={!enabled} onFocus={(e) => e.target.select()} onChange={(e) => setLineGap(e.target.value)} /></label>
                  <span>Vertical advance</span>
                  <span className="ot-row">
                    <span className="segmented" role="radiogroup" aria-label="Glyphs">
                      <button type="button" role="radio" aria-checked={scope === "chosen"} className={scope === "chosen" ? "on" : ""} disabled={!chosen || !enabled} onClick={() => setScope("chosen")}>
                        {chosen === 1 ? targets[0] : `${chosen} chosen glyphs`}
                      </button>
                      <button type="button" role="radio" aria-checked={scope === "all"} className={scope === "all" ? "on" : ""} disabled={!enabled} onClick={() => setScope("all")}>All glyphs</button>
                    </span>
                  </span>
                  <span />
                  <span className="ot-row">
                    <span className="segmented" role="radiogroup" aria-label="How">
                      {(["set", "add", "scale"] as Mode[]).map((m) => (
                        <button type="button" key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} disabled={!enabled}
                          onClick={() => { setMode(m); setValue(m === "set" ? String(metrics.commonAdvance) : m === "add" ? "0" : "100"); }}>
                          {m === "set" ? "Set to" : m === "add" ? "Add" : "Scale %"}
                        </button>
                      ))}
                    </span>
                    <input className="num" value={value} disabled={!enabled} aria-label="Vertical advance" onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} />
                  </span>
                </div>
                <p className="ot-note">
                  {metrics.distinctAdvances === 1
                    ? `Every glyph advances ${metrics.commonAdvance} units down the column (the em is ${metrics.unitsPerEm}).`
                    : `Most glyphs advance ${metrics.commonAdvance} units; ${metrics.distinctAdvances} different advances in all (the em is ${metrics.unitsPerEm}).`}
                </p>
              </section>
            )}

            {tab === "kern" && kern && (
              <>
                <section className="ot-section">
                  <header className="ot-head"><h3>Pairs</h3></header>
                  {kern.pairs.length ? (
                    <table className="ot-table vm-pairs">
                      <thead><tr><th>Top</th><th>Below it</th><th>Kerning</th><th aria-label="Remove" /></tr></thead>
                      <tbody>
                        {kern.pairs.map((p) => (
                          <tr key={`${p.top} ${p.bottom}`}>
                            <td>{p.top}</td><td>{p.bottom}</td><td className="num-cell">{p.value}</td>
                            <td><button type="button" className="ot-x" aria-label={`Remove ${p.top} ${p.bottom}`} onClick={() => kernAction(() => engine.setVKern(fontId!, p.top, p.bottom, 0))}>×</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="ot-note">No vertical kerning pairs.</p>
                  )}
                  {kern.truncated && <p className="ot-note">Showing {kern.pairs.length} of {kern.total} pairs.</p>}
                  <div className="ot-row vm-add">
                    <input value={pair.top} placeholder="Top glyph" aria-label="Top glyph" onChange={(e) => setPair({ ...pair, top: e.target.value })} />
                    <input value={pair.bottom} placeholder="Glyph below" aria-label="Glyph below" onChange={(e) => setPair({ ...pair, bottom: e.target.value })} />
                    <input className="num" value={pair.value} placeholder="-40" aria-label="Kerning" onChange={(e) => setPair({ ...pair, value: e.target.value })}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPair(); } }} />
                    <button type="button" onClick={addPair}>Add pair</button>
                  </div>
                </section>

                <section className="ot-section">
                  <header className="ot-head">
                    <h3>Class tables</h3>
                    <button type="button" onClick={() => setTables([...tables, { top: "", bottom: "", grid: [] }])}>New class table</button>
                  </header>
                  {!tables.length && <p className="ot-note">Kern whole classes of glyphs at once: one class a line, glyph names separated by spaces.</p>}
                  {tables.map((t, i) => {
                    const top = parseClassLines(t.top);
                    const bottom = parseClassLines(t.bottom);
                    return (
                      <fieldset key={t.subtable ?? `new-${i}`} className="vm-table">
                        <legend>{t.subtable ?? "New class table"}</legend>
                        <div className="vm-classes">
                          <label><span>Top classes</span><textarea spellCheck={false} value={t.top} placeholder={"A V W\nT Y"} onChange={(e) => editTable(i, { top: e.target.value })} /></label>
                          <label><span>Bottom classes</span><textarea spellCheck={false} value={t.bottom} placeholder={"o e c\na"} onChange={(e) => editTable(i, { bottom: e.target.value })} /></label>
                        </div>
                        {top.length * bottom.length > 900 && (
                          <p className="ot-note">{top.length} top and {bottom.length} bottom classes: too many values to edit here. The classes can still be changed; values of classes that stay keep their place.</p>
                        )}
                        {top.length > 0 && bottom.length > 0 && top.length * bottom.length <= 900 && (
                          <table className="ot-table vm-grid">
                            <thead><tr><th />{bottom.map((c, j) => <th key={j} title={c.join(" ")}>{c[0]}{c.length > 1 ? "…" : ""}</th>)}</tr></thead>
                            <tbody>
                              {top.map((c, r) => (
                                <tr key={r}>
                                  <th title={c.join(" ")}>{c[0]}{c.length > 1 ? "…" : ""}</th>
                                  {bottom.map((_, j) => (
                                    <td key={j}><input className="num" value={t.grid[r]?.[j] ?? "0"} aria-label={`${c[0]} over ${bottom[j][0]}`} onFocus={(e) => e.target.select()}
                                      onChange={(e) => editTable(i, { grid: t.grid.map((row, rr) => (rr === r ? row.map((v, jj) => (jj === j ? e.target.value : v)) : row)) })} /></td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                        <button type="button" className="ot-add" onClick={() => saveTable(i)}>Save class table</button>
                      </fieldset>
                    );
                  })}
                </section>

                <section className="ot-section">
                  <header className="ot-head"><h3>Copy or remove</h3></header>
                  <div className="ot-row">
                    <select value={copyMode} aria-label="Copy between" title="Which glyphs the copied kerning is for" onChange={(e) => setCopyMode(e.target.value as "variants" | "same")}>
                      <option value="variants">To vertical variants (vert)</option>
                      <option value="same">To the same glyphs</option>
                    </select>
                    <button type="button" onClick={() => kernAction(async () => {
                      const r = await engine.vkernFromHKern(fontId!, copyMode);
                      setNote(`Copied ${r.copied.pairs} pairs and ${r.copied.classes} class tables.`);
                      return r;
                    })}>Copy horizontal kerning</button>
                    <button type="button" disabled={!kern.pairs.length && !kern.classes.length} onClick={() => kernAction(() => engine.removeVKern(fontId!), "Vertical kerning removed.")}>Remove all</button>
                  </div>
                  <p className="ot-note">Copying replaces the vertical kerning.</p>
                </section>
              </>
            )}
          </div>
        </div>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`} role={problem ? "alert" : undefined}>
          {problem ?? note ?? (tab === "advance"
            ? "The vertical advance is how far down the column the next glyph starts."
            : "Changes here apply at once; each is one undo step. Negative kerning brings a glyph closer to the one below it.")}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>{tab === "kern" ? "Close" : "Cancel"}</button>
          <button type="submit" className="default">Save</button>
        </div>
      </form>
    </dialog>
  );
}
