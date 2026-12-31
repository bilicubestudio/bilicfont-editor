import { useEffect, useRef, useState } from "react";
import { ageText, useAutosave } from "../autosave";
import { settleRecovery } from "../autosaveRunner";

/** After a crash: the fonts autosave kept, to reopen or delete. Closing the dialog keeps them for next time. */
export default function RecoveryDialog() {
  const offered = useAutosave((s) => s.offered);
  const ref = useRef<HTMLDialogElement>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  useEffect(() => {
    setKeep(new Set(offered.map((c) => c.key)));
    if (offered.length) ref.current?.showModal();
  }, [offered]);
  if (!offered.length) return null;

  const later = () => useAutosave.getState().setOffered([]);
  const chosen = offered.filter((c) => keep.has(c.key)).map((c) => c.key);
  const others = offered.filter((c) => !keep.has(c.key)).map((c) => c.key);
  const toggle = (key: string) =>
    setKeep((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <dialog ref={ref} className="dialog recovery-dialog" aria-labelledby="recovery-title" onClose={later}>
      <h2 id="recovery-title">Recover unsaved work?</h2>
      <p>
        BilicFont closed before {offered.length === 1 ? "this font was" : "these fonts were"} saved. Autosave kept a copy
        from the time shown. Untick a font to delete its copy.
      </p>
      <ul className="recovery-list">
        {offered.map((c) => (
          <li key={c.key}>
            <label>
              <input type="checkbox" checked={keep.has(c.key)} onChange={() => toggle(c.key)} />
              <span className="recovery-name">{c.familyName || "Untitled"}</span>
              <span className="recovery-meta">
                {c.glyphCount} glyphs · {ageText(c.savedAt)}
              </span>
              <span className="recovery-file" title={c.savePath ?? c.sourcePath ?? undefined}>
                {c.savePath ? `Saves to ${c.savePath}` : c.sourcePath ? `Opened from ${c.sourcePath}` : "Never saved"}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="dialog-buttons">
        <button onClick={later} title="Close and ask again next time">Later</button>
        <button onClick={() => settleRecovery([], offered.map((c) => c.key))}>Discard all</button>
        <button className="default" autoFocus disabled={!chosen.length} onClick={() => settleRecovery(chosen, others)}>
          {chosen.length === offered.length ? "Recover" : `Recover ${chosen.length}`}
        </button>
      </div>
    </dialog>
  );
}
