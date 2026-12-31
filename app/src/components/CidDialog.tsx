// CID → Convert to CID and CID font info: the character collection (ROS) a CID-keyed font follows.
import { useEffect, useRef, useState } from "react";
import { convertToCid, ORDERINGS, setCidInfo, useCidDialog, useCidInfo } from "../cid";
import { useApp } from "../store";

const NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,62}$/;

export default function CidDialog() {
  const mode = useCidDialog((s) => s.mode);
  const show = useCidDialog((s) => s.show);
  const fontId = useApp((s) => s.activeId);
  const info = useCidInfo((s) => (fontId ? s.byFont[fontId] : undefined));
  const ref = useRef<HTMLDialogElement>(null);
  const [registry, setRegistry] = useState("Adobe");
  const [ordering, setOrdering] = useState("Identity");
  const [supplement, setSupplement] = useState("0");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (mode && !d.open) {
      if (mode === "info" && info?.isCid) {
        setRegistry(info.registry);
        setOrdering(info.ordering);
        setSupplement(String(info.supplement));
      } else {
        setRegistry("Adobe");
        setOrdering("Identity");
        setSupplement("0");
      }
      d.showModal();
    }
    if (!mode && d.open) d.close();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => show(null);
  const sup = Number(supplement);
  const problem = !NAME.test(registry)
    ? "The registry is a name such as Adobe."
    : !NAME.test(ordering)
      ? "The ordering is a name such as Identity or Japan1."
      : !/^\d+$/.test(supplement.trim()) || sup > 99
        ? "The supplement is a whole number from 0 to 99."
        : null;
  const known = ORDERINGS.some((o) => o.ordering === ordering);
  const submit = async () => {
    if (problem) return;
    const ok = mode === "convert" ? await convertToCid(registry, ordering, sup) : await setCidInfo(registry, ordering, sup);
    if (ok) close();
  };

  return (
    <dialog ref={ref} className="dialog cid-dialog" onClose={close} aria-labelledby="cid-dialog-title">
      <h2 id="cid-dialog-title">{mode === "convert" ? "Convert to CID" : "CID font info"}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {mode === "convert" ? (
          <p className="hint">
            A CID-keyed font numbers its glyphs instead of naming them, as large Chinese, Japanese and Korean fonts do. Each glyph keeps its place as
            its number, with .notdef as 0. Edit → Undo turns it back.
          </p>
        ) : null}
        <label className="field">
          <span>Character collection</span>
          <select
            value={known ? ordering : ""}
            onChange={(e) => {
              const o = ORDERINGS.find((x) => x.ordering === e.target.value);
              if (!o) return;
              setRegistry("Adobe");
              setOrdering(o.ordering);
              setSupplement(String(o.supplement));
            }}
          >
            {ORDERINGS.map((o) => (
              <option key={o.ordering} value={o.ordering}>{o.label}</option>
            ))}
            {!known ? <option value="">Other</option> : null}
          </select>
        </label>
        <div className="cid-ros">
          <label className="field">
            <span>Registry</span>
            <input value={registry} onChange={(e) => setRegistry(e.target.value)} aria-invalid={!NAME.test(registry)} />
          </label>
          <label className="field">
            <span>Ordering</span>
            <input value={ordering} onChange={(e) => setOrdering(e.target.value)} aria-invalid={!NAME.test(ordering)} />
          </label>
          <label className="field">
            <span>Supplement</span>
            <input className="num" inputMode="numeric" value={supplement} onChange={(e) => setSupplement(e.target.value)} />
          </label>
        </div>
        <p className={`dock-hint${problem ? " dialog-warning" : ""}`}>
          {problem ?? (mode === "convert" && ordering !== "Identity" ? "The glyphs keep their own order; only the name of the collection changes." : "\u00a0")}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem}>{mode === "convert" ? "Convert" : "Save"}</button>
        </div>
      </form>
    </dialog>
  );
}
