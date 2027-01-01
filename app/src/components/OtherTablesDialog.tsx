// Element → Other tables (M20.4): the OpenType tables that have no panel of their own.
//   MATH            constants for laying out formulas, and per glyph: italic correction, where accents sit, size
//                   variants and the parts a large delimiter is built from, math kerning at its corners.
//   Baselines       BASE: where the hanging, ideographic, roman, ... baselines sit, per script.
//   Justification   JSTF: glyphs that stretch a line (kashida) and the lookups to turn on or off to shrink or extend it.
// Save writes each table that changed as one undo step; all three are saved with the font and exported.
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import {
  engine,
  type BaselineAxis,
  type Baselines,
  type JstfLists,
  type JstfScript,
  type Justification,
  type MathGlyph,
  type MathInfo,
} from "../engine";
import { constantLabel, formatKern, formatParts, parseKern, parseNames, parseParts } from "../editor/othertables";
import { useApp } from "../store";

export const useOtherTables = create<{ open: boolean; glyph: string | null; show: (open: boolean, glyph?: string | null) => void }>((set) => ({
  open: false,
  glyph: null,
  show: (open, glyph = null) => set({ open, glyph }),
}));

type Tab = "math" | "base" | "jstf";
const TAB_NAMES: Record<Tab, string> = { math: "Math", base: "Baselines", jstf: "Justification" };
const CORNERS = [["topLeft", "Top left"], ["topRight", "Top right"], ["bottomLeft", "Bottom left"], ["bottomRight", "Bottom right"]] as const;
const LISTS: [keyof JstfLists, string][] = [
  ["enableShrink", "Shrink: turn on"], ["disableShrink", "Shrink: turn off"], ["maxShrink", "Shrink: most"],
  ["enableExtend", "Extend: turn on"], ["disableExtend", "Extend: turn off"], ["maxExtend", "Extend: most"],
];
const TAG_NAMES: Record<string, string> = {
  hang: "Hanging", icfb: "Ideographic face bottom", icft: "Ideographic face top", ideo: "Ideographic bottom",
  idtp: "Ideographic top", math: "Math", romn: "Roman",
};

/** A glyph's MATH values as typed. */
interface GlyphDraft {
  italic: string; accent: string; extended: boolean; vVariants: string; hVariants: string;
  vParts: string; hParts: string; vItalic: string; hItalic: string; kern: Record<string, string>;
}
const toDraft = (g: MathGlyph | undefined): GlyphDraft => ({
  italic: g?.italicCorrection == null ? "" : String(g.italicCorrection),
  accent: g?.topAccent == null ? "" : String(g.topAccent),
  extended: g?.extendedShape ?? false,
  vVariants: (g?.verticalVariants ?? []).join(" "),
  hVariants: (g?.horizontalVariants ?? []).join(" "),
  vParts: formatParts(g?.verticalParts ?? []),
  hParts: formatParts(g?.horizontalParts ?? []),
  vItalic: String(g?.verticalPartsItalic ?? 0),
  hItalic: String(g?.horizontalPartsItalic ?? 0),
  kern: Object.fromEntries(CORNERS.map(([c]) => [c, formatKern(g?.kern[c])])),
});

/** The engine's form of a glyph draft, or a problem to show. */
function fromDraft(name: string, d: GlyphDraft): (Partial<MathGlyph> & { name: string }) | string {
  const num = (v: string, label: string, empty: number | null) => {
    if (!v.trim()) return empty;
    return /^-?\d+$/.test(v.trim()) ? Number(v) : `${name}: ${label} is a whole number.`;
  };
  const italic = num(d.italic, "Italic correction", null);
  const accent = num(d.accent, "Top accent", null);
  const vItalic = num(d.vItalic, "Italic correction of the vertical parts", 0);
  const hItalic = num(d.hItalic, "Italic correction of the horizontal parts", 0);
  for (const v of [italic, accent, vItalic, hItalic]) if (typeof v === "string") return v;
  const vParts = parseParts(d.vParts);
  if (typeof vParts === "string") return `${name}, vertical parts: ${vParts}`;
  const hParts = parseParts(d.hParts);
  if (typeof hParts === "string") return `${name}, horizontal parts: ${hParts}`;
  const kern: MathGlyph["kern"] = {};
  for (const [c, label] of CORNERS) {
    const pairs = parseKern(d.kern[c] ?? "");
    if (typeof pairs === "string") return `${name}, math kerning ${label.toLowerCase()}: ${pairs}`;
    if (pairs.length) kern[c] = pairs;
  }
  return {
    name, italicCorrection: italic as number | null, topAccent: accent as number | null, extendedShape: d.extended,
    verticalVariants: parseNames(d.vVariants), horizontalVariants: parseNames(d.hVariants),
    verticalParts: vParts, horizontalParts: hParts, verticalPartsItalic: vItalic as number,
    horizontalPartsItalic: hItalic as number, kern,
  };
}

