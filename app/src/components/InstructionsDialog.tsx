// Hints → Edit instructions and Instruction tables (M20.2): TrueType instructions written by hand. A glyph's own
// instructions, and the font-wide tables: fpgm (function definitions), prep (run at every size), cvt (the values
// instructions refer to) and the maxp limits they need. Instructions are one per line, as FontForge writes them:
// SVTCA[y-axis], PUSHB_1, then the number it pushes, MDAP[rnd]. Each Save is one undo step.
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type InstrTables } from "../engine";
import { parseCvt } from "../editor/cvt";
import { useApp } from "../store";

type Mode = { kind: "glyph"; glyph: string } | { kind: "tables" };
export const useInstructions = create<{ mode: Mode | null; show: (mode: Mode | null) => void }>((set) => ({
  mode: null,
  show: (mode) => set({ mode }),
}));

const TABS = ["prep", "fpgm", "cvt", "maxp"] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Tab, string> = { prep: "Control program (prep)", fpgm: "Functions (fpgm)", cvt: "Control values (cvt)", maxp: "Limits (maxp)" };
const MAXP: [keyof InstrTables["maxp"], string, string][] = [
  ["zones", "Zones", "1 without the twilight zone, 2 with it"],
  ["twilightPoints", "Twilight points", "Points in the twilight zone"],
  ["storage", "Storage", "Storage locations (RS and WS)"],
  ["stackDepth", "Stack depth", "Deepest the stack gets"],
  ["functionDefs", "Functions", "Function definitions (FDEF) in fpgm"],
  ["instructionDefs", "Instruction definitions", "Instruction definitions (IDEF)"],
];

export default function InstructionsDialog() {
  const mode = useInstructions((s) => s.mode);
  const show = useInstructions((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [tables, setTables] = useState<InstrTables | null>(null);
  const [tab, setTab] = useState<Tab>("prep");
  const [draft, setDraft] = useState<Record<"prep" | "fpgm" | "cvt", string>>({ prep: "", fpgm: "", cvt: "" });
  const [maxp, setMaxp] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (!mode) {
      if (dlg.open) dlg.close();
      return;
    }
    if (!fontId) return show(null);
    setProblem(null);
    let live = true;
    (async () => {
      try {
        if (mode.kind === "glyph") {
          const r = await engine.getInstructions(fontId, mode.glyph);
          if (!live) return;
          setText(r.text ?? "");
        } else {
          const t = await engine.instrTables(fontId);
          if (!live) return;
          setTables(t);
          setDraft({ prep: t.prep ?? "", fpgm: t.fpgm ?? "", cvt: (t.cvt ?? []).join("\n") });
          setMaxp(Object.fromEntries(Object.entries(t.maxp).map(([k, v]) => [k, String(v)])));
        }
        if (!dlg.open) dlg.showModal();
      } catch (e) {
        useApp.setState({ error: String((e as Error).message ?? e) });
        show(null);
      }
    })();
    return () => { live = false; };
  }, [mode, fontId, show]);

  const close = () => show(null);

  /** Run an engine call; a refusal (bad instructions, say) shows in the dialog, which stays open. */
  const attempt = async <T,>(task: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await task();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  };

  const save = async () => {
    if (!fontId || !mode) return;
    const { setHistory, bumpRevisions } = useApp.getState();
    setProblem(null);
    if (mode.kind === "glyph") {
      const r = await attempt(() => engine.setInstructions(fontId, mode.glyph, text));
      if (!r) return;
      setHistory(fontId, r.history);
      bumpRevisions(fontId, [mode.glyph]);
      return close();
    }
    const cvt = parseCvt(draft.cvt);
    if (typeof cvt === "string") { setTab("cvt"); return setProblem(cvt); }
    const limits: Record<string, number> = {};
    for (const [k, label] of MAXP) {
      const n = Number(maxp[k]);
      if (!Number.isInteger(n) || n < 0) { setTab("maxp"); return setProblem(`${label} is a whole number.`); }
      limits[k] = n;
    }
    const remove: ("prep" | "fpgm" | "cvt")[] = [];
    const change: Parameters<typeof engine.setInstrTables>[1] = { maxp: limits };
    for (const t of ["prep", "fpgm"] as const) {
      if (draft[t].trim()) change[t] = draft[t];
      else if (tables?.[t] != null) remove.push(t);
    }
    if (cvt.length) change.cvt = cvt;
    else if (tables?.cvt != null) remove.push("cvt");
    if (remove.length) change.remove = remove;
    const r = await attempt(() => engine.setInstrTables(fontId, change));
    if (!r) return;
    setHistory(fontId, r.history);
    close();
  };

  const code = (value: string, set: (v: string) => void, label: string) => (
    <textarea className="instr-code" spellCheck={false} value={value} aria-label={label} onChange={(e) => set(e.target.value)} />
  );

  const title = mode?.kind === "glyph" ? `Instructions of ${mode.glyph}` : "Instruction tables";
  return (
    <dialog ref={ref} className="dialog instructions" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="instr-title">
      <h2 id="instr-title">{title}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {mode?.kind === "glyph" ? (
          <div className="instr-body">
            {code(text, setText, "Instructions")}
          </div>
        ) : (
          <div className="instr-body instr-tables">
            <nav className="fi-tabs" aria-label="Instruction tables">
              {TABS.map((t) => (
                <button type="button" key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>
              ))}
            </nav>
            <div className="instr-page">
              {tab === "prep" && code(draft.prep, (v) => setDraft({ ...draft, prep: v }), "Control program")}
              {tab === "fpgm" && code(draft.fpgm, (v) => setDraft({ ...draft, fpgm: v }), "Function definitions")}
              {tab === "cvt" && code(draft.cvt, (v) => setDraft({ ...draft, cvt: v }), "Control values")}
              {tab === "maxp" && (
                <div className="instr-maxp">
                  {MAXP.map(([k, label, tip]) => (
                    <label key={k} title={tip}>
                      <span>{label}</span>
                      <input className="num" inputMode="numeric" value={maxp[k] ?? ""} onFocus={(e) => e.target.select()}
                        onChange={(e) => setMaxp({ ...maxp, [k]: e.target.value })} />
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ?? (mode?.kind === "glyph" || tab === "prep" || tab === "fpgm"
            ? "One instruction or pushed number per line, as in SVTCA[y-axis], PUSHB_1, 0, MDAP[rnd]. Leave it empty to remove them."
            : tab === "cvt"
              ? "One number per line, in font units. Instructions refer to them by position: the first line is value 0."
              : `Limits the font's instructions must stay within. ${tables?.instructedGlyphs ?? 0} glyphs have instructions.`)}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default">Save</button>
        </div>
      </form>
    </dialog>
  );
}
