import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  engine,
  EngineError,
  type DesignKit,
  type DesignResult,
  type PartInfo,
  type ProofSheet,
  type QAReport,
  type SpecField,
} from "../engine";
import { useApp, type OpenDoc } from "../store";

const ARCHETYPE_NAMES: Record<string, string> = {
  "geometric-sans": "Geometric sans",
  grotesque: "Grotesque",
  "light-extended": "Light extended",
};

function getPath(spec: Record<string, unknown> | undefined, path: string): number {
  let node: unknown = spec;
  for (const part of path.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === "number" ? node : 0;
}

/** Design Spec sliders, proof sheet, QA and recipes: the parametric side of the font. */
export default function DesignView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [kit, setKit] = useState<DesignKit | null>(null);
  const [proof, setProof] = useState<ProofSheet | null>(null);
  const [qa, setQa] = useState<QAReport | null>(null);
  const [rendering, setRendering] = useState(false);
  const [buildErrors, setBuildErrors] = useState<DesignResult["errors"]>([]);
  const [tab, setTab] = useState<"qa" | "recipes">("qa");
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++seq.current;
    const k = await engine.designkit(fontId);
    if (id !== seq.current) return;
    setKit(k);
    if (!k.enabled) return;
    setRendering(true);
    try {
      const [p, q] = await Promise.all([engine.proof(fontId), engine.qaReport(fontId)]);
      if (id !== seq.current) return;
      setProof(p);
      setQa(q);
    } finally {
      if (id === seq.current) setRendering(false);
    }
  }, [fontId]);

  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh, doc.changes]);

  const applied = (r: DesignResult | undefined) => {
    if (!r) return;
    setBuildErrors(r.errors);
    setKit(r.designkit);
    if (r.designkit.history) setHistory(fontId, r.designkit.history);
  };

  if (!kit) return <section className="design-view" />;
  if (!kit.enabled) return <DesignStart kit={kit} doc={doc} onDone={applied} />;

  return (
    <section className="design-view">
      <SpecPanel
        kit={kit}
        onChange={(change) => run("Rebuilding", () => engine.setSpec(fontId, change)).then(applied)}
      />
      <div className="design-main">
        <div className="overview-bar">
          <span className="count">
            {ARCHETYPE_NAMES[kit.archetype ?? ""] ?? kit.archetype}, {kit.order?.length ?? 0} recipes
            {kit.locked?.length ? `, ${kit.locked.length} locked` : ""}
          </span>
          <span className="spacer" />
          {rendering ? <span className="count">Rendering…</span> : null}
          {qa ? (
            <span className={`qa-score${qa.score < 90 ? " low" : ""}`} title="Average QA score of the glyphs">
              QA {qa.score}
            </span>
          ) : null}
          <button onClick={() => run("Rebuilding", () => engine.buildGlyphs(fontId)).then(applied)} title="Rebuild every unlocked glyph from its recipe">
            Rebuild all
          </button>
        </div>
        {buildErrors.length ? (
          <div className="fea-errors" role="alert">
            {buildErrors.map((e) => (
              <div key={e.glyph}>
                {e.glyph}: {e.message}
              </div>
            ))}
          </div>
        ) : null}
        <div className="proof-stage">
          {proof ? (
            <img
              className={`proof-image${rendering ? " stale" : ""}`}
              src={`data:image/png;base64,${proof.png}`}
              width={proof.width}
              height={proof.height}
              alt={`Proof sheet: ${proof.sections.map((s) => s.text).slice(0, 5).join(", ")}`}
            />
          ) : null}
          {proof?.missing.length ? <p className="proof-missing">Not in the font yet: {proof.missing.join(" ")}</p> : null}
        </div>
        <div className="design-bottom">
          <nav className="view-tabs sub" role="tablist">
            <button role="tab" aria-selected={tab === "qa"} className={tab === "qa" ? "on" : ""} onClick={() => setTab("qa")}>
              Quality {qa ? `(${qa.glyphs.filter((g) => g.issues.length).length})` : ""}
            </button>
            <button role="tab" aria-selected={tab === "recipes"} className={tab === "recipes" ? "on" : ""} onClick={() => setTab("recipes")}>
              Recipes
            </button>
          </nav>
          {tab === "qa" ? <QAList qa={qa} /> : <Recipes kit={kit} fontId={fontId} onApplied={applied} />}
        </div>
      </div>
    </section>
  );
}

function DesignStart({ kit, doc, onDone }: { kit: DesignKit; doc: OpenDoc; onDone: (r: DesignResult | undefined) => void }) {
  const [archetype, setArchetype] = useState(kit.archetypes[0] ?? "geometric-sans");
  const hasGlyphs = doc.grid?.glyphs.some((g) => !!g.svgPath) ?? false;
  const [starter, setStarter] = useState(!hasGlyphs);
  const run = useApp((s) => s.run);
  return (
    <section className="design-view empty">
      <div className="empty-panel">
        <h1>Design this font from a spec</h1>
        <p>
          A Design Spec holds the font's metrics, stem weights, contrast, width and spacing. Glyphs with a recipe are built
          from it, so changing a value updates every glyph at once.
        </p>
        <fieldset className="format-list">
          <legend>Start from</legend>
          {kit.archetypes.map((a) => (
            <label key={a} className={archetype === a ? "on" : ""}>
              <input type="radio" name="archetype" checked={archetype === a} onChange={() => setArchetype(a)} />
              <span>{ARCHETYPE_NAMES[a] ?? a}</span>
              <span />
            </label>
          ))}
        </fieldset>
        <label className="bar-check">
          <input type="checkbox" checked={starter} onChange={(e) => setStarter(e.target.checked)} />
          Add starter recipes for H O n o and their families (29 glyphs)
        </label>
        {starter && hasGlyphs ? (
          <p className="dialog-warning">The starter recipes replace the outlines of those glyphs in this font. Undo brings them back.</p>
        ) : null}
        <div className="buttons">
          <button className="default" onClick={() => run("Building", () => engine.designStart(doc.summary.id, archetype, starter)).then(onDone)}>
            Start design
          </button>
        </div>
      </div>
    </section>
  );
}

