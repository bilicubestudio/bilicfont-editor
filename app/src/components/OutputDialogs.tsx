// File > Proof / Print and File > Export collection (.ttc) (M19.3).
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { fontChoiceLabel } from "../betweenFonts";
import { engine, type PageSize, type ProofKind } from "../engine";
import { collectionName, parseSizes, PROOF_TEXT, ttcMessage } from "../output";
import { useApp } from "../store";

export const useProofDialog = create<{ fontId: string | null; open: (fontId: string | null) => void }>((set) => ({
  fontId: null,
  open: (fontId) => set({ fontId }),
}));
export const useTtcDialog = create<{ fontId: string | null; open: (fontId: string | null) => void }>((set) => ({
  fontId: null,
  open: (fontId) => set({ fontId }),
}));

function useModal(open: boolean, onOpen: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      onOpen();
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

const KINDS: { kind: ProofKind; label: string; hint: string }[] = [
  { kind: "text", label: "Your text", hint: "The text below, kerned and wrapped, at each size." },
  { kind: "glyphs", label: "Glyph chart", hint: "Every glyph of the font in a chart, at one size." },
  { kind: "waterfall", label: "Waterfall", hint: "The glyphs at many sizes, small to large." },
];
let lastProof = { kind: "text" as ProofKind, size: "24", sizes: "12, 18, 24, 36, 48", water: "8, 10, 12, 14, 18, 24, 36, 48, 72", text: PROOF_TEXT, page: "a4" as PageSize };

export function ProofDialog() {
  const fontId = useProofDialog((s) => s.fontId);
  const close = () => useProofDialog.getState().open(null);
  const doc = useApp((s) => (fontId ? s.docs[fontId] : null));
  const run = useApp((s) => s.run);
  const [v, setV] = useState(lastProof);
  const ref = useModal(!!fontId, () => setV(lastProof));
  if (!fontId || !doc) return <dialog ref={ref} className="dialog" />;

  const size = Number(v.size);
  const sizes = parseSizes(v.kind === "waterfall" ? v.water : v.sizes);
  const problem =
    v.kind === "glyphs" ? (Number.isInteger(size) && size >= 4 && size <= 200 ? null : "The size is whole points from 4 to 200.")
    : sizes.problem ?? (v.kind === "text" && !v.text.trim() ? "Type the text to proof." : v.kind === "text" && v.text.length > 5000 ? "The text is at most 5000 characters." : null);
  const opts = (path?: string) => ({
    kind: v.kind,
    path,
    page: v.page,
    ...(v.kind === "glyphs" ? { size } : { sizes: sizes.sizes ?? undefined }),
    ...(v.kind === "text" ? { text: v.text } : {}),
  });
  const print = async () => {
    if (problem) return;
    lastProof = v;
    const r = await run("Making the proof", async () => {
      const out = await engine.proofPdf(fontId, opts());
      await engine.openPdf(out.path);
      return out;
    });
    if (r) {
      useApp.setState({ error: "The proof opened in your PDF viewer: print it from there." });
      close();
    }
  };
  const savePdf = async () => {
    if (problem) return;
    lastProof = v;
    const base = (doc.summary.fontName || doc.summary.familyName || "Proof").replace(/[^A-Za-z0-9_-]+/g, "");
    const path = await save({ defaultPath: `${base}-proof.pdf`, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!path) return;
    const r = await run("Saving the proof", () => engine.proofPdf(fontId, opts(path)));
    if (r) {
      useApp.setState({ error: `Saved the proof as ${path.split(/[\\/]/).pop()}.` });
      close();
    }
  };
  const hint = KINDS.find((k) => k.kind === v.kind)?.hint;

  return (
    <dialog ref={ref} className="dialog proof-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="proof-title">
      <h2 id="proof-title">Proof / Print</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          print();
        }}
      >
        <label className="field">
          <span>What to show</span>
          <select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as ProofKind })}>
            {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
        </label>
        <p className="hint">{hint}</p>
        {v.kind === "text" && (
          <label className="field">
            <span>Text</span>
            <textarea className="proof-text" value={v.text} rows={5} onChange={(e) => setV({ ...v, text: e.target.value })} spellCheck={false} />
          </label>
        )}
        {v.kind === "glyphs" ? (
          <label className="field">
            <span>Size (pt)</span>
            <input className="num" inputMode="numeric" value={v.size} onChange={(e) => setV({ ...v, size: e.target.value })} onFocus={(e) => e.target.select()} />
          </label>
        ) : (
          <label className="field">
            <span>Sizes (pt)</span>
            <input
              value={v.kind === "waterfall" ? v.water : v.sizes}
              onChange={(e) => setV(v.kind === "waterfall" ? { ...v, water: e.target.value } : { ...v, sizes: e.target.value })}
            />
          </label>
        )}
        <label className="field">
          <span>Paper</span>
          <select value={v.page} onChange={(e) => setV({ ...v, page: e.target.value as PageSize })}>
            <option value="a4">A4</option>
            <option value="letter">Letter</option>
            <option value="a5">A5</option>
            <option value="legal">Legal</option>
          </select>
        </label>
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="button" onClick={savePdf} disabled={!!problem}>Save PDF…</button>
          <button type="submit" className="default" disabled={!!problem}>Print…</button>
        </div>
      </form>
    </dialog>
  );
}

export function TtcDialog() {
  const fontId = useTtcDialog((s) => s.fontId);
  const close = () => useTtcDialog.getState().open(null);
  const docs = useApp((s) => s.docs);
  const order = useApp((s) => s.order);
  const run = useApp((s) => s.run);
  const all = order.map((id) => docs[id]?.summary).filter((s): s is NonNullable<typeof s> => !!s);
  const [picked, setPicked] = useState<string[]>([]);
  const [share, setShare] = useState(true);
  const ref = useModal(!!fontId, () => setPicked(useApp.getState().order));
  if (!fontId) return <dialog ref={ref} className="dialog" />;

  const chosen = all.filter((s) => picked.includes(s.id));
  const problem = chosen.length < 2 ? "A collection needs two or more open fonts: open the others first." : null;
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...all.map((s) => s.id)].filter((p) => p === id || picked.includes(p)));
  const submit = async () => {
    if (problem) return;
    const path = await save({ defaultPath: collectionName(chosen.map((s) => s.familyName)), filters: [{ name: "TrueType collection", extensions: ["ttc"] }] });
    if (!path) return;
    const r = await run("Exporting the collection", () => engine.exportTtc(chosen.map((s) => s.id), path, share));
    if (r) {
      useApp.setState({ error: ttcMessage(r, path) });
      close();
    }
  };

  return (
    <dialog ref={ref} className="dialog ttc-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="ttc-title">
      <h2 id="ttc-title">Export collection (.ttc)</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">The fonts go into one TrueType collection file, in this order.</p>
        <ul className="ttc-fonts">
          {all.map((s) => (
            <li key={s.id}>
              <label className="fi-checkbox">
                <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} /> {fontChoiceLabel(s, all)}
              </label>
            </li>
          ))}
        </ul>
        <label className="fi-checkbox bf-check">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Share glyphs that are the same in every font
        </label>
        <p className="hint">Export options such as hinting and extra tables are not applied to a collection.</p>
        {problem ? <p className="dialog-warning">{problem}</p> : null}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Export…</button>
        </div>
      </form>
    </dialog>
  );
}
