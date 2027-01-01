// Element → Font info: the font's names, metrics, OS/2 values, name table, comment and FONTLOG in one tabbed dialog,
// saved as one undo step (M17.7); grid fitting, optical size, style sets, mark classes, Unicode ranges, WOFF, layers
// and lookups (M17.8).
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type FontInfo, type SfntName } from "../engine";
import { choicesFor, diffDraft, PANOSE_LABELS, TABS, toDraft, type Draft, type Field } from "../fontInfoForm";
import { diffExtra, toExtraDraft, type ExtraDraft } from "../fontInfoExtra";
import { useApp } from "../store";
import { GaspTab, LayersTab, LookupsTab, MarkClassTab, RangesTab, SizeTab, StyleSetTab } from "./FontInfoExtraTabs";

export const useFontInfoDialog = create<{ open: boolean; tab: string; show: (open: boolean, tab?: string) => void }>((set) => ({
  open: false,
  tab: "names",
  show: (open, tab) => set((s) => ({ open, tab: tab ?? s.tab })),
}));

function extraTab(kind: string, props: { info: FontInfo; draft: ExtraDraft; set: (d: ExtraDraft) => void }) {
  if (kind === "gasp") return <GaspTab {...props} />;
  if (kind === "size") return <SizeTab {...props} />;
  if (kind === "stylesets") return <StyleSetTab {...props} />;
  if (kind === "marks") return <MarkClassTab {...props} />;
  if (kind === "ranges") return <RangesTab {...props} />;
  return null;
}