function SpecPanel({ kit, onChange }: { kit: DesignKit; onChange: (change: Record<string, number>) => void }) {
  const groups = useMemo(() => {
    const out: Record<string, SpecField[]> = {};
    for (const f of kit.fields) (out[f.group] ??= []).push(f);
    return out;
  }, [kit.fields]);
  return (
    <aside className="spec-panel">
      {Object.entries(groups).map(([group, fields]) => (
        <div key={group}>
          <h2 className="panel-head">{group}</h2>
          <div className="panel-body">
            {fields.map((f) => (
              <SpecSlider key={f.path} field={f} value={getPath(kit.spec, f.path)} onCommit={(v) => onChange({ [f.path]: v })} />
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

function SpecSlider({ field, value, onCommit }: { field: SpecField; value: number; onCommit: (v: number) => void }) {
  const [local, setLocal] = useState(value);
  const dragging = useRef(false);
  useEffect(() => {
    if (!dragging.current) setLocal(value);
  }, [value]);
  const step = field.step ?? 1;
  const decimals = step < 1 ? Math.max(0, -Math.floor(Math.log10(step))) : 0;
  const commit = () => {
    dragging.current = false;
    if (Math.abs(local - value) > step / 2) onCommit(Number(local.toFixed(decimals)));
  };
  return (
    <label className="spec-slider">
      <span className="k">{field.label}</span>
      <input
        type="number"
        className="num"
        value={Number(local.toFixed(decimals))}
        step={step}
        min={field.min}
        max={field.max}
        onChange={(e) => setLocal(Number(e.target.value))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        aria-label={field.label}
      />
      <input
        type="range"
        min={field.min}
        max={field.max}
        step={step}
        value={local}
        onPointerDown={() => (dragging.current = true)}
        onChange={(e) => setLocal(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        aria-label={`${field.label} slider`}
      />
    </label>
  );
}

function QAList({ qa }: { qa: QAReport | null }) {
  const openGlyph = useApp((s) => s.openGlyph);
  if (!qa) return <div className="design-list" />;
  const withIssues = qa.glyphs.filter((g) => g.issues.length).sort((a, b) => a.score - b.score);
  return (
    <div className="design-list">
      {withIssues.length === 0 ? (
        <p className="all-clear">
          No issues in {qa.glyphs.length} glyphs. Measured against the {qa.source === "spec" ? "Design Spec" : "font's reference glyphs"}.
        </p>
      ) : (
        <table className="problem-table">
          <tbody>
            {withIssues.map((g) => (
              <tr key={g.name}>
                <td>
                  <button className="link" onClick={() => openGlyph(g.name)}>{g.name}</button>
                </td>
                <td className={`qa-cell-score${g.score < 90 ? " low" : ""}`}>{g.score}</td>
                <td>
                  {g.issues.map((i, k) => (
                    <div key={k} className={`qa-issue ${i.severity}`}>{i.message}</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Recipes({ kit, fontId, onApplied }: { kit: DesignKit; fontId: string; onApplied: (r: DesignResult | undefined) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [parts, setParts] = useState<PartInfo[]>([]);
  const run = useApp((s) => s.run);
  const order = kit.order ?? [];
  const locked = new Set(kit.locked ?? []);
  const name = selected ?? order[0] ?? null;
  const saved = name && kit.recipes?.[name] ? JSON.stringify(kit.recipes[name], null, 2) : "";

  useEffect(() => {
    setText(saved);
    setError(null);
  }, [saved]);
  useEffect(() => {
    engine.parts(fontId).then((p) => setParts(p.builtin)).catch(() => {});
  }, [fontId]);

  const apply = async () => {
    if (!name) return;
    setError(null);
    try {
      onApplied(await engine.setRecipe(fontId, name, text));
    } catch (err) {
      setError((err as EngineError).message);
    }
  };

  return (
    <div className="recipes">
      <ul className="recipe-list">
        {order.map((g) => (
          <li key={g} className={g === name ? "on" : ""}>
            <button onClick={() => setSelected(g)}>{g}</button>
            <label title={locked.has(g) ? "Locked: rebuilding leaves it alone" : "Lock this glyph"}>
              <input
                type="checkbox"
                checked={locked.has(g)}
                onChange={(e) => run("Locking", () => engine.lockGlyphs(fontId, [g], e.target.checked)).then(onApplied)}
              />
              Lock
            </label>
          </li>
        ))}
      </ul>
      <div className="recipe-editor">
        <div className="overview-bar">
          <span className="count">{name ? `Recipe for ${name}` : "No recipes"}</span>
          <span className="spacer" />
          <button onClick={() => { setText(saved); setError(null); }} disabled={text === saved}>Revert</button>
          <button className="default" onClick={apply} disabled={!name || text === saved}>Apply</button>
        </div>
        {error ? <div className="fea-errors" role="alert">{error}</div> : null}
        <textarea className="fea-code" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Recipe" />
      </div>
      <div className="part-docs">
        {parts.map((p) => (
          <details key={p.name}>
            <summary>{p.name}</summary>
            <p>{p.doc}</p>
            <p className="params">
              {Object.entries(p.params).map(([k, v]) => (
                <span key={k}>
                  {k}
                  {v.required ? "" : ` = ${v.choices ? v.choices.join(" | ") : String(v.default)}`}
                </span>
              ))}
            </p>
          </details>
        ))}
      </div>
    </div>
  );
}
