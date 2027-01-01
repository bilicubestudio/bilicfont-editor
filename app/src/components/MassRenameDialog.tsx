import { useEffect, useMemo, useRef, useState } from "react";
import { massRename, useMassRename } from "../massRename";
import { planRename, type MassRename } from "../renamePlan";
import { useApp } from "../store";

const NONE: MassRename = { prefix: "", suffix: "", find: "", replace: "" };

/** Glyph → Rename many: a prefix, a suffix or replaced text in the names of the selected glyphs (a → a.sc). */
export default function MassRenameDialog() {
  const { open, names, close } = useMassRename();
  const glyphs = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid?.glyphs : undefined));
  const ref = useRef<HTMLDialogElement>(null);
  const [o, setO] = useState<MassRename>(NONE);
  const [detach, setDetach] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setO(NONE);
      setDetach(false);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const all = useMemo(() => (glyphs ?? []).map((g) => g.name), [glyphs]);
  const { pairs, problem } = useMemo(() => planRename(names, all, o), [names, all, o]);
  const nothing = !o.prefix && !o.suffix && !o.find;
  const field = (key: keyof MassRename, label: string, hint: string) => (
    <label className="bar-check find-row">
      {label}
      <input value={o[key]} spellCheck={false} placeholder={hint} onChange={(e) => setO({ ...o, [key]: e.target.value })} />
    </label>
  );
  const submit = async () => {
    if (nothing || problem || !pairs.length || busy) return;
    setBusy(true);
    try {
      if (await massRename(names, o, detach)) close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog find-dialog" onClose={close} aria-labelledby="mass-rename-title">
      <h2 id="mass-rename-title">Rename {names.length === 1 ? names[0] : `${names.length} glyphs`}</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="find-group rename-fields">
          {field("prefix", "Add before", "")}
          {field("suffix", "Add after", ".sc")}
          {field("find", "Replace", "")}
          {field("replace", "with", "")}
        </div>
        <label className="bar-check">
          <input type="checkbox" checked={detach} onChange={(e) => setDetach(e.target.checked)} /> Detach their Unicode values (a.sc is not the letter a)
        </label>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ??
            (nothing
              ? "Components, kerning, OpenType features, colour layers and metrics keys follow the new names."
              : pairs.length
                ? `${pairs.slice(0, 4).map(([a, b]) => `${a} → ${b}`).join(", ")}${pairs.length > 4 ? `, and ${pairs.length - 4} more` : ""}`
                : "No name changes.")}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={nothing || !!problem || !pairs.length || busy}>Rename</button>
        </div>
      </form>
    </dialog>
  );
}
