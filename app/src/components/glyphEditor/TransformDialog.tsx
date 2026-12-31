// Exact Rotate, Reflect or Scale around the reference point, opened by Alt+click with one of those tools.
import { useEffect, useRef, useState } from "react";
import type { Mat } from "../../editor/geometry";
import { DEFAULT_NUMERIC, numericMatrix, type NumericOp, type NumericValues } from "../../editor/numericTransform";

// The values typed last time come back, as in a drawing app.
let last: NumericValues = DEFAULT_NUMERIC;

const TITLES: Record<NumericOp, string> = { rotate: "Rotate", reflect: "Reflect", scale: "Scale" };

export default function TransformDialog(props: {
  op: NumericOp;
  origin: { x: number; y: number };
  /** Whether a copy can be made: the selection covers whole contours. */
  canCopy: boolean;
  onApply: (m: Mat, copy: boolean) => void;
  onClose: () => void;
}) {
  const { op, origin, canCopy, onApply, onClose } = props;
  const [v, setV] = useState<NumericValues>(last);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const set = (o: Partial<NumericValues>) => setV((cur) => ({ ...cur, ...o }));
  const m = numericMatrix(op, v);
  const run = (copy: boolean) => {
    if (!m) return;
    last = v;
    onApply(m, copy);
    onClose();
  };
  const num = (label: string, value: number, change: (n: number) => void, unit: string, focus = false) => (
    <label className="field numeric-field">
      <span>{label}</span>
      <span className="numeric-input">
        <input
          type="number"
          step="any"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => change(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          autoFocus={focus}
          onFocus={(e) => e.target.select()}
        />
        <span>{unit}</span>
      </span>
    </label>
  );

  return (
    // Keys typed here stay here: they must not reach the editor's tool shortcuts.
    <dialog ref={ref} className="dialog numeric-dialog" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="numeric-title">
      <h2 id="numeric-title">{TITLES[op]}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          run(false);
        }}
      >
        {op === "rotate" ? num("Angle", v.angle, (n) => set({ angle: n }), "°", true) : null}
        {op === "reflect" ? (
          <fieldset className="numeric-axis">
            <legend>Axis</legend>
            {(["horizontal", "vertical", "angle"] as const).map((a) => (
              <label key={a}>
                <input type="radio" name="axis" checked={v.axis === a} onChange={() => set({ axis: a })} autoFocus={v.axis === a} />
                {a === "horizontal" ? "Horizontal" : a === "vertical" ? "Vertical" : "Angle"}
              </label>
            ))}
            {v.axis === "angle" ? num("Axis angle", v.axisAngle, (n) => set({ axisAngle: n }), "°") : null}
          </fieldset>
        ) : null}
        {op === "scale" ? (
          <>
            <label className="bar-check">
              <input type="checkbox" checked={v.uniform} onChange={(e) => set({ uniform: e.target.checked })} />
              Uniform
            </label>
            {v.uniform
              ? num("Scale", v.percent, (n) => set({ percent: n }), "%", true)
              : (
                <>
                  {num("Horizontal", v.percentH, (n) => set({ percentH: n }), "%", true)}
                  {num("Vertical", v.percentV, (n) => set({ percentV: n }), "%")}
                </>
              )}
          </>
        ) : null}
        <p className="dock-hint">
          Around the reference point at {Math.round(origin.x)}, {Math.round(origin.y)}.
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" onClick={() => run(true)} disabled={!m || !canCopy} title={canCopy ? "Transform a copy and leave the original" : "Copy needs whole contours selected"}>Copy</button>
          <button type="submit" className="default" disabled={!m}>OK</button>
        </div>
      </form>
    </dialog>
  );
}
