// Hints → Hinting values: the PostScript Private dictionary. The autohinter and PostScript rasterizers read the blue
// zones (where round and flat letters align, overshoot included) and the main stem widths from it.
import { useEffect, useRef, useState } from "react";
import { engine, type PrivateDict } from "../engine";
import { useHintsDialog } from "../hints";
import { formatNumbers, parseNumbers } from "../hintValues";
import { useApp } from "../store";

type ArrayKey = Exclude<keyof PrivateDict, "BlueScale" | "BlueShift" | "BlueFuzz">;
type NumberKey = "BlueScale" | "BlueShift" | "BlueFuzz";

const ARRAYS: { key: ArrayKey; label: string; title: string; pairs: boolean }[] = [
  { key: "BlueValues", label: "Blue zones", pairs: true, title: "Bottom and top of each alignment zone, baseline zone first: baseline, x-height, cap height, ascender (up to 7 zones)" },
  { key: "OtherBlues", label: "Zones below the baseline", pairs: true, title: "Bottom and top of zones under the baseline, such as the descender (up to 5 zones)" },
  { key: "FamilyBlues", label: "Family blue zones", pairs: true, title: "The blue zones of the family's regular style, so its styles line up at small sizes" },
  { key: "FamilyOtherBlues", label: "Family zones below", pairs: true, title: "The zones below the baseline of the family's regular style" },
  { key: "StdVW", label: "Vertical stem", pairs: false, title: "The most common width of vertical stems, such as the stem of n" },
  { key: "StdHW", label: "Horizontal stem", pairs: false, title: "The most common width of horizontal stems, such as the bar of H" },
  { key: "StemSnapV", label: "Vertical stem widths", pairs: false, title: "Common vertical stem widths, smallest first (up to 12)" },
  { key: "StemSnapH", label: "Horizontal stem widths", pairs: false, title: "Common horizontal stem widths, smallest first (up to 12)" },
];
const NUMBERS: { key: NumberKey; label: string; title: string }[] = [
  { key: "BlueScale", label: "Blue scale", title: "Up to which size overshoot is suppressed; the default 0.039625 is about 10 pixels per em at 300 dpi" },
  { key: "BlueShift", label: "Blue shift", title: "Overshoot larger than this many units is kept at every size; default 7" },
  { key: "BlueFuzz", label: "Blue fuzz", title: "How far past a zone edge a stem still counts as in the zone; default 1" },
];

type Texts = Record<ArrayKey | NumberKey, string>;

function toTexts(p: Partial<PrivateDict>, base?: Texts): Texts {
  const out = { ...(base ?? ({} as Texts)) };
  for (const a of ARRAYS) if (p[a.key] !== undefined) out[a.key] = formatNumbers(p[a.key] as number[], a.pairs);
  for (const n of NUMBERS) if (p[n.key] !== undefined) out[n.key] = p[n.key] == null ? "" : String(p[n.key]);
  return out;
}

export default function HintsDialog() {
  const open = useHintsDialog((s) => s.open);
  const show = useHintsDialog((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const ref = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState<Texts | null>(null);
  const [texts, setTexts] = useState<Texts | null>(null);
  const [defaults, setDefaults] = useState<Record<NumberKey, number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open && fontId) {
      setError(null);
      setNote(null);
      setTexts(null);
      engine
        .privateDict(fontId)
        .then((r) => {
          const t = toTexts(r.private);
          setSaved(t);
          setTexts(t);
          setDefaults(r.defaults);
        })
        .catch((e) => setError(String((e as Error).message ?? e)));
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, fontId]);

  const close = () => show(false);
  // What would be sent: only the fields that changed, each checked first.
  const changes = (): { values: Partial<PrivateDict>; problem: string | null } => {
    const values: Partial<PrivateDict> = {};
    if (!texts || !saved) return { values, problem: null };
    for (const a of ARRAYS) {
      if (texts[a.key] === saved[a.key]) continue;
      const nums = parseNumbers(texts[a.key]);
      if (!nums) return { values, problem: `${a.label}: write numbers separated by spaces or commas.` };
      if (a.pairs && nums.length % 2) return { values, problem: `${a.label}: each zone needs a bottom and a top.` };
      values[a.key] = nums;
    }
    for (const n of NUMBERS) {
      if (texts[n.key] === saved[n.key]) continue;
      const v = texts[n.key].trim();
      if (v === "") {
        values[n.key] = null;
        continue;
      }
      const num = Number(v);
      if (Number.isNaN(num) || num < 0) return { values, problem: `${n.label}: write a number of 0 or more.` };
      values[n.key] = num;
    }
    return { values, problem: null };
  };
  const { values, problem } = changes();
  const dirty = Object.keys(values).length > 0;

  const guess = async () => {
    if (!fontId || !texts) return;
    try {
      const r = await engine.guessPrivateDict(fontId);
      setTexts(toTexts(r.guess, texts));
      setNote("Guessed from the glyphs. Check the values, then save.");
      setError(null);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };
  const submit = async () => {
    if (!fontId || !dirty || problem) return;
    const r = await run("Changing hinting values", () => engine.setPrivateDict(fontId, values));
    if (r) {
      setHistory(fontId, r.history);
      close();
    }
  };
  const field = (key: ArrayKey | NumberKey, label: string, title: string, placeholder?: string) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <input
        value={texts?.[key] ?? ""}
        placeholder={placeholder}
        title={title}
        aria-label={label}
        disabled={!texts}
        onChange={(e) => texts && setTexts({ ...texts, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <dialog ref={ref} className="dialog hints-dialog" onClose={close} aria-labelledby="hints-dialog-title">
      <h2 id="hints-dialog-title">Hinting values</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">
          AutoHint and PostScript rasterizers line stems up on these zones and widths. Write zones as bottom and top pairs, such as -12 0, 500 512.
        </p>
        <div className="hint-values">
          {ARRAYS.map((a) => field(a.key, a.label, a.title, a.pairs ? "bottom top, bottom top" : "width width"))}
          {NUMBERS.map((n) => field(n.key, n.label, n.title, defaults ? `default ${defaults[n.key]}` : undefined))}
        </div>
        <p className={`dock-hint${problem || error ? " dialog-warning" : ""}`}>{problem ?? error ?? note ?? "\u00a0"}</p>
        <div className="dialog-buttons">
          <button type="button" className="left" onClick={guess} disabled={!texts} title="Guess the blue zones and stem widths from the glyphs">
            Guess from glyphs
          </button>
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!dirty || !!problem}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
