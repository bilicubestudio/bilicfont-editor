import { useEffect, useMemo, useState } from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { engine, type GroupSuggestion, type History, type KernGroups, type KerningList, type KernPair } from "../engine";
import { filterPairs, groupRows, mergeSuggestions, pairContext, pairKey, parseMembers, sortPairs, type KernSort } from "../kerningList";
import { useMetricsText } from "../metricsText";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";

const LARGE = 100;
type Tab = "pairs" | "groups";
type Side = "left" | "right";

/** Kerning panel: every pair of the font (glyphs and groups), and the kerning groups of each side. */
export function KerningPanel({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [tab, setTab] = useState<Tab>("pairs");
  const [list, setList] = useState<KerningList | null>(null);
  const [groups, setGroups] = useState<KernGroups | null>(null);

  useEffect(() => {
    let live = true;
    engine.kerning(fontId).then((l) => live && setList(l)).catch(() => live && setList(null));
    engine.kernGroups(fontId).then((g) => live && setGroups(g)).catch(() => live && setGroups(null));
    return () => {
      live = false;
    };
  }, [fontId, doc.changes]);

  return (
    <div className="kern-panel">
      <div className="segmented kern-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "pairs"} className={tab === "pairs" ? "on" : ""} onClick={() => setTab("pairs")}>
          Pairs
        </button>
        <button role="tab" aria-selected={tab === "groups"} className={tab === "groups" ? "on" : ""} onClick={() => setTab("groups")}>
          Groups
        </button>
      </div>
      {tab === "pairs" ? <PairList doc={doc} list={list} groups={groups} /> : <GroupEditor doc={doc} groups={groups} />}
    </div>
  );
}

function PairList({ doc, list, groups }: { doc: OpenDoc; list: KerningList | null; groups: KernGroups | null }) {
  const fontId = doc.summary.id;
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<KernSort>("left");
  const [large, setLarge] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [add, setAdd] = useState({ left: "", right: "", value: "" });

  const all = useMemo(
    () => [...(groups?.subtable ? groupRows(groups.pairs, groups.subtable) : []), ...(list?.pairs ?? [])],
    [list, groups],
  );
  const shown = useMemo(() => sortPairs(filterPairs(all, query, large ? LARGE : 0), sort), [all, query, large, sort]);

  const setValue = (p: KernPair, v: number) =>
    run("Kerning", (): Promise<{ history: History }> =>
      p.group ? engine.setGroupPair(fontId, p.left, p.right, Math.round(v)) : engine.setKerning(fontId, p.left, p.right, Math.round(v)),
    ).then(
      (r) => r && setHistory(fontId, r.history),
    );
  const remove = async (pairs: KernPair[]) => {
    if (!pairs.length) return;
    setPicked(new Set());
    const glyphPairs = pairs.filter((p) => !p.group);
    const groupPairs = pairs.filter((p) => p.group);
    await run("Removing kerning", async () => {
      let history = null;
      if (glyphPairs.length) history = (await engine.removeKerning(fontId, glyphPairs.map(({ left, right, subtable }) => ({ left, right, subtable })))).history;
      for (const p of groupPairs) history = (await engine.setGroupPair(fontId, p.left, p.right, 0)).history;
      if (history) setHistory(fontId, history);
    });
  };
  const addPair = () => {
    const value = Number(add.value);
    if (!add.left.trim() || !add.right.trim() || !add.value.trim() || Number.isNaN(value)) return;
    run("Kerning", () => engine.setGroupPair(fontId, add.left.trim(), add.right.trim(), Math.round(value))).then((r) => {
      if (!r) return;
      setHistory(fontId, r.history);
      setAdd({ left: "", right: "", value: "" });
    });
  };
  // A group row shows its first glyphs in context; a glyph pair shows itself.
  const show = (p: KernPair) => {
    const first = (ref: string, side: "left" | "right") =>
      ref.startsWith("@") ? groups?.[side].find((g) => g.name === ref)?.glyphs[0] ?? ref.slice(1) : ref;
    const left = first(p.left, "left");
    const right = first(p.right, "right");
    const uni = (name: string) => doc.grid?.glyphs.find((g) => g.name === name)?.unicode ?? null;
    useMetricsText.getState().setText(pairContext({ left, right, leftUnicode: uni(left), rightUnicode: uni(right) }));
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
  const total = (list?.total ?? 0) + (groups?.pairs.length ?? 0);

  return (
    <>
      <div className="kern-bar">
        <input
          className="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter: A, @O, or T o"
          aria-label="Filter kerning pairs"
          title="One word matches either side (glyph name, character or @group); two words match left, then right"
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
        <span className="count">{list ? (shown.length === all.length ? `${total} pairs` : `${shown.length} of ${total}`) : "…"}</span>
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
          const state = p.missing
            ? "The right glyph no longer exists"
            : !p.active
              ? "Covered by an earlier pair: this value never applies"
              : p.exception
                ? "Exception: this glyph pair wins over the kerning of their groups"
                : p.group
                  ? "Kerning between two groups"
                  : "";
          return (
            <div
              key={k}
              role="row"
              aria-selected={picked.has(k)}
              className={`kern-item${picked.has(k) ? " picked" : ""}${p.active && !p.missing ? "" : " inactive"}${p.group ? " group" : ""}${p.exception ? " exception" : ""}`}
              onClick={(e) => pick(p, e)}
              onDoubleClick={() => show(p)}
              title={`${state ? `${state}. ` : ""}Double-click to see the pair in the Metrics view`}
            >
              <span className="kern-left">{p.left}</span>
              <span className="kern-right">
                {p.right}
                {p.exception ? <span className="kern-tag">exc</span> : null}
              </span>
              <span className={`kern-value${p.value < 0 ? " neg" : " pos"}`} onClick={(e) => e.stopPropagation()}>
                <NumberField value={p.value} onCommit={(v) => setValue(p, v)} title={`Kerning ${p.left} ${p.right}`} />
              </span>
            </div>
          );
        })}
        {list && !shown.length ? (
          <div className="kern-empty">{all.length ? "No pair matches the filter." : "No kerning yet. Add a pair below, or set kerning in the Metrics view."}</div>
        ) : null}
      </div>
      <form
        className="kern-add"
        onSubmit={(e) => {
          e.preventDefault();
          addPair();
        }}
      >
        <input value={add.left} onChange={(e) => setAdd({ ...add, left: e.target.value })} placeholder="Left" aria-label="Left glyph or @group" title="Left glyph, or @group" />
        <input value={add.right} onChange={(e) => setAdd({ ...add, right: e.target.value })} placeholder="Right" aria-label="Right glyph or @group" title="Right glyph, or @group" />
        <input value={add.value} onChange={(e) => setAdd({ ...add, value: e.target.value })} placeholder="0" aria-label="Kerning value" inputMode="numeric" />
        <button type="submit" className="icon" title="Add the pair (a glyph with a @group adds a pair for every glyph of the group)" aria-label="Add pair">
          <Plus aria-hidden="true" />
        </button>
      </form>
      {list?.truncated ? <div className="dock-hint">Showing the first {list.pairs.length} glyph pairs.</div> : null}
      {groups?.otherClassSubtables ? (
        <div className="dock-hint">
          The font has {groups.otherClassSubtables} more class subtable{groups.otherClassSubtables > 1 ? "s" : ""}; only the first is edited as groups.
        </div>
      ) : null}
    </>
  );
}

