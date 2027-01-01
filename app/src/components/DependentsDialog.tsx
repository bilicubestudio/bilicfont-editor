// Show dependents (M18.1): the glyphs that use a glyph as a component (directly or through another component) and
// the substitutions and ligatures that name it. Each one opens; Select in grid picks them all.
import { useEffect, useRef, useState } from "react";
import { engine } from "../engine";
import { useDependents } from "../references";
import { useApp } from "../store";

interface Dependents {
  components: { glyph: string; via: string | null }[];
  substitutions: { glyph: string; how: string; subtable?: string }[];
}

const HOW: Record<string, string> = { ligature: "ligature", single: "substitution", alternate: "alternate", multiple: "multiple substitution" };

export default function DependentsDialog() {
  const name = useDependents((s) => s.name);
  const show = useDependents((s) => s.show);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const openGlyph = useApp((s) => s.openGlyph);
  const [data, setData] = useState<Dependents | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const fontId = doc?.summary.id;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (name && !d.open) d.showModal();
    if (!name && d.open) d.close();
  }, [name]);

  useEffect(() => {
    setData(null);
    if (!name || !fontId) return;
    engine.dependents(fontId, name).then(setData).catch(() => setData({ components: [], substitutions: [] }));
  }, [name, fontId, doc?.changes]);

  if (!doc) return null;
  const all = data ? [...new Set([...data.components.map((c) => c.glyph), ...data.substitutions.map((s) => s.glyph)])] : [];
  const go = (g: string) => {
    show(null);
    openGlyph(g);
  };
  const select = () => {
    show(null);
    useApp.getState().setView("glyphs");
    useApp.getState().setGridSelection({ selection: all, primary: all[0], anchor: all[0] });
  };

  return (
    <dialog ref={ref} className="dialog deps-dialog" onClose={() => show(null)} aria-labelledby="deps-title">
      <h2 id="deps-title">Dependents of {name}</h2>
      {!data ? (
        <p className="hint">Looking…</p>
      ) : !all.length ? (
        <p className="hint">No glyph uses {name}: it is in no component, substitution or ligature.</p>
      ) : (
        <div className="deps-lists">
          {data.components.length ? (
            <section>
              <h3>As a component</h3>
              <ul>
                {data.components.map((c) => (
                  <li key={c.glyph}>
                    <button className="link" onClick={() => go(c.glyph)}>{c.glyph}</button>
                    {c.via ? <span className="hint-inline"> through {c.via}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.substitutions.length ? (
            <section>
              <h3>In substitutions</h3>
              <ul>
                {data.substitutions.map((s, i) => (
                  <li key={`${s.glyph}${i}`}>
                    <button className="link" onClick={() => go(s.glyph)}>{s.glyph}</button>
                    <span className="hint-inline"> {HOW[s.how] ?? s.how}{s.subtable ? `, ${s.subtable}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
      <div className="dialog-buttons">
        <button onClick={select} disabled={!all.length}>Select in grid</button>
        <button className="default" onClick={() => show(null)} autoFocus>Close</button>
      </div>
    </dialog>
  );
}
