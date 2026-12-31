import { useEffect, useMemo, useState } from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { create } from "zustand";
import { engine, type GroupSuggestion, type History, type KernSuggestion, type KernGroups, type KerningList, type KernPair } from "../engine";
import { filterPairs, groupRows, mergeSuggestions, pairContext, pairKey, parseMembers, sortPairs, type KernSort } from "../kerningList";
import { useMetricsText } from "../metricsText";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";

const LARGE = 100;
type Tab = "pairs" | "groups" | "suggest";

/** The panel's tab, kept outside it so the Metrics menu can open Suggest. */
export const useKernTab = create<{ tab: Tab; setTab: (tab: Tab) => void }>((set) => ({ tab: "pairs", setTab: (tab) => set({ tab }) }));
type Side = "left" | "right";

/** Kerning panel: every pair of the font (glyphs and groups), and the kerning groups of each side. */
export function KerningPanel({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const tab = useKernTab((s) => s.tab);
  const setTab = useKernTab((s) => s.setTab);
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
        <button role="tab" aria-selected={tab === "suggest"} className={tab === "suggest" ? "on" : ""} onClick={() => setTab("suggest")}>
          Suggest
        </button>
      </div>
      {tab === "pairs" ? (
        <PairList doc={doc} list={list} groups={groups} />
      ) : tab === "groups" ? (
        <GroupEditor doc={doc} groups={groups} />
      ) : (
        <KernSuggestions doc={doc} groups={groups} />
      )}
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
      <div className="kern-list">
        <div className="kern-head">
          <span aria-hidden="true">Left</span>
          <span aria-hidden="true">Right</span>
          <span aria-hidden="true">Value</span>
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
              <span aria-hidden="true" />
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
        <input value={add.value} onChange={(e) => setAdd({ ...add, value: e.target.value })} placeholder="0" aria-label="Kerning value" inputMode="numeric" className="kern-add-value" />
        <button type="submit" className="icon" title="Add the pair (a glyph with a @group adds a pair for every glyph of the group)" aria-label="Add pair">
          <Plus aria-hidden="true" />
        </button>
      </form>
        <div className="kern-foot">
          <label className="bar-check" title={`Only pairs of ${LARGE} units or more, either way`}>
            <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} /> Only ±{LARGE}+
          </label>
          <span className="count">{list ? (shown.length === all.length ? `${total} ${total === 1 ? "pair" : "pairs"}` : `${shown.length} of ${total}`) : "…"}</span>
        </div>
      </div>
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
      <div className="panel-actions">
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
              <div className="panel-actions">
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

const SCOPES: [string, string][] = [
  ["upper", "Capitals"],
  ["mixed", "Capital + lowercase"],
  ["lower", "Lowercase"],
  ["figures", "Figures"],
  ["punctuation", "Punctuation"],
];

/** Kerning suggestions from the optical gap between outlines: tick the ones to keep, change a value, then apply. */
function KernSuggestions({ doc, groups }: { doc: OpenDoc; groups: KernGroups | null }) {
  const fontId = doc.summary.id;
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [scopes, setScopes] = useState<Set<string>>(new Set(["upper"]));
  const [useGroups, setUseGroups] = useState(true);
  const [strength, setStrength] = useState(0.8);
  const [found, setFound] = useState<(KernSuggestion & { pick: boolean })[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => setFound(null), [fontId]);

  const suggest = () =>
    run("Suggesting kerning", () => engine.suggestKerning(fontId, { scopes: [...scopes], useGroups, strength })).then((r) => {
      if (!r) return;
      setFound(r.pairs.map((p) => ({ ...p, pick: true })));
      setTotal(r.total);
    });
  const picked = found?.filter((p) => p.pick) ?? [];
  const apply = () =>
    run("Kerning", () => engine.applyKerning(fontId, picked.map(({ left, right, value }) => ({ left, right, value })))).then((r) => {
      if (!r) return;
      setHistory(fontId, r.history);
      setFound((f) => f?.filter((p) => !p.pick) ?? null);
    });
  const show = (p: KernSuggestion) => {
    const first = (ref: string, side: "left" | "right") =>
      ref.startsWith("@") ? groups?.[side].find((g) => g.name === ref)?.glyphs[0] ?? ref.slice(1) : ref;
    const left = first(p.left, "left");
    const right = first(p.right, "right");
    const uni = (name: string) => doc.grid?.glyphs.find((g) => g.name === name)?.unicode ?? null;
    useMetricsText.getState().setText(pairContext({ left, right, leftUnicode: uni(left), rightUnicode: uni(right) }));
    useApp.getState().setView("metrics");
  };
  const update = (i: number, patch: Partial<KernSuggestion & { pick: boolean }>) =>
    setFound((f) => f?.map((p, j) => (j === i ? { ...p, ...patch } : p)) ?? null);

  return (
    <>
      <div className="kern-scopes" role="group" aria-label="Pairs to check">
        {SCOPES.map(([id, name]) => (
          <label key={id} className="bar-check">
            <input
              type="checkbox"
              checked={scopes.has(id)}
              onChange={(e) => {
                const n = new Set(scopes);
                if (e.target.checked) n.add(id);
                else n.delete(id);
                setScopes(n);
              }}
            />{" "}
            {name}
          </label>
        ))}
      </div>
      <div className="kern-bar">
        <label className="bar-check" title="When both glyphs are in kerning groups, suggest one value for the two groups">
          <input type="checkbox" checked={useGroups} onChange={(e) => setUseGroups(e.target.checked)} /> Groups
        </label>
        <select className="bar-select" value={strength} onChange={(e) => setStrength(Number(e.target.value))} aria-label="Strength" title="How much of the measured difference to kern">
          <option value={0.5}>Light</option>
          <option value={0.8}>Normal</option>
          <option value={1}>Strong</option>
        </select>
      </div>
      <div className="panel-actions">
        <button disabled={!scopes.size} onClick={suggest} title="Measure the gap between outlines and suggest kerning. Nothing changes until you apply">
          <Sparkles aria-hidden="true" /> Suggest kerning
        </button>
      </div>
      {found ? (
        <>
          <div className="kern-list">
          <div className="kern-head suggest" aria-hidden="true">
            <span />
            <span>Left</span>
            <span>Right</span>
            <span>Now</span>
            <span>New</span>
          </div>
          <div className="kern-table" role="grid" aria-label="Suggested kerning">
            {found.map((p, i) => (
              <div
                key={`${p.left} ${p.right}`}
                role="row"
                className={`kern-item suggest${p.group ? " group" : ""}`}
                onDoubleClick={() => show(p)}
                title={`Now ${p.current}, suggested ${p.value}. Double-click to see the pair in the Metrics view`}
              >
                <input type="checkbox" checked={p.pick} onChange={(e) => update(i, { pick: e.target.checked })} aria-label={`Keep ${p.left} ${p.right}`} />
                <span className="kern-left">{p.left}</span>
                <span className="kern-right">{p.right}</span>
                <span className="kern-was">{p.current || ""}</span>
                <span className={`kern-value${p.value < 0 ? " neg" : " pos"}`}>
                  <NumberField value={p.value} onCommit={(v) => update(i, { value: Math.round(v) })} title={`Suggested kerning ${p.left} ${p.right}`} />
                </span>
              </div>
            ))}
            {!found.length ? <div className="kern-empty">No kerning to suggest for these pairs.</div> : null}
          </div>
          </div>
          <div className="kern-bar">
            <span className="count">{total > found.length ? `${found.length} of ${total}` : `${found.length} ${found.length === 1 ? "pair" : "pairs"}`}</span>
            <button onClick={() => setFound((f) => f?.map((p) => ({ ...p, pick: !f.every((q) => q.pick) })) ?? null)} disabled={!found.length}>
              {found.length && found.every((p) => p.pick) ? "None" : "All"}
            </button>
          </div>
          <div className="panel-actions">
            <button className="default" disabled={!picked.length} onClick={apply}>
              Apply {picked.length}
            </button>
          </div>
        </>
      ) : (
        <div className="dock-hint">Suggestions compare the gap of each pair with HH (capitals) or nn (lowercase). Space those first.</div>
      )}
    </>
  );
}
