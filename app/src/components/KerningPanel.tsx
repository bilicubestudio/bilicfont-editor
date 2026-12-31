import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { engine, type KerningList, type KernPair } from "../engine";
import { filterPairs, pairContext, pairKey, sortPairs, type KernSort } from "../kerningList";
import { useMetricsText } from "../metricsText";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";

const LARGE = 100;

/** Kerning panel: every kerning pair of the font, to find, change, remove, and show in the Metrics view. */
export function KerningPanel({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [list, setList] = useState<KerningList | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<KernSort>("left");
  const [large, setLarge] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    engine.kerning(fontId).then((l) => live && setList(l)).catch(() => live && setList(null));
    return () => {
      live = false;
    };
  }, [fontId, doc.changes]);

  const shown = useMemo(() => sortPairs(filterPairs(list?.pairs ?? [], query, large ? LARGE : 0), sort), [list, query, large, sort]);

  const setValue = (p: KernPair, v: number) =>
    run("Kerning", () => engine.setKerning(fontId, p.left, p.right, Math.round(v))).then((r) => r && setHistory(fontId, r.history));
  const remove = (pairs: KernPair[]) => {
    if (!pairs.length) return;
    setPicked(new Set());
    return run("Removing kerning", () => engine.removeKerning(fontId, pairs.map(({ left, right, subtable }) => ({ left, right, subtable })))).then(
      (r) => r && setHistory(fontId, r.history),
    );
  };
  const show = (p: KernPair) => {
    useMetricsText.getState().setText(pairContext(p));
    useApp.getState().setView("metrics");
  };
  const pick = (p: KernPair, e: React.MouseEvent) => {
    const k = pairKey(p);
    setPicked((s) => {
      if (e.ctrlKey || e.metaKey) {
        const n = new Set(s);
        if (n.has(k)) n.delete(k);
        else n.add(k);
        return n;
      }
      return new Set([k]);
    });
  };
  const pickedPairs = shown.filter((p) => picked.has(pairKey(p)));

  return (
    <div className="kern-panel">
      <div className="kern-bar">
        <input
          className="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter: A, or T o"
          aria-label="Filter kerning pairs"
          title="One word matches either glyph (name or character); two words match left, then right"
        />
        <select className="bar-select" value={sort} onChange={(e) => setSort(e.target.value as KernSort)} aria-label="Sort pairs" title="Sort pairs">
          <option value="left">By left</option>
          <option value="right">By right</option>
          <option value="value">By value</option>
        </select>
      </div>
      <div className="kern-bar">
        <label className="bar-check" title={`Only pairs of ${LARGE} units or more, either way`}>
          <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} /> ±{LARGE}+
        </label>
        <span className="count">
          {list ? (shown.length === list.pairs.length ? `${list.total} pairs` : `${shown.length} of ${list.total}`) : "…"}
        </span>
        <button className="icon" disabled={!pickedPairs.length} onClick={() => remove(pickedPairs)} title="Remove the selected pairs (Del)" aria-label="Remove selected pairs">
          <Trash2 aria-hidden="true" />
        </button>
      </div>
      <div
        className="kern-table"
        role="grid"
        aria-label="Kerning pairs"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === "Delete" || e.key === "Backspace") && pickedPairs.length && !(e.target instanceof HTMLInputElement)) {
            e.preventDefault();
            e.stopPropagation();
            remove(pickedPairs);
          }
        }}
      >
        {shown.map((p) => {
          const k = pairKey(p);
          const state = p.missing ? "The right glyph no longer exists" : !p.active ? "Covered by an earlier pair: this value never applies" : "";
          return (
            <div
              key={k}
              role="row"
              aria-selected={picked.has(k)}
              className={`kern-item${picked.has(k) ? " picked" : ""}${p.active && !p.missing ? "" : " inactive"}`}
              onClick={(e) => pick(p, e)}
              onDoubleClick={() => show(p)}
              title={state || "Double-click to see the pair in the Metrics view"}
            >
              <span className="kern-left">{p.left}</span>
              <span className="kern-right">{p.right}</span>
              <span className={`kern-value${p.value < 0 ? " neg" : " pos"}`} onClick={(e) => e.stopPropagation()}>
                <NumberField value={p.value} onCommit={(v) => setValue(p, v)} title={`Kerning ${p.left} ${p.right}`} />
              </span>
            </div>
          );
        })}
        {list && !shown.length ? (
          <div className="kern-empty">
            {list.pairs.length ? "No pair matches the filter." : "No kerning yet. Set kerning between two glyphs in the Metrics view."}
          </div>
        ) : null}
      </div>
      {list?.truncated ? <div className="dock-hint">Showing the first {list.pairs.length} pairs.</div> : null}
      {list?.classSubtables.length ? (
        <div className="dock-hint">Class kerning from the font ({list.classSubtables.length} subtable{list.classSubtables.length > 1 ? "s" : ""}) isn't listed yet.</div>
      ) : null}
    </div>
  );
}
