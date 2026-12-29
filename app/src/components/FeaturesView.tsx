import { useCallback, useEffect, useState } from "react";
import { engine, EngineError, type Lookup } from "../engine";
import { useApp, type OpenDoc } from "../store";

const TYPE_NAMES: Record<string, string> = {
  gsub_single: "Single substitution",
  gsub_multiple: "Multiple substitution",
  gsub_alternate: "Alternate substitution",
  gsub_ligature: "Ligature",
  gsub_context: "Contextual substitution",
  gsub_contextchain: "Chained contextual substitution",
  gsub_reversecchain: "Reverse chained substitution",
  gpos_single: "Single positioning",
  gpos_pair: "Pair positioning",
  gpos_cursive: "Cursive attachment",
  gpos_mark2base: "Mark to base",
  gpos_mark2ligature: "Mark to ligature",
  gpos_mark2mark: "Mark to mark",
  gpos_context: "Contextual positioning",
  gpos_contextchain: "Chained contextual positioning",
};

/** OpenType features as .fea code, with the lookups FontForge built from it. */
export default function FeaturesView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [lookups, setLookups] = useState<Lookup[]>([]);
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const setHistory = useApp((s) => s.setHistory);

  const load = useCallback(async () => {
    const [f, c] = await Promise.all([engine.features(fontId), engine.featureCode(fontId)]);
    setLookups(f.lookups);
    setCode(c.code);
    setSaved(c.code);
    setErrors([]);
  }, [fontId]);

  useEffect(() => {
    load().catch(() => {});
  }, [load, doc.history]);

  const apply = async () => {
    setBusy(true);
    try {
      const r = await engine.setFeatureCode(fontId, code);
      setHistory(fontId, r.history);
      await load();
    } catch (err) {
      const e = err as EngineError;
      const list = (e.data as { errors?: string[] } | null)?.errors;
      setErrors(list?.length ? list : [e.message]);
    } finally {
      setBusy(false);
    }
  };

  const changed = code !== saved;
  const gsub = lookups.filter((l) => l.table === "GSUB");
  const gpos = lookups.filter((l) => l.table === "GPOS");

  return (
    <section className="features-view">
      <aside className="lookup-list">
        {[["Substitutions (GSUB)", gsub], ["Positioning (GPOS)", gpos]].map(([title, list]) => (
          <div key={title as string}>
            <h2 className="panel-head">{title as string}</h2>
            {(list as Lookup[]).length === 0 ? <p className="hint pad">None</p> : null}
            <ul>
              {(list as Lookup[]).map((l) => (
                <li key={l.name}>
                  <span className="tags">{l.features.map((f) => f.tag).join(" ") || "no feature"}</span>
                  <span className="kind">{TYPE_NAMES[l.type] ?? l.type}</span>
                  {l.subtables.some((s) => s.kerningClass) ? <span className="kind">Class kerning</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </aside>
      <div className="fea-editor">
        <div className="overview-bar">
          <span className="count">Feature code (.fea)</span>
          <span className="spacer" />
          <button onClick={() => { setCode(saved); setErrors([]); }} disabled={!changed || busy}>Revert</button>
          <button className="default" onClick={apply} disabled={!changed || busy} title="Rebuild every lookup from this code">
            {busy ? "Applying…" : "Apply"}
          </button>
        </div>
        {errors.length ? (
          <div className="fea-errors" role="alert">
            {errors.map((e, i) => <div key={i}>{e}</div>)}
          </div>
        ) : null}
        <textarea
          className="fea-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          aria-label="Feature code"
          placeholder={"languagesystem DFLT dflt;\n\nfeature liga {\n  sub f i by fi;\n} liga;"}
        />
      </div>
    </section>
  );
}
