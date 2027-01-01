import { useEffect, useRef, useState } from "react";
import type { InsertAt } from "../../editor/pointOps";

/** Point → Insert point at…: on the picked segments, at a place along each (t) or where each crosses x = or y =. */
export default function InsertPointDialog(props: { segments: number; onApply: (where: InsertAt) => void; onClose: () => void }) {
  const { segments, onApply, onClose } = props;
  const [by, setBy] = useState<"t" | "x" | "y">("t");
  const [value, setValue] = useState("0.5");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const v = Number(value.replace(",", "."));
  const problem = !value.trim() || Number.isNaN(v) ? "Type a number." : by === "t" && (v <= 0 || v >= 1) ? "The place along the segment is between 0 and 1 (0.5 is halfway)." : null;
  const what = segments === 1 ? "the picked segment" : `each of the ${segments} picked segments`;
  return (
    <dialog ref={ref} className="dialog glyph-dialog" onClose={onClose} aria-labelledby="insert-point-title">
      <h2 id="insert-point-title">Insert point</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem) return;
          onApply(by === "t" ? { t: v } : by === "x" ? { x: v } : { y: v });
          onClose();
        }}
      >
        <label className="field">
          <span>At</span>
          <select
            value={by}
            onChange={(e) => {
              const next = e.target.value as typeof by;
              setBy(next);
              if (next === "t") setValue("0.5");
            }}
          >
            <option value="t">A place along the segment</option>
            <option value="x">Where it crosses x =</option>
            <option value="y">Where it crosses y =</option>
          </select>
        </label>
        <label className="field">
          <span>{by === "t" ? "Place (0 to 1)" : by === "x" ? "x" : "y"}</span>
          <input className="num" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" autoFocus />
        </label>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ?? `A new point goes on ${what}${by === "t" ? "" : " at every crossing"}. The shape stays the same.`}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>Insert</button>
        </div>
      </form>
    </dialog>
  );
}