function GroupEditor({ doc, groups }: { doc: OpenDoc; groups: KernGroups | null }) {
  const fontId = doc.summary.id;
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const selection = useApp((s) => s.selection);
  const [side, setSide] = useState<Side>("left");
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [suggestions, setSuggestions] = useState<GroupSuggestion[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());

  useEffect(() => {
    setDrafts({});
    setSuggestions(null);
  }, [side, groups]);

  const current = (groups?.[side] ?? []).map((g) => g.glyphs);
  const grouped = new Set(current.flat());
  const ungrouped = (doc.grid?.glyphs ?? []).filter((g) => !grouped.has(g.name) && g.name !== ".notdef" && g.name !== "space").length;
  const save = (next: string[][]) =>
    run("Changing kerning groups", () => engine.setKernGroups(fontId, side, next)).then((r) => r && setHistory(fontId, r.history));

  const commitDraft = (i: number) => {
    const text = drafts[i];
    if (text == null) return;
    const next = current.map((g, j) => (j === i ? parseMembers(text) : g)).filter((g) => g.length);
    save(next);
  };
  const fromSelection = () => {
    const free = selection.filter((n) => !grouped.has(n));
    if (free.length) save([...current, free]);
  };
  const suggest = () =>
    run("Suggesting groups", () => engine.suggestGroups(fontId, side)).then((r) => {
      if (!r) return;
      setSuggestions(r.groups);
      setChosen(new Set(r.groups.map((_g, i) => i)));
    });
  const apply = () => {
    if (!suggestions) return;
    save(mergeSuggestions(current, suggestions.filter((_s, i) => chosen.has(i))));
  };

  return (
    <>
      <div className="kern-bar">
        <div className="segmented" role="tablist" aria-label="Side">
          <button className={side === "left" ? "on" : ""} onClick={() => setSide("left")} title="Groups used when the glyph is on the left of a pair (they share a right edge)">
            Left
          </button>
          <button className={side === "right" ? "on" : ""} onClick={() => setSide("right")} title="Groups used when the glyph is on the right of a pair (they share a left edge)">
            Right
          </button>
        </div>
        <span className="count" title="Glyphs not in a group on this side">
          {ungrouped} ungrouped
        </span>
      </div>
      <div className="kern-groups">
        {current.map((g, i) => (
          <div key={`${side}${g[0]}`} className="kern-group">
            <span className="kern-group-name">@{g[0]}</span>
            <input
              value={drafts[i] ?? g.join(" ")}
              onChange={(e) => setDrafts({ ...drafts, [i]: e.target.value })}
              onBlur={() => commitDraft(i)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setDrafts({ ...drafts, [i]: g.join(" ") });
              }}
              aria-label={`Glyphs of group @${g[0]}`}
              title="Glyph names separated by spaces; the first one names the group"
            />
            <button className="icon" onClick={() => save(current.filter((_x, j) => j !== i))} title={`Delete group @${g[0]}`} aria-label={`Delete group @${g[0]}`}>
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        ))}
        {!current.length ? <div className="kern-empty">No {side} groups yet. Select glyphs in the grid and make a group, or let the app suggest some.</div> : null}
      </div>
      <div className="kern-bar">
        <button disabled={!selection.some((n) => !grouped.has(n))} onClick={fromSelection} title="Make a group of the glyphs selected in the grid">
          <Plus aria-hidden="true" /> From selection
        </button>
        <button onClick={suggest} title="Suggest groups from the shape of each glyph's edge and from accented glyphs">
          <Sparkles aria-hidden="true" /> Suggest
        </button>
      </div>
      {suggestions ? (
        <div className="kern-suggest">
          {suggestions.length ? (
            <>
              {suggestions.map((s, i) => (
                <label key={i} className="kern-suggest-row" title={s.reason}>
                  <input
                    type="checkbox"
                    checked={chosen.has(i)}
                    onChange={(e) => {
                      const n = new Set(chosen);
                      if (e.target.checked) n.add(i);
                      else n.delete(i);
                      setChosen(n);
                    }}
                  />
                  <span className="kern-group-name">{s.joins ? `+ ${s.joins}` : s.name}</span>
                  <span className="kern-suggest-glyphs">{s.glyphs.join(" ")}</span>
                </label>
              ))}
              <div className="kern-bar">
                <button className="default" disabled={!chosen.size} onClick={apply}>
                  Apply {chosen.size}
                </button>
                <button onClick={() => setSuggestions(null)}>Dismiss</button>
              </div>
            </>
          ) : (
            <div className="kern-empty">No more groups to suggest on this side.</div>
          )}
        </div>
      ) : null}
    </>
  );
}
