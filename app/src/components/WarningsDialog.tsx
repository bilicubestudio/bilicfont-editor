import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWarnings } from "../warnings";

type Filter = "all" | "problems" | "errors";

/**
 * Window > Warnings: what the engine printed, newest at the bottom. FontForge reports many things only this way
 * (a glyph it could not convert, a table it skipped on export), and a crash leaves its traceback here.
 */
export default function WarningsDialog() {
  const open = useWarnings((s) => s.open);
  const show = useWarnings((s) => s.show);
  const lines = useWarnings((s) => s.lines);
  const clear = useWarnings((s) => s.clear);
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [filter, setFilter] = useState<Filter>("problems");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    setCopied(false);
  }, [open]);

  const shown = lines.filter((l) => filter === "all" || (filter === "errors" ? l.level === "error" : l.level !== "info"));
  const errors = lines.filter((l) => l.level === "error").length;
  const warnings = lines.filter((l) => l.level === "warning").length;

  // Follow new lines while the list is scrolled to its end.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 40) el.scrollTop = el.scrollHeight;
  }, [shown.length, open, filter]);

  return (
    <dialog ref={ref} className="dialog warnings-dialog" onClose={() => show(false)} aria-labelledby="warnings-title">
      <h2 id="warnings-title">Warnings</h2>
      <div className="warnings-bar">
        <div className="segmented" role="tablist" aria-label="Show">
          {(
            [
              ["problems", `Errors and warnings (${errors + warnings})`],
              ["errors", `Errors (${errors})`],
              ["all", `Everything (${lines.length})`],
            ] as [Filter, string][]
          ).map(([id, text]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "on" : undefined} onClick={() => setFilter(id)}>
              {text}
            </button>
          ))}
        </div>
      </div>
      {shown.length ? (
        <ol ref={listRef} className="warnings-list">
          {shown.map((l, i) => (
            <li key={i} className={l.level}>
              {l.text || "\u00a0"}
            </li>
          ))}
        </ol>
      ) : (
        <div className="warnings-empty">
          <p className="hint">
            {lines.length
              ? "Nothing of this kind. The engine's other messages are under Everything."
              : "The engine has reported nothing since the app started. Its warnings and errors appear here as they happen."}
          </p>
        </div>
      )}
      <div className="dialog-buttons">
        <button type="button" className="left" disabled={!lines.length} onClick={() => void clear()}>
          Clear
        </button>
        <button
          type="button"
          disabled={!shown.length}
          onClick={() => navigator.clipboard.writeText(shown.map((l) => l.text).join("\n")).then(() => setCopied(true), () => {})}
        >
          {copied ? "Copied" : "Copy shown lines"}
        </button>
        <button type="button" className="default" onClick={() => show(false)}>
          Close
        </button>
      </div>
    </dialog>
  );
}