export default function FontInfoDialog() {
  const open = useFontInfoDialog((s) => s.open);
  const tab = useFontInfoDialog((s) => s.tab);
  const show = useFontInfoDialog((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const ref = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [extra, setExtra] = useState<ExtraDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const grid = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid : undefined));
  const glyphNames = useMemo(() => new Set((grid?.glyphs ?? []).map((g) => g.name)), [grid]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open && fontId) {
      setError(null);
      setInfo(null);
      setDraft(null);
      setExtra(null);
      engine
        .fullFontInfo(fontId)
        .then((r) => {
          setInfo(r);
          setDraft(toDraft(r));
          setExtra(toExtraDraft(r));
        })
        .catch((e) => setError(String((e as Error).message ?? e)));
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, fontId]);

  const close = () => show(false);
  const main = info && draft ? diffDraft(info, draft) : { changes: {}, problem: null };
  const more = info && extra ? diffExtra(info, extra, glyphNames) : { changes: {}, problem: null };
  const changes = { ...main.changes, ...more.changes };
  const problem = main.problem ?? more.problem;
  const dirty = Object.keys(changes).length > 0;
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];

  const submit = async () => {
    if (!fontId || !dirty || problem) return;
    const r = await run("Changing font info", () => engine.setFullFontInfo(fontId, changes));
    if (r) {
      setHistory(fontId, r.history);
      close();
    }
  };
  const setValue = (key: string, value: string | boolean) => draft && setDraft({ ...draft, values: { ...draft.values, [key]: value } });
  const setName = (i: number, patch: Partial<SfntName>) =>
    draft && setDraft({ ...draft, names: draft.names.map((n, j) => (j === i ? { ...n, ...patch } : n)) });

  const field = (f: Field) => {
    const v = draft?.values[f.key];
    const id = `fi-${f.key}`;
    if (f.kind === "bool") {
      return (
        <label className="fi-row fi-check" key={f.key} title={f.title}>
          <span />
          <span className="fi-checkbox">
            <input type="checkbox" checked={!!v} disabled={!draft} onChange={(e) => setValue(f.key, e.target.checked)} />
            {f.label}
          </span>
        </label>
      );
    }
    if (f.kind === "longtext") {
      return (
        <label className="fi-long" key={f.key} title={f.title}>
          {current.fields!.length > 1 && <span>{f.label}</span>}
          <textarea value={String(v ?? "")} disabled={!draft} aria-label={f.label} onChange={(e) => setValue(f.key, e.target.value)} />
        </label>
      );
    }
    return (
      <div className="fi-row" key={f.key} title={f.title}>
        <label htmlFor={id}>{f.label}</label>
        <div className="fi-input">
          {f.kind === "choice" ? (
            <select id={id} value={String(v ?? "")} disabled={!draft} onChange={(e) => setValue(f.key, e.target.value)}>
              {choicesFor(f, String(v ?? "")).map((o) => (
                <option key={o.value} value={String(o.value)}>{o.label}</option>
              ))}
            </select>
          ) : (
            <input
              id={id}
              value={String(v ?? "")}
              placeholder={f.placeholder}
              disabled={!draft}
              inputMode={f.kind === "text" || f.kind === "optstr" ? undefined : "decimal"}
              className={f.key === "vendor" ? "short" : f.kind === "text" || f.kind === "optstr" ? undefined : "num"}
              onChange={(e) => setValue(f.key, e.target.value)}
            />
          )}
          {f.offset && (
            <label className="fi-offset" title="Add the value to the font's bounding box instead of using it as it is">
              <input type="checkbox" checked={!!draft?.values[f.offset]} disabled={!draft} onChange={(e) => setValue(f.offset!, e.target.checked)} />
              Relative
            </label>
          )}
        </div>
      </div>
    );
  };

  const panose = () => (
    <div className="fi-grid">
      {PANOSE_LABELS.map((label, i) => (
        <div className="fi-row" key={label}>
          <label htmlFor={`fi-panose-${i}`}>{label}</label>
          <div className="fi-input">
            <input
              id={`fi-panose-${i}`}
              className="num"
              inputMode="numeric"
              value={draft?.panose[i] ?? ""}
              disabled={!draft}
              onChange={(e) => draft && setDraft({ ...draft, panose: draft.panose.map((p, j) => (j === i ? e.target.value : p)) })}
            />
          </div>
        </div>
      ))}
    </div>
  );

  const names = () => (
    <div className="fi-nt">
      <div className="fi-nt-head">
        <span>Language</span>
        <span>Entry</span>
        <span>Value</span>
        <span />
      </div>
      <div className="fi-nt-list">
        {draft?.names.map((n, i) => (
          <div className={`fi-nt-row${info?.derivedNameIds.includes(n.id) && n.language === "English (US)" ? " derived" : ""}`} key={i}>
            <select value={n.language} aria-label="Language" onChange={(e) => setName(i, { language: e.target.value })}>
              {[...new Set([n.language, ...(info?.languages ?? [])])].map((l) => <option key={l}>{l}</option>)}
            </select>
            <select value={n.id} aria-label="Entry" onChange={(e) => setName(i, { id: e.target.value })}>
              {(info?.nameIds ?? [n.id]).map((id) => <option key={id}>{id}</option>)}
            </select>
            <input value={n.value} aria-label={`${n.id} (${n.language})`} onChange={(e) => setName(i, { value: e.target.value })} />
            <button type="button" className="fi-remove" title="Leave this entry out" aria-label={`Remove ${n.id}`} onClick={() => draft && setDraft({ ...draft, names: draft.names.filter((_, j) => j !== i) })}>
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="fi-nt-foot">
        <button
          type="button"
          disabled={!draft}
          onClick={() => {
            if (!draft || !info) return;
            const used = new Set(draft.names.filter((n) => n.language === "English (US)").map((n) => n.id));
            const id = info.nameIds.find((x) => !used.has(x)) ?? "Designer";
            setDraft({ ...draft, names: [...draft.names, { language: "English (US)", id, value: "" }] });
          }}
        >
          Add entry
        </button>
        <span className="hint-inline">Family, full name, version and PostScript name follow the Names tab unless changed here.</span>
      </div>
    </div>
  );

  return (
    <dialog ref={ref} className="dialog font-info-dialog" onClose={close} aria-labelledby="font-info-title">
      <h2 id="font-info-title">Font info</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="fi-body">
          <nav className="fi-tabs" aria-label="Font info sections">
            {TABS.map((t) => (
              <button type="button" key={t.id} className={t.id === current.id ? "on" : undefined} aria-current={t.id === current.id ? "page" : undefined} onClick={() => show(true, t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <section className={`fi-page fi-${current.id}`}>
            {current.note && <p className="hint">{current.note}</p>}
            {current.special === "panose" ? panose()
              : current.special === "names" ? names()
              : current.special === "layers" ? (info && fontId ? <LayersTab fontId={fontId} layers={info.layers} onLayers={(layers) => setInfo({ ...info, layers })} /> : null)
              : current.special === "lookups" ? (fontId ? <LookupsTab fontId={fontId} /> : null)
              : current.special ? (info && extra ? extraTab(current.special, { info, draft: extra, set: setExtra }) : null)
              : <div className="fi-grid">{current.fields!.map(field)}</div>}
            {current.id === "general" && info?.created && (
              <div className="fi-row fi-readonly">
                <span>Created</span>
                <span>{info.created}</span>
              </div>
            )}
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
