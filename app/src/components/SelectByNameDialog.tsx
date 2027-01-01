import { useEffect, useRef, useState } from "react";
import { selectBy, useSelectByName } from "../selectBy";
import { useApp } from "../store";

/** Edit → Select → By name: glyph names matching a wildcard pattern (a.*, uni00??, [aeiou]acute) are selected. */
export default function SelectByNameDialog() {
  const { open, show } = useSelectByName();
  const selection = useApp((s) => s.selection);
  const ref = useRef<HTMLDialogElement>(null);
  const [pattern, setPattern] = useState("");
  const [within, setWithin] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setWithin(false);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const several = selection.length > 1;
  const empty = !pattern.trim();
  const submit = async () => {
    if (empty || busy) return;
    setBusy(true);
    try {
      if (await selectBy("name", pattern.trim(), several && within)) show(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog find-dialog" onClose={() => show(false)} aria-labelledby="select-name-title">
      <h2 id="select-name-title">Select by name</h2>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="bar-check find-row">
          Names like
          <input value={pattern} autoFocus spellCheck={false} placeholder="a.* uni00??" onChange={(e) => setPattern(e.target.value)} />
        </label>
        {several ? (
          <label className="bar-check">
            <input type="checkbox" checked={within} onChange={(e) => setWithin(e.target.checked)} /> Only among the {selection.length} selected glyphs
          </label>
        ) : null}
        <p className="dock-hint">
          * stands for any run of characters, ? for one, [abc] for one of a, b or c. Give several patterns with spaces between.
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={() => show(false)}>Cancel</button>
          <button type="submit" className="default" disabled={empty || busy}>Select</button>
        </div>
      </form>
    </dialog>
  );
}