type AxisDraft = { tags: string[]; scripts: { script: string; default: string; positions: Record<string, string> }[] } | null;
const toAxis = (a: BaselineAxis | null): AxisDraft =>
  a && { tags: [...a.tags], scripts: a.scripts.map((s) => ({ script: s.script, default: s.default, positions: Object.fromEntries(a.tags.map((t) => [t, String(s.positions[t] ?? 0)])) })) };

function fromAxis(a: AxisDraft, which: string): BaselineAxis | null | string {
  if (!a) return null;
  if (!a.tags.length) return `${which}: tick at least one baseline.`;
  const scripts: BaselineAxis["scripts"] = [];
  for (const s of a.scripts) {
    if (!/^[\x20-\x7e]{1,4}$/.test(s.script)) return `${which}: a script tag is 1 to 4 letters, such as latn.`;
    const positions: Record<string, number> = {};
    for (const t of a.tags) {
      const v = (s.positions[t] ?? "0").trim() || "0";
      if (!/^-?\d+$/.test(v)) return `${which} ${s.script}: positions are whole numbers.`;
      positions[t] = Number(v);
    }
    scripts.push({ script: s.script, default: a.tags.includes(s.default) ? s.default : a.tags[0], positions });
  }
  if (!scripts.length) return `${which}: add a script, or remove the table.`;
  return { tags: a.tags, scripts };
}

type ScriptDraft = { script: string; extenders: string; langs: { lang: string; priorities: Record<keyof JstfLists, string>[] }[] };
const toScripts = (j: Justification): ScriptDraft[] =>
  j.scripts.map((s) => ({
    script: s.script, extenders: s.extenders.join(" "),
    langs: s.langs.map((l) => ({ lang: l.lang, priorities: l.priorities.map((p) => Object.fromEntries(LISTS.map(([k]) => [k, (p[k] ?? []).join(" ")])) as Record<keyof JstfLists, string>) })),
  }));
const fromScripts = (d: ScriptDraft[]): JstfScript[] =>
  d.map((s) => ({
    script: s.script.trim(), extenders: parseNames(s.extenders),
    langs: s.langs.map((l) => ({ lang: l.lang.trim() || "dflt", priorities: l.priorities.map((p) => Object.fromEntries(LISTS.map(([k]) => [k, parseNames(p[k])])) as JstfLists) })),
  }));
const emptyPriority = () => Object.fromEntries(LISTS.map(([k]) => [k, ""])) as Record<keyof JstfLists, string>;

