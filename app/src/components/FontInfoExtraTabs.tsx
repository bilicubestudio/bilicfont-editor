// Font Info, stage 2 (M17.8): the tabs with lists of their own. Grid fitting, optical size, style set names, mark
// classes and Unicode ranges are saved with the dialog; layers and lookups change the font at once.
import { useEffect, useState } from "react";
import { engine, type FontInfo, type FontLayer, type Lookup } from "../engine";
import { GASP_LABELS, type ExtraDraft } from "../fontInfoExtra";
import { useApp } from "../store";

interface Props {
  info: FontInfo;
  draft: ExtraDraft;
  set: (d: ExtraDraft) => void;
}

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="fi-remove" title={label} aria-label={label} onClick={onClick}>×</button>
);

export function GaspTab({ info, draft, set }: Props) {
  const rows = draft.gasp;
  const update = (i: number, patch: Partial<ExtraDraft["gasp"][number]>) => set({ ...draft, gasp: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const flags = info.gaspFlags.filter((f) => GASP_LABELS[f]);
  return (
    <div className="fi-nt">
      <div className="fi-nt-head fi-gasp-row">
        <span>Up to (ppem)</span>
        {flags.map((f) => <span key={f}>{GASP_LABELS[f]}</span>)}
        <span />
      </div>
      <div className="fi-nt-list">
        {rows.map((r, i) => (
          <div className="fi-nt-row fi-gasp-row" key={i}>
            <input value={r.ppem} className="num" inputMode="numeric" aria-label="Up to pixels per em" onChange={(e) => update(i, { ppem: e.target.value })} />
            {flags.map((f) => (
              <input
                key={f}
                type="checkbox"
                aria-label={GASP_LABELS[f]}
                checked={r.flags.includes(f)}
                onChange={(e) => update(i, { flags: e.target.checked ? [...r.flags, f] : r.flags.filter((x) => x !== f) })}
              />
            ))}
            <Remove label="Remove this size" onClick={() => set({ ...draft, gasp: rows.filter((_, j) => j !== i) })} />
          </div>
        ))}
        {!rows.length && <p className="hint-inline">No table: FontForge writes its usual one.</p>}
      </div>
      <div className="fi-nt-foot">
        <button
          type="button"
          onClick={() => {
            const last = rows[rows.length - 1];
            // A first row covers every size; later ones go below the last (65535) row.
            const next = !rows.length
              ? [{ ppem: "65535", flags: ["gridfit", "antialias", "symmetric-smoothing", "gridfit+smoothing"] }]
              : [...rows.slice(0, -1), { ppem: String(Math.max(1, Math.min(Number(rows[rows.length - 2]?.ppem ?? 0) + 8, 65534))), flags: ["gridfit"] }, last];
            set({ ...draft, gasp: next });
          }}
        >
          Add size
        </button>
        <span className="hint-inline">Only TrueType (.ttf) exports use this table.</span>
      </div>
    </div>
  );
}

export function SizeTab({ info, draft, set }: Props) {
  const s = draft.size;
  const upd = (patch: Partial<ExtraDraft["size"]>) => set({ ...draft, size: { ...s, ...patch } });
  const row = (label: string, key: "designSize" | "low" | "high" | "styleId", hint?: string, unit = "pt") => (
    <div className="fi-row">
      <label htmlFor={`fi-size-${key}`}>{label}</label>
      <div className="fi-input">
        <input id={`fi-size-${key}`} className="num" inputMode="decimal" value={s[key]} placeholder={hint} disabled={!s.on} onChange={(e) => upd({ [key]: e.target.value })} />
        {unit && <span className="hint-inline">{unit}</span>}
      </div>
    </div>
  );
  return (
    <div className="fi-grid">
      <label className="fi-row fi-check">
        <span />
        <span className="fi-checkbox">
          <input type="checkbox" checked={s.on} onChange={(e) => upd({ on: e.target.checked, designSize: s.designSize || "10" })} />
          Write a size feature
        </span>
      </label>
      {row("Design size", "designSize")}
      {row("Smallest size", "low", "no range")}
      {row("Largest size", "high", "no range")}
      {row("Style ID", "styleId", "0", "")}
      <div className="fi-nt fi-size-names">
        <div className="fi-nt-head fi-lang-row"><span>Language</span><span>Style name</span><span /></div>
        <div className="fi-nt-list">
          {s.names.map((n, i) => (
            <div className="fi-nt-row fi-lang-row" key={i}>
              <select value={n.language} aria-label="Language" disabled={!s.on} onChange={(e) => upd({ names: s.names.map((x, j) => (j === i ? { ...x, language: e.target.value } : x)) })}>
                {[...new Set([n.language, ...info.languages])].map((l) => <option key={l}>{l}</option>)}
              </select>
              <input value={n.value} aria-label="Style name" disabled={!s.on} onChange={(e) => upd({ names: s.names.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
              <Remove label="Remove this name" onClick={() => upd({ names: s.names.filter((_, j) => j !== i) })} />
            </div>
          ))}
        </div>
        <div className="fi-nt-foot">
          <button type="button" disabled={!s.on} onClick={() => upd({ names: [...s.names, { language: "English (US)", value: "" }] })}>Add name</button>
          <span className="hint-inline">A size range needs a style name, such as Text or Display.</span>
        </div>
      </div>
    </div>
  );
}

export function StyleSetTab({ info, draft, set }: Props) {
  const rows = draft.styleSets;
  const upd = (i: number, patch: Partial<(typeof rows)[number]>) => set({ ...draft, styleSets: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <div className="fi-nt">
      <div className="fi-nt-head fi-ss-row"><span>Language</span><span>Set</span><span>Name</span><span /></div>
      <div className="fi-nt-list">
        {rows.map((r, i) => (
          <div className="fi-nt-row fi-ss-row" key={i}>
            <select value={r.language} aria-label="Language" onChange={(e) => upd(i, { language: e.target.value })}>
              {[...new Set([r.language, ...info.languages])].map((l) => <option key={l}>{l}</option>)}
            </select>
            <select value={r.tag} aria-label="Style set" onChange={(e) => upd(i, { tag: e.target.value })}>
              {info.styleSetTags.map((t) => <option key={t}>{t}</option>)}
            </select>
            <input value={r.value} aria-label={`Name of ${r.tag}`} onChange={(e) => upd(i, { value: e.target.value })} />
            <Remove label={`Remove the name of ${r.tag}`} onClick={() => set({ ...draft, styleSets: rows.filter((_, j) => j !== i) })} />
          </div>
        ))}
      </div>
      <div className="fi-nt-foot">
        <button
          type="button"
          onClick={() => {
            const used = new Set(rows.filter((r) => r.language === "English (US)").map((r) => r.tag));
            set({ ...draft, styleSets: [...rows, { language: "English (US)", tag: info.styleSetTags.find((t) => !used.has(t)) ?? "ss01", value: "" }] });
          }}
        >
          Add name
        </button>
      </div>
    </div>
  );
}

export function MarkClassTab({ draft, set }: Props) {
  const rows = draft.marks;
  const upd = (i: number, patch: Partial<(typeof rows)[number]>) => set({ ...draft, marks: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <div className="fi-nt">
      <div className="fi-nt-head fi-mark-row"><span>Class</span><span>Glyphs</span><span /></div>
      <div className="fi-nt-list">
        {rows.map((r, i) => (
          <div className="fi-nt-row fi-mark-row" key={i}>
            <input value={r.name} aria-label="Class name" spellCheck={false} onChange={(e) => upd(i, { name: e.target.value })} />
            <input value={r.glyphs} aria-label={`Glyphs in ${r.name || "the class"}`} spellCheck={false} onChange={(e) => upd(i, { glyphs: e.target.value })} />
            <Remove label="Remove this class" onClick={() => set({ ...draft, marks: rows.filter((_, j) => j !== i) })} />
          </div>
        ))}
      </div>
      <div className="fi-nt-foot">
        <button type="button" onClick={() => set({ ...draft, marks: [...rows, { name: `marks${rows.length + 1}`, glyphs: "" }] })}>Add class</button>
        <span className="hint-inline">Mark filtering sets are not available yet.</span>
      </div>
    </div>
  );
}

export function RangesTab({ info, draft, set }: Props) {
  const r = draft.ranges;
  const shown = r.custom ? r : info.autoOs2Ranges;
  const toggle = (list: "unicode" | "codePages", bit: number, on: boolean) =>
    set({ ...draft, ranges: { ...r, [list]: on ? [...r[list], bit] : r[list].filter((b) => b !== bit) } });
  const uni = info.unicodeRangeNames.map((name, bit) => ({ bit, name })).filter((x) => x.name !== "Reserved");
  const pages = Object.entries(info.codePageNames).map(([bit, name]) => ({ bit: Number(bit), name }));
  const list = (kind: "unicode" | "codePages", items: { bit: number; name: string }[]) => (
    <div className="fi-bits" role="group" aria-label={kind === "unicode" ? "Unicode ranges" : "Code pages"}>
      {items.map((x) => (
        <label key={x.bit} title={x.name} className={`fi-checkbox${shown[kind].includes(x.bit) ? " on" : ""}`}>
          <input type="checkbox" checked={shown[kind].includes(x.bit)} disabled={!r.custom} onChange={(e) => toggle(kind, x.bit, e.target.checked)} />
          {x.name}
        </label>
      ))}
    </div>
  );
  return (
    <div className="fi-ranges">
      <div className="fi-radio">
        <label className="fi-checkbox">
          <input type="radio" checked={!r.custom} onChange={() => set({ ...draft, ranges: { ...r, custom: false } })} /> From the font's characters
        </label>
        <label className="fi-checkbox">
          <input
            type="radio"
            checked={r.custom}
            onChange={() => set({ ...draft, ranges: { custom: true, unicode: [...shown.unicode], codePages: [...shown.codePages] } })}
          />{" "}
          Chosen here
        </label>
      </div>
      <h3>Unicode ranges ({shown.unicode.length})</h3>
      {list("unicode", uni)}
      <h3>Code pages ({shown.codePages.length})</h3>
      {list("codePages", pages)}
    </div>
  );
}

/** Font Info → Layers: changes at once, each an undo step. */
export function LayersTab({ fontId, layers, onLayers }: { fontId: string; layers: FontLayer[]; onLayers: (l: FontLayer[]) => void }) {
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [name, setName] = useState("");
  const [background, setBackground] = useState(true);
  const taken = layers.some((l) => l.name === name.trim());
  const add = async () => {
    const r = await run("Adding a layer", () => engine.addLayer(fontId, name.trim(), background));
    if (r) {
      setHistory(fontId, r.history);
      onLayers(r.layers);
      setName("");
    }
  };
  const remove = async (layer: string) => {
    const r = await run("Removing a layer", () => engine.removeLayer(fontId, layer));
    if (r) {
      setHistory(fontId, r.history);
      onLayers(r.layers);
    }
  };
  return (
    <div className="fi-nt">
      <div className="fi-nt-head fi-layer-row"><span>Layer</span><span>Kind</span><span /></div>
      <div className="fi-nt-list">
        {layers.map((l) => (
          <div className="fi-nt-row fi-layer-row" key={l.name}>
            <span>{l.name === "Fore" ? "Fore (the outline)" : l.name}</span>
            <span className="hint-inline">{l.background ? "Background" : "Foreground"}</span>
            {l.builtIn ? <span /> : <Remove label={`Remove layer ${l.name}`} onClick={() => remove(l.name)} />}
          </div>
        ))}
      </div>
      <div className="fi-nt-foot">
        <input value={name} placeholder="New layer name" aria-label="New layer name" onChange={(e) => setName(e.target.value)} />
        <label className="fi-checkbox">
          <input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} /> Background
        </label>
        <button type="button" disabled={!name.trim() || taken} title={taken ? "A layer has that name" : undefined} onClick={add}>Add layer</button>
      </div>
    </div>
  );
}

/** Font Info → Lookups: the list, with Remove (at once, an undo step). */
export function LookupsTab({ fontId }: { fontId: string }) {
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const [lookups, setLookups] = useState<Lookup[] | null>(null);
  useEffect(() => {
    engine.features(fontId).then((r) => setLookups(r.lookups)).catch(() => setLookups([]));
  }, [fontId]);
  const remove = async (name: string) => {
    const r = await run("Removing a lookup", () => engine.removeLookups(fontId, [name]));
    if (r) {
      setHistory(fontId, r.history);
      setLookups(r.lookups);
    }
  };
  if (!lookups) return <p className="hint-inline">Reading lookups…</p>;
  if (!lookups.length) return <p className="hint-inline">The font has no lookups.</p>;
  return (
    <div className="fi-nt">
      <div className="fi-nt-head fi-lookup-row"><span>Table</span><span>Lookup</span><span>Features</span><span /></div>
      <div className="fi-nt-list">
        {lookups.map((l) => (
          <div className="fi-nt-row fi-lookup-row" key={l.name} title={`${l.type}, ${l.subtables.length} subtable${l.subtables.length === 1 ? "" : "s"}`}>
            <span className="hint-inline">{l.table}</span>
            <span className="fi-ellipsis">{l.name}</span>
            <span className="fi-ellipsis">{l.features.map((f) => f.tag).join(", ") || "—"}</span>
            <Remove label={`Remove lookup ${l.name}`} onClick={() => remove(l.name)} />
          </div>
        ))}
      </div>
    </div>
  );
}
