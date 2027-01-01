// Element → Glyph info: one glyph's extra Unicode values, GDEF class, comment, substitutions and positionings,
// ligature carets and the glyphs that use it, saved as one undo step (M17.9).
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { engine } from "../engine";
import { formatUnicode } from "../glyphNames";
import {
  diffDraft, GLYPH_CLASSES, KIND_LABELS, lookupLabel, newEntry, toDraft, USED_LABELS,
  type Draft, type EntryDraft, type GlyphClass, type GlyphInfo,
} from "../glyphInfoForm";
import { useApp } from "../store";

const TABS = [
  { id: "unicode", label: "Unicode and class" },
  { id: "comment", label: "Comment" },
  { id: "subs", label: "Substitutions" },
  { id: "carets", label: "Ligature carets" },
  { id: "used", label: "Used by" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export const useGlyphInfoDialog = create<{ open: boolean; tab: Tab; name: string | null; show: (open: boolean, name?: string | null, tab?: Tab) => void }>((set) => ({
  open: false,
  tab: "unicode",
  name: null,
  show: (open, name, tab) => set((s) => ({ open, name: name === undefined ? s.name : name, tab: tab ?? s.tab })),
}));

/** Open Glyph info for the glyph being edited, else the one picked in the grid. */
export function openGlyphInfo(tab?: Tab) {
  const s = useApp.getState();
  const doc = s.activeId ? s.docs[s.activeId] : undefined;
  const name = doc?.editing ?? s.selectedGlyph;
  if (!name) {
    useApp.setState({ error: "Pick a glyph first: Glyph info shows one glyph." });
    return;
  }
  useGlyphInfoDialog.getState().show(true, name, tab);
}

export default function GlyphInfoDialog() {
  const { open, tab, name, show } = useGlyphInfoDialog();
  const fontId = useApp((s) => s.activeId);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const grid = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid : undefined));
  const glyphNames = useMemo(() => new Set((grid?.glyphs ?? []).map((g) => g.name)), [grid]);
  const ref = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<GlyphInfo | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && fontId && name) {
      setError(null);
      setInfo(null);
      setDraft(null);
      engine
        .glyphInfo(fontId, name)
        .then((r) => {
          setInfo(r);
          setDraft(toDraft(r));
        })
        .catch((e) => setError(String((e as Error).message ?? e)));
      if (!d.open) d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, fontId, name]);

  const close = () => show(false);
  const { changes, problem } = info && draft ? diffDraft(info, draft, glyphNames) : { changes: {}, problem: null };
  const dirty = Object.keys(changes).length > 0;
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const patch = (p: Partial<Draft>) => draft && setDraft({ ...draft, ...p });
  const setEntry = (i: number, p: Partial<EntryDraft>) =>
    draft && setDraft({ ...draft, entries: draft.entries.map((e, j) => (j === i ? { ...e, ...p } : e)) });

  const submit = async () => {
    if (!fontId || !name || !dirty || problem) return;
    const r = await run("Changing glyph info", () => engine.setGlyphInfo(fontId, name, changes));
    if (r) {
      setHistory(fontId, r.history);
      close();
    }
  };

  const unicodeTab = () => (
    <div className="fi-grid">
      <div className="fi-row fi-readonly">
        <span>Unicode</span>
        <span>{info?.unicode != null ? `U+${formatUnicode(info.unicode)} ${String.fromCodePoint(info.unicode)}` : "None"}</span>
      </div>
      <label className="fi-long gi-alt">
        <span>Extra Unicode values, one per line</span>
        <textarea value={draft?.alt ?? ""} disabled={!draft} spellCheck={false} placeholder="0251"
          onChange={(e) => patch({ alt: e.target.value })} />
      </label>
      <p className="hint">The glyph also stands for these characters. Add a variation selector after a space, such as 0061 FE00.</p>
      <div className="fi-row">
        <label htmlFor="gi-class">Glyph class</label>
        <div className="fi-input">
          <select id="gi-class" value={draft?.glyphClass ?? "automatic"} disabled={!draft} onChange={(e) => patch({ glyphClass: e.target.value as GlyphClass })}>
            {GLYPH_CLASSES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
      </div>
      <p className="hint">Written to the GDEF table. Automatic lets the app decide from the glyph's name and anchors.</p>
    </div>
  );

  const subsTab = () => {
    const kinds = new Map(info?.subtables.map((s) => [s.subtable, s]) ?? []);
    const pairs = info?.posSubs.filter((e) => e.kind === "pair").length ?? 0;
    const taken = draft?.entries.map((e) => e.subtable) ?? [];
    return (
      <div className="fi-nt">
        <div className="fi-nt-head gi-sub-row">
          <span>Lookup</span>
          <span>Change</span>
          <span>Glyphs or values</span>
          <span />
        </div>
        <div className="fi-nt-list">
          {draft?.entries.map((e, i) => {
            const kind = kinds.get(e.subtable)?.kind ?? "single";
            return (
              <div className="fi-nt-row gi-sub-row" key={i}>
                <select value={e.subtable} aria-label="Lookup" title={kinds.get(e.subtable)?.lookup}
                  onChange={(ev) => setEntry(i, { subtable: ev.target.value })}>
                  {info?.subtables.filter((s) => s.subtable === e.subtable || !taken.includes(s.subtable)).map((s) => (
                    <option key={s.subtable} value={s.subtable}>{lookupLabel(s.lookup)}</option>
                  ))}
                </select>
                <span className="gi-kind">{KIND_LABELS[kind]}</span>
                {kind === "position" ? (
                  <span className="gi-values">
                    {["X", "Y", "Advance X", "Advance Y"].map((label, k) => (
                      <input key={label} className="num" inputMode="decimal" aria-label={label} title={label} value={e.value[k]}
                        onChange={(ev) => setEntry(i, { value: e.value.map((v, j) => (j === k ? ev.target.value : v)) })} />
                    ))}
                  </span>
                ) : (
                  <input value={e.glyphs} spellCheck={false} aria-label="Glyph names" placeholder="Glyph names, separated by spaces"
                    onChange={(ev) => setEntry(i, { glyphs: ev.target.value })} />
                )}
                <button type="button" className="fi-remove" title="Remove this entry" aria-label="Remove entry"
                  onClick={() => draft && setDraft({ ...draft, entries: draft.entries.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </div>
            );
          })}
          {draft && draft.entries.length === 0 && <p className="dock-hint">No substitutions or positionings. Add one to use a lookup from the Features.</p>}
        </div>
        <div className="fi-nt-foot">
          <button type="button" disabled={!draft || !info || !newEntry(info, taken)}
            title={info && !info.subtables.length ? "The font has no single, alternate, multiple, ligature or positioning lookups yet" : undefined}
            onClick={() => {
              const e = info && draft && newEntry(info, taken);
              if (e && draft) setDraft({ ...draft, entries: [...draft.entries, e] });
            }}>
            Add entry
          </button>
          <span className="hint-inline">
            {pairs ? `Also in ${pairs} kerning ${pairs === 1 ? "pair" : "pairs"}, changed in the Kerning panel.` : "Kerning pairs are changed in the Kerning panel."}
          </span>
        </div>
      </div>
    );
  };

  const caretsTab = () => (
    <div className="fi-grid">
      <div className="fi-row">
        <label htmlFor="gi-carets">Caret positions</label>
        <div className="fi-input">
          <input id="gi-carets" value={draft?.carets ?? ""} disabled={!draft} spellCheck={false} placeholder="None"
            onChange={(e) => patch({ carets: e.target.value })} />
        </div>
      </div>
      <p className="hint">
        Where the text cursor may stop inside a ligature, in font units from the left, separated by spaces: one between each
        pair of parts (fi has one). Advance width is {info ? Math.round(info.width) : "…"}.
      </p>
    </div>
  );

  const usedTab = () => (
    <div className="fi-nt">
      <div className="fi-nt-head gi-used-row">
        <span>Glyph</span>
        <span>Uses it</span>
      </div>
      <div className="fi-nt-list">
        {info?.usedBy.map((u, i) => (
          <div className="fi-nt-row gi-used-row" key={i}>
            <button type="button" className="gi-glyph-link" title={`Show the glyph info of ${u.glyph}`} onClick={() => show(true, u.glyph)}>
              {u.glyph}
            </button>
            <span className="fi-ellipsis" title={u.subtable}>{USED_LABELS[u.how] ?? u.how}{u.subtable ? `, ${lookupLabel(u.subtable.replace(/ subtable$/, ""))}` : ""}</span>
          </div>
        ))}
        {info && info.usedBy.length === 0 && <p className="dock-hint">No other glyph uses {info.name}.</p>}
      </div>
    </div>
  );

  return (
    <dialog ref={ref} className="dialog font-info-dialog glyph-info-dialog" onClose={close} aria-labelledby="glyph-info-title">
      <h2 id="glyph-info-title">Glyph info{name ? `: ${name}` : ""}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="fi-body">
          <nav className="fi-tabs" aria-label="Glyph info sections">
            {TABS.map((t) => (
              <button type="button" key={t.id} className={t.id === current.id ? "on" : undefined} aria-current={t.id === current.id ? "page" : undefined} onClick={() => show(true, undefined, t.id)}>
                {t.label}
                {t.id === "used" && info ? <span className="gi-count">{info.usedBy.length}</span> : null}
              </button>
            ))}
          </nav>
          <section className={`fi-page gi-${current.id}`}>
            {current.id === "unicode" ? unicodeTab()
              : current.id === "comment" ? (
                <label className="fi-long">
                  <textarea value={draft?.comment ?? ""} disabled={!draft} aria-label="Comment" placeholder="Notes about this glyph, saved with the font"
                    onChange={(e) => patch({ comment: e.target.value })} />
                </label>
              )
              : current.id === "subs" ? subsTab()
              : current.id === "carets" ? caretsTab()
              : usedTab()}
          </section>
        </div>
        <p className={`dock-hint${problem || error ? " dialog-warning" : ""}`}>{problem ?? error ?? "\u00a0"}</p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!dirty || !!problem}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
