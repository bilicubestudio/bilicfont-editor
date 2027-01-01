// Hints → Histogram (M20.3): how often each stem width, or each height where glyphs begin and end, turns up in the
// font, to choose the hinting values from. Click bars to pick values, then set them as the standard stem, the stem
// snaps or the blue zones. Counting hints glyphs that have none on a scratch basis; the font is not changed until a
// value is set, which is one undo step.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type Histogram } from "../engine";
import { hintTargets } from "../hints";
import { useApp } from "../store";

type Kind = "vstem" | "hstem" | "blues";
export const useHistogram = create<{ open: boolean; show: (open: boolean) => void }>((set) => ({
  open: false,
  show: (open) => set({ open }),
}));

const KINDS: [Kind, string][] = [["vstem", "Vertical stems"], ["hstem", "Horizontal stems"], ["blues", "Heights"]];

export default function HistogramDialog() {
  const open = useHistogram((s) => s.open);
  const show = useHistogram((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>("vstem");
  const [data, setData] = useState<Histogram | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [scope, setScope] = useState<string[] | undefined>(undefined);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) { setScope(hintTargets()); dlg.showModal(); }
    if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    if (!open || !fontId) return;
    let live = true;
    setData(null);
    setPicked([]);
    engine.histogram(fontId, kind, scope).then(
      (r) => { if (live) { setData(r); setProblem(null); } },
      (e) => { if (live) setProblem(e instanceof Error ? e.message : String(e)); },
    );
    return () => { live = false; };
  }, [open, fontId, kind, scope]);

  const top = Math.max(1, ...(data?.values.map(([, c]) => c) ?? [1]));
  const toggle = (v: number) => setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v].sort((a, b) => a - b)));

  const set = async (values: Partial<Record<string, number[]>>, label: string) => {
    if (!fontId) return;
    const { run, setHistory } = useApp.getState();
    const r = await run(label, () => engine.setPrivateDict(fontId, values));
    if (r) { setHistory(fontId, r.history); show(false); }
  };
  const stems = kind === "vstem" ? ["StdVW", "StemSnapV"] : ["StdHW", "StemSnapH"];
  const pairs = picked.length >= 2 && picked.length % 2 === 0;

  return (
    <dialog ref={ref} className="dialog histogram" onClose={() => show(false)} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="hg-title">
      <h2 id="hg-title">Histogram{scope ? ` of ${scope.length === 1 ? scope[0] : `${scope.length} glyphs`}` : ""}</h2>
      <div className="segmented hg-kinds" role="tablist" aria-label="Count">
        {KINDS.map(([k, label]) => (
          <button type="button" key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{label}</button>
        ))}
      </div>
      <div className="hg-chart" role="listbox" aria-multiselectable="true" aria-label="Values">
        {data?.values.length ? data.values.map(([v, c]) => (
          <button type="button" role="option" aria-selected={picked.includes(v)} key={v} className={`hg-bar${picked.includes(v) ? " on" : ""}`}
            title={`${v}: ${c} ${c === 1 ? "time" : "times"}`} onClick={() => toggle(v)}>
            <span className="hg-fill" style={{ height: `${Math.max(4, (c / top) * 100)}%` }} />
            <span className="hg-value">{v}</span>
          </button>
        )) : <p className="dock-hint">{data ? "Nothing to count: the glyphs have no outlines." : "Counting…"}</p>}
      </div>
      <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
        {problem ?? (data
          ? `${data.glyphs} glyphs counted${data.hintedForCount ? `, ${data.hintedForCount} of them hinted only for the count` : ""}. ${picked.length ? `Picked: ${picked.join(", ")}.` : "Click bars to pick values."}`
          : "")}
      </p>
      <div className="dialog-buttons">
        <button type="button" onClick={() => show(false)}>Cancel</button>
        {kind === "blues" ? (
          <>
            <button type="button" disabled={!pairs} title="Pick a bottom and a top for each zone, baseline zone first"
              onClick={() => set({ BlueValues: picked }, "Setting blue values")}>Set BlueValues</button>
            <button type="button" disabled={!pairs} title="Zones below the baseline, such as descenders"
              onClick={() => set({ OtherBlues: picked }, "Setting other blues")}>Set OtherBlues</button>
          </>
        ) : (
          <>
            <button type="button" disabled={picked.length !== 1} title="The one most common stem width"
              onClick={() => set({ [stems[0]]: picked }, `Setting ${stems[0]}`)}>Set {stems[0]}</button>
            <button type="button" disabled={!picked.length || picked.length > 12} title="Up to 12 stem widths to snap to"
              onClick={() => set({ [stems[1]]: picked }, `Setting ${stems[1]}`)}>Set {stems[1]}</button>
          </>
        )}
      </div>
    </dialog>
  );
}
