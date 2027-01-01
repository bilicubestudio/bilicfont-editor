// View > Combinations (M19.6): every mark on every base it attaches to, per anchor class (anchored pairs), and the
// font's ligatures with their components. Read-only previews; each entry opens its glyph.
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type AnchorClassPairs, type LigatureEntry } from "../engine";
import { useApp } from "../store";

export type CombinationTab = "anchors" | "ligatures";

export const useCombinations = create<{ tab: CombinationTab | null; open: (tab: CombinationTab | null) => void }>((set) => ({
  tab: null,
  open: (tab) => set({ tab }),
}));

/** More tiles than this are cut off, with a note: a big font can pair hundreds of marks with hundreds of bases. */
const MAX_TILES = 300;

function Outline({ d, dx = 0, dy = 0, className }: { d?: string; dx?: number; dy?: number; className?: string }) {
  if (!d) return null;
  return <path className={className} d={d} transform={`translate(${dx} ${-dy}) scale(1,-1)`} />;
}

export default function CombinationsDialog() {
  const tab = useCombinations((s) => s.tab);
  const open = useCombinations((s) => s.open);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const openGlyph = useApp((s) => s.openGlyph);
  const ref = useRef<HTMLDialogElement>(null);
  const [classes, setClasses] = useState<AnchorClassPairs[] | null>(null);
  const [ligatures, setLigatures] = useState<LigatureEntry[] | null>(null);
  const [anchorClass, setAnchorClass] = useState("");
  const [mark, setMark] = useState("");
  const [find, setFind] = useState("");
  const fontId = doc?.summary.id;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (tab && !d.open) d.showModal();
    if (!tab && d.open) d.close();
  }, [tab]);

  useEffect(() => {
    if (!tab || !fontId) return;
    engine.anchorPairs(fontId).then((r) => setClasses(r.classes)).catch(() => setClasses([]));
    engine.ligatures(fontId).then((r) => setLigatures(r.ligatures)).catch(() => setLigatures([]));
  }, [tab, fontId, doc?.changes]);

  const current = classes?.find((c) => c.anchorClass === anchorClass) ?? classes?.find((c) => c.bases.length && c.marks.length) ?? classes?.[0];
  useEffect(() => setMark(""), [current?.anchorClass]);
  useEffect(() => setFind(""), [tab]);

  const glyphs = doc?.grid?.glyphs;
  const byName = useMemo(() => new Map((glyphs ?? []).map((g) => [g.name, g])), [glyphs]);
  if (!doc) return null;
  const ascent = doc.grid?.ascent ?? doc.summary.ascent;
  const descent = doc.grid?.descent ?? doc.summary.descent;
  const em = ascent + descent;

  const go = (g: string) => {
    open(null);
    openGlyph(g);
  };

  const q = find.trim().toLowerCase();
  const marks = current ? current.marks.filter((m) => !mark || m.glyph === mark) : [];
  const bases = current ? current.bases.filter((b) => !q || b.glyph.toLowerCase().includes(q)) : [];
  const tiles = bases.flatMap((b) => marks.map((m) => ({ b, m })));
  const ligs = (ligatures ?? []).filter((l) => !q || l.glyph.toLowerCase().includes(q) || l.components.some((c) => c.toLowerCase().includes(q)) || l.features.includes(q));
  const shown = tiles.slice(0, MAX_TILES);

  return (
    <dialog ref={ref} className="dialog combos-dialog" onClose={() => open(null)} aria-labelledby="combos-title">
      <h2 id="combos-title">Combinations</h2>
      <div className="combos-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "anchors"} className={tab === "anchors" ? "on" : ""} onClick={() => open("anchors")}>
          Anchored pairs
        </button>
        <button role="tab" aria-selected={tab === "ligatures"} className={tab === "ligatures" ? "on" : ""} onClick={() => open("ligatures")}>
          Ligatures
        </button>
      </div>

      {tab === "anchors" ? (
        !classes ? (
          <p className="hint">Loading…</p>
        ) : !current ? (
          <p className="hint">This font has no anchors. Add base anchors to letters and mark anchors to accents in the glyph editor, then each accent shows here on each letter.</p>
        ) : (
          <>
            <div className="combos-bar">
              <label className="field">
                <span>Anchor</span>
                <select value={current.anchorClass} onChange={(e) => setAnchorClass(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c.anchorClass} value={c.anchorClass}>
                      {c.anchorClass} ({c.bases.length} × {c.marks.length})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Base glyph</span>
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name contains…" />
              </label>
              <label className="field">
                <span>Mark</span>
                <select value={mark} onChange={(e) => setMark(e.target.value)} disabled={current.marks.length < 2}>
                  <option value="">All marks</option>
                  {current.marks.map((m) => (
                    <option key={m.glyph} value={m.glyph}>{m.glyph}</option>
                  ))}
                </select>
              </label>
            </div>
            {!tiles.length ? (
              <p className="hint">
                {q && current.bases.length ? `No base glyph name contains "${find.trim()}".` : current.bases.length ? `No mark attaches to ${current.anchorClass}: give an accent a mark anchor with that name.` : `No glyph has a base anchor ${current.anchorClass} for its marks to attach to.`}
              </p>
            ) : (
              <>
                <div className="combos-tiles">
                  {shown.map(({ b, m }) => {
                    const base = byName.get(b.glyph);
                    const w = base?.width ?? em / 2;
                    // Marks often sit above the ascender or below the descender: leave room for them.
                    const pad = em * 0.2;
                    const x0 = w / 2 - em / 2 - pad;
                    return (
                      <button key={`${b.glyph}|${m.glyph}`} className="combo-tile" onClick={() => go(b.glyph)} title={`${m.glyph} on ${b.glyph}: opens ${b.glyph}`}>
                        <svg viewBox={`${x0} ${-ascent - pad} ${em + 2 * pad} ${em + 2 * pad}`} aria-hidden="true">
                          <line className="baseline" x1={x0} x2={x0 + em + 2 * pad} y1={0} y2={0} />
                          <Outline d={base?.svgPath} />
                          <Outline d={byName.get(m.glyph)?.svgPath} dx={b.x - m.x} dy={b.y - m.y} className="mark" />
                        </svg>
                        <span className="combo-name">{b.glyph} + {m.glyph}</span>
                      </button>
                    );
                  })}
                </div>
                {tiles.length > shown.length ? <p className="hint">Showing {shown.length} of {tiles.length} pairs: pick one mark to see all of its bases.</p> : null}
              </>
            )}
          </>
        )
      ) : !ligatures ? (
        <p className="hint">Loading…</p>
      ) : !ligatures.length ? (
        <p className="hint">This font has no ligatures. Ligatures come from a ligature lookup, such as liga, set in Features or in Glyph info.</p>
      ) : (
        <>
        <div className="combos-bar">
          <label className="field">
            <span>Find</span>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Glyph, component or feature tag" />
          </label>
          <span className="hint-inline combos-count">{ligs.length === ligatures.length ? `${ligatures.length} ligatures` : `${ligs.length} of ${ligatures.length}`}</span>
        </div>
        <ul className="combos-ligatures">
          {ligs.map((l, i) => {
            const g = byName.get(l.glyph);
            const w = g?.width ?? em / 2;
            return (
              <li key={`${l.glyph}${i}`}>
                <button className="combo-lig" onClick={() => go(l.glyph)} title={`Open ${l.glyph}`}>
                  <svg viewBox={`${w / 2 - em / 2} ${-ascent} ${em} ${em}`} aria-hidden="true">
                    <Outline d={g?.svgPath} />
                  </svg>
                  <span className="combo-parts">{l.components.join(" + ")}</span>
                  <span className="combo-result">{l.glyph}</span>
                  <span className="hint-inline">{l.features.length ? l.features.join(", ") : l.lookup}</span>
                </button>
              </li>
            );
          })}
        </ul>
        </>
      )}

      <div className="dialog-buttons">
        <button className="default" onClick={() => open(null)}>Close</button>
      </div>
    </dialog>
  );
}
