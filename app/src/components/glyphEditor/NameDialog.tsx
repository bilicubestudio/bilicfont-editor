import { useEffect, useRef, useState } from "react";
import { nameProblem } from "../../editor/names";

/** Path → Name point / Name contour: one word; empty takes the name away. */
export default function NameDialog(props: { point: boolean; value: string; onApply: (name: string) => void; onClose: () => void }) {
  const { point, onApply, onClose } = props;
  const [value, setValue] = useState(props.value);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const problem = nameProblem(value, point);
  const what = point ? "point" : "contour";
  return (
    <dialog ref={ref} className="dialog glyph-dialog" onClose={onClose} aria-labelledby="name-dialog-title">
      <h2 id="name-dialog-title">{point ? "Name point" : "Name contour"}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem) return;
          onApply(value.trim());
          onClose();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} autoFocus spellCheck={false} placeholder={point ? "top, join, tail" : "bowl, stem, dot"} />
        </label>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ?? `One word, kept with the ${what} in the font file and shown beside it. Leave empty to take the name away.`}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>OK</button>
        </div>
      </form>
    </dialog>
  );
}