export default function OtherTablesDialog() {
  const open = useOtherTables((s) => s.open);
  const startGlyph = useOtherTables((s) => s.glyph);
  const show = useOtherTables((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("math");
  const [problem, setProblem] = useState<string | null>(null);
  // MATH
  const [math, setMath] = useState<MathInfo | null>(null);
  const [constants, setConstants] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [glyph, setGlyph] = useState("");
  const [glyphName, setGlyphName] = useState("");
  const [glyphDrafts, setGlyphDrafts] = useState<Record<string, GlyphDraft>>({});
  // BASE
  const [base, setBase] = useState<Baselines | null>(null);
  const [axis, setAxis] = useState<"horizontal" | "vertical">("horizontal");
  const [axes, setAxes] = useState<{ horizontal: AxisDraft; vertical: AxisDraft }>({ horizontal: null, vertical: null });
  // JSTF
  const [jstf, setJstf] = useState<Justification | null>(null);
  const [scripts, setScripts] = useState<ScriptDraft[]>([]);
  const [pick, setPick] = useState({ script: 0, lang: 0 });

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (!open) {
      if (dlg.open) dlg.close();
      return;
    }
    if (!fontId) return show(false);
    setProblem(null);
    let live = true;
    (async () => {
      try {
        const [m, b, j] = await Promise.all([engine.mathInfo(fontId), engine.baselines(fontId), engine.justification(fontId)]);
        if (!live) return;
        setMath(m);
        setConstants(Object.fromEntries(Object.entries(m.constants).map(([k, v]) => [k, String(v)])));
        const first = startGlyph ?? m.glyphs[0]?.name ?? "";
        setGlyph(first);
        setGlyphName(first);
        setGlyphDrafts(first ? { [first]: toDraft(m.glyphs.find((g) => g.name === first)) } : {});
        setBase(b);
        setAxes({ horizontal: toAxis(b.horizontal), vertical: toAxis(b.vertical) });
        setJstf(j);
        setScripts(toScripts(j));
        setPick({ script: 0, lang: 0 });
        if (!dlg.open) dlg.showModal();
      } catch (e) {
        useApp.setState({ error: String((e as Error).message ?? e) });
        show(false);
      }
    })();
    return () => { live = false; };
  }, [open, fontId, startGlyph, show]);

  const close = () => show(false);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return Object.keys(constants).filter((k) => !q || k.toLowerCase().includes(q) || constantLabel(k).toLowerCase().includes(q.replace(/\s+/g, " ")));
  }, [constants, filter]);

  const chooseGlyph = (name: string) => {
    const n = name.trim();
    setGlyphName(n);
    setGlyph(n);
    if (n && !glyphDrafts[n]) setGlyphDrafts({ ...glyphDrafts, [n]: toDraft(math?.glyphs.find((g) => g.name === n)) });
  };
  const draft = glyph ? glyphDrafts[glyph] : undefined;
  const setDraft = (patch: Partial<GlyphDraft>) => glyph && draft && setGlyphDrafts({ ...glyphDrafts, [glyph]: { ...draft, ...patch } });

  const current = axes[axis];
  const setCurrent = (next: AxisDraft) => setAxes({ ...axes, [axis]: next });
  const script = scripts[pick.script];
  const lang = script?.langs[pick.lang];
  const editScript = (patch: Partial<ScriptDraft>) => setScripts(scripts.map((s, i) => (i === pick.script ? { ...s, ...patch } : s)));
  const editLang = (patch: Partial<ScriptDraft["langs"][number]>) =>
    script && editScript({ langs: script.langs.map((l, i) => (i === pick.lang ? { ...l, ...patch } : l)) });

  const save = async () => {
    if (!fontId || !math || !base || !jstf) return;
    setProblem(null);
    // Constants and glyphs that changed
    const changedConstants: Record<string, number> = {};
    for (const [k, v] of Object.entries(constants)) {
      if (!/^-?\d+$/.test(v.trim())) { setTab("math"); return setProblem(`${constantLabel(k)} is a whole number.`); }
      if (Number(v) !== math.constants[k]) changedConstants[k] = Number(v);
    }
    const glyphs: (Partial<MathGlyph> & { name: string })[] = [];
    for (const [name, d] of Object.entries(glyphDrafts)) {
      const spec = fromDraft(name, d);
      if (typeof spec === "string") { setTab("math"); setGlyph(name); setGlyphName(name); return setProblem(spec); }
      const before = fromDraft(name, toDraft(math.glyphs.find((g) => g.name === name)));
      if (JSON.stringify(spec) !== JSON.stringify(before)) glyphs.push(spec);
    }
    const baseChange: Parameters<typeof engine.setBaselines>[1] = {};
    const remove: ("horizontal" | "vertical")[] = [];
    for (const which of ["horizontal", "vertical"] as const) {
      const value = fromAxis(axes[which], which === "horizontal" ? "Horizontal" : "Vertical");
      if (typeof value === "string") { setTab("base"); setAxis(which); return setProblem(value); }
      if (JSON.stringify(value) === JSON.stringify(base[which])) continue;
      if (value) baseChange[which] = value;
      else remove.push(which);
    }
    if (remove.length) baseChange.remove = remove;
    const newScripts = fromScripts(scripts);
    const jstfChanged = JSON.stringify(newScripts) !== JSON.stringify(jstf.scripts);

    const { setHistory, bumpRevisions } = useApp.getState();
    try {
      if (Object.keys(changedConstants).length || glyphs.length) {
        const r = await engine.setMathInfo(fontId, { constants: changedConstants, glyphs });
        setHistory(fontId, r.history);
        if (glyphs.length) bumpRevisions(fontId, glyphs.map((g) => g.name));
      }
      if (Object.keys(baseChange).length) {
        const r = await engine.setBaselines(fontId, baseChange);
        setHistory(fontId, r.history);
      }
      if (jstfChanged) {
        const r = await engine.setJustification(fontId, newScripts);
        setHistory(fontId, r.history);
      }
    } catch (e) {
      // A table saved before the refusal stays saved (and undoable); the dialog stays open to fix the rest.
      return setProblem(e instanceof Error ? e.message : String(e));
    }
    close();
  };

  const knownTags = base?.knownTags ?? [];
  return (
    <dialog ref={ref} className="dialog other-tables" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="ot-title">
      <h2 id="ot-title">Other tables</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="ot-body">
          <nav className="fi-tabs" aria-label="Tables">
            {(Object.keys(TAB_NAMES) as Tab[]).map((t) => (
              <button type="button" key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>
            ))}
          </nav>
          <div className="ot-page">
            {tab === "math" && math && (
              <>
                <section className="ot-section">
                  <header className="ot-head">
                    <h3>Constants</h3>
                    <input type="search" placeholder="Filter" value={filter} aria-label="Filter constants" onChange={(e) => setFilter(e.target.value)} />
                  </header>
                  {!math.exists && <p className="ot-note">The font has no MATH table yet. Changing a value or a glyph below adds one.</p>}
                  <div className="ot-constants">
                    {shown.map((k) => (
                      <label key={k} title={`${constantLabel(k)} (${k})`}>
                        <span>{constantLabel(k)}{math.percent.includes(k) ? " (%)" : ""}</span>
                        <input className="num" inputMode="numeric" value={constants[k]} onFocus={(e) => e.target.select()}
                          onChange={(e) => setConstants({ ...constants, [k]: e.target.value })} />
                      </label>
                    ))}
                  </div>
                </section>
                <section className="ot-section">
                  <header className="ot-head">
                    <h3>Glyph</h3>
                    <input value={glyphName} aria-label="Glyph name" placeholder="Glyph name" list="ot-math-glyphs"
                      onChange={(e) => setGlyphName(e.target.value)} onBlur={() => chooseGlyph(glyphName)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); chooseGlyph(glyphName); } }} />
                    <datalist id="ot-math-glyphs">{math.glyphs.map((g) => <option key={g.name} value={g.name} />)}</datalist>
                  </header>
                  {draft ? (
                    <div className="ot-glyph">
                      <label><span>Italic correction</span><input className="num" value={draft.italic} placeholder="none" onChange={(e) => setDraft({ italic: e.target.value })} /></label>
                      <label><span>Top accent at</span><input className="num" value={draft.accent} placeholder="none" onChange={(e) => setDraft({ accent: e.target.value })} /></label>
                      <label className="ot-check"><input type="checkbox" checked={draft.extended} onChange={(e) => setDraft({ extended: e.target.checked })} /><span>Extended shape</span></label>
                      <label className="ot-wide"><span>Taller variants</span><input value={draft.vVariants} placeholder="Glyph names, smallest first" onChange={(e) => setDraft({ vVariants: e.target.value })} /></label>
                      <label className="ot-wide"><span>Wider variants</span><input value={draft.hVariants} placeholder="Glyph names, smallest first" onChange={(e) => setDraft({ hVariants: e.target.value })} /></label>
                      <label className="ot-wide ot-parts"><span>Parts, bottom up</span>
                        <textarea spellCheck={false} value={draft.vParts} placeholder={"glyph start end advance\nglyph start end advance extender"} onChange={(e) => setDraft({ vParts: e.target.value })} /></label>
                      <label className="ot-wide ot-parts"><span>Parts, left to right</span>
                        <textarea spellCheck={false} value={draft.hParts} placeholder={"glyph start end advance\nglyph start end advance extender"} onChange={(e) => setDraft({ hParts: e.target.value })} /></label>
                      <label><span>Italic correction of vertical parts</span><input className="num" value={draft.vItalic} onChange={(e) => setDraft({ vItalic: e.target.value })} /></label>
                      <label><span>Italic correction of horizontal parts</span><input className="num" value={draft.hItalic} onChange={(e) => setDraft({ hItalic: e.target.value })} /></label>
                      {CORNERS.map(([c, label]) => (
                        <label key={c} className="ot-wide"><span>Math kerning, {label.toLowerCase()}</span>
                          <input value={draft.kern[c] ?? ""} placeholder="10 at 100, 20" onChange={(e) => setDraft({ kern: { ...draft.kern, [c]: e.target.value } })} /></label>
                      ))}
                    </div>
                  ) : (
                    <p className="ot-note">Type a glyph name to give it math values.</p>
                  )}
                </section>
              </>
            )}

            {tab === "base" && base && (
              <section className="ot-section">
                <header className="ot-head">
                  <div className="segmented" role="radiogroup" aria-label="Writing direction">
                    {(["horizontal", "vertical"] as const).map((a) => (
                      <button type="button" key={a} role="radio" aria-checked={axis === a} className={axis === a ? "on" : ""} onClick={() => setAxis(a)}>
                        {a === "horizontal" ? "Horizontal text" : "Vertical text"}
                      </button>
                    ))}
                  </div>
                  {current ? (
                    <button type="button" onClick={() => setCurrent(null)}>Remove table</button>
                  ) : (
                    <button type="button" onClick={() => setCurrent({ tags: ["ideo", "romn"], scripts: [{ script: "latn", default: "romn", positions: { ideo: "0", romn: "0" } }] })}>Add table</button>
                  )}
                </header>
                {current ? (
                  <>
                    <div className="ot-tags" role="group" aria-label="Baselines">
                      {knownTags.map((t) => (
                        <label key={t} className="ot-check" title={t}>
                          <input type="checkbox" checked={current.tags.includes(t)} onChange={(e) =>
                            setCurrent({ ...current, tags: e.target.checked ? knownTags.filter((x) => x === t || current.tags.includes(x)) : current.tags.filter((x) => x !== t) })} />
                          <span>{TAG_NAMES[t] ?? t}</span>
                        </label>
                      ))}
                    </div>
                    <table className="ot-table">
                      <thead>
                        <tr><th>Script</th><th>Default</th>{current.tags.map((t) => <th key={t} title={TAG_NAMES[t]}>{t}</th>)}<th aria-label="Remove" /></tr>
                      </thead>
                      <tbody>
                        {current.scripts.map((s, i) => {
                          const edit = (patch: Partial<typeof s>) => setCurrent({ ...current, scripts: current.scripts.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                          return (
                            <tr key={i}>
                              <td><input className="tag" value={s.script} maxLength={4} aria-label="Script tag" onChange={(e) => edit({ script: e.target.value })} /></td>
                              <td>
                                <select value={s.default} aria-label="Default baseline" onChange={(e) => edit({ default: e.target.value })}>
                                  {current.tags.map((t) => <option key={t} value={t}>{t}</option>)}
                                </select>
                              </td>
                              {current.tags.map((t) => (
                                <td key={t}><input className="num" value={s.positions[t] ?? "0"} aria-label={`${t} position`} onFocus={(e) => e.target.select()}
                                  onChange={(e) => edit({ positions: { ...s.positions, [t]: e.target.value } })} /></td>
                              ))}
                              <td><button type="button" className="ot-x" aria-label={`Remove ${s.script}`} onClick={() => setCurrent({ ...current, scripts: current.scripts.filter((_, j) => j !== i) })}>×</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <button type="button" className="ot-add" onClick={() => setCurrent({ ...current, scripts: [...current.scripts, { script: "", default: current.tags[0] ?? "romn", positions: {} }] })}>Add script</button>
                  </>
                ) : (
                  <p className="ot-note">No baseline table for {axis} text. Layout engines then line up every script on its own baseline.</p>
                )}
              </section>
            )}

            {tab === "jstf" && jstf && (
              <section className="ot-section">
                <header className="ot-head">
                  <select value={script ? pick.script : ""} aria-label="Script" disabled={!scripts.length} onChange={(e) => setPick({ script: Number(e.target.value), lang: 0 })}>
                    {scripts.map((s, i) => <option key={i} value={i}>{s.script || "(new script)"}</option>)}
                  </select>
                  <button type="button" onClick={() => { setScripts([...scripts, { script: "", extenders: "", langs: [{ lang: "dflt", priorities: [emptyPriority()] }] }]); setPick({ script: scripts.length, lang: 0 }); }}>Add script</button>
                  {script && <button type="button" onClick={() => { setScripts(scripts.filter((_, i) => i !== pick.script)); setPick({ script: 0, lang: 0 }); }}>Remove script</button>}
                </header>
                {script ? (
                  <div className="ot-jstf">
                    <label><span>Script tag</span><input className="tag" value={script.script} maxLength={4} placeholder="arab" onChange={(e) => editScript({ script: e.target.value })} /></label>
                    <label className="ot-wide"><span>Extender glyphs</span><input value={script.extenders} placeholder="Glyph names, such as uni0640" onChange={(e) => editScript({ extenders: e.target.value })} /></label>
                    <label>
                      <span>Language</span>
                      <span className="ot-row">
                        <select value={pick.lang} aria-label="Language" onChange={(e) => setPick({ ...pick, lang: Number(e.target.value) })}>
                          {script.langs.map((l, i) => <option key={i} value={i}>{l.lang === "dflt" ? "Default" : l.lang || "(new)"}</option>)}
                        </select>
                        <button type="button" onClick={() => { editScript({ langs: [...script.langs, { lang: "", priorities: [emptyPriority()] }] }); setPick({ ...pick, lang: script.langs.length }); }}>Add</button>
                        {script.langs.length > 1 && <button type="button" onClick={() => { editScript({ langs: script.langs.filter((_, i) => i !== pick.lang) }); setPick({ ...pick, lang: 0 }); }}>Remove</button>}
                      </span>
                    </label>
                    {lang && lang.lang !== "dflt" && (
                      <label><span>Language tag</span><input className="tag" value={lang.lang} maxLength={4} placeholder="URD" onChange={(e) => editLang({ lang: e.target.value })} /></label>
                    )}
                    {lang && (
                      <>
                        <p className="ot-note ot-wide">Lookups to change at each priority, first tried first. Lookup names, separated by spaces.</p>
                        <datalist id="ot-lookups">{jstf.lookups.map((l) => <option key={l} value={l} />)}</datalist>
                        {lang.priorities.map((p, i) => (
                          <fieldset key={i} className="ot-prio ot-wide">
                            <legend>Priority {i + 1}
                              <button type="button" className="ot-x" aria-label={`Remove priority ${i + 1}`} onClick={() => editLang({ priorities: lang.priorities.filter((_, j) => j !== i) })}>×</button>
                            </legend>
                            {LISTS.map(([k, label]) => (
                              <label key={k}><span>{label}</span>
                                <input value={p[k]} list="ot-lookups" onChange={(e) => editLang({ priorities: lang.priorities.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} /></label>
                            ))}
                          </fieldset>
                        ))}
                        <button type="button" className="ot-add" onClick={() => editLang({ priorities: [...lang.priorities, emptyPriority()] })}>Add priority</button>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="ot-note">No justification table. Add a script to give layout engines extender glyphs and lookups for fitting lines.</p>
                )}
              </section>
            )}
          </div>
        </div>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`} role={problem ? "alert" : undefined}>
          {problem ?? (tab === "math"
            ? "Values are in font units, except the percentages. Used by formula layout such as Word's equations and LaTeX."
            : tab === "base"
              ? "Where each baseline sits, in font units, so text in different scripts lines up on one line."
              : "Lookups layout engines may turn on or off to fit a justified line, tried one priority at a time.")}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default">Save</button>
        </div>
      </form>
    </dialog>
  );
}
