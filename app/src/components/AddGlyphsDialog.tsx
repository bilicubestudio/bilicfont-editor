// Glyph › Add glyphs › Custom: paste text or U+ codes; every character the font lacks gets an empty glyph.
import { useEffect, useRef, useState } from "react";
import { addGlyphs } from "../actions";
import { parseCustom } from "../glyphSets";
import { useApp } from "../store";

const PREVIEW = 80;

export default function AddGlyphsDialog() {
  const open = useApp((s) => s.glyphDialog?.mode === "add");
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const setDialog = useApp((s) => s.setGlyphDialog);
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  if (!doc) return null;
  const have = new Set((doc.grid?.glyphs ?? []).map((g) => g.unicode).filter((u): u is number => u != null));
  const { unicodes, error } = parseCustom(text);
  const fresh = unicodes.filter((u) => !have.has(u));
  const close = () => setDialog(null);

  const submit = async () => {
    if (error || !fresh.length || busy) return;
    setBusy(true);
    try {
      await addGlyphs(fresh);
      setText("");
      close();
    } finally {
      setBusy(false);
    }
  };

  const shown = fresh.slice(0, PREVIEW).map((u) => String.fromCodePoint(u)).join(" ");
  const status = error
    ? error
    : !unicodes.length
      ? "Paste text, or codes such as U+00E9 and ranges such as U+0100-017F, separated by spaces."
      : fresh.length === 0
        ? `All ${unicodes.length} character${unicodes.length === 1 ? " is" : "s are"} in the font already.`
        : `${fresh.length} new of ${unicodes.length}: ${shown}${fresh.length > PREVIEW ? " …" : ""}`;

  return (
    <dialog ref={ref} className="dialog add-glyphs-dialog" onClose={close} aria-labelledby="add-glyphs-title">
      <h2 id="add-glyphs-title">Add glyphs</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          className="add-glyphs-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()}
          rows={5}
          spellCheck={false}
          autoFocus
          aria-label="Characters or Unicode codes"
          placeholder={"ŠšŽž ẞ €\nU+0400-04FF"}
        />
        <p className={`dock-hint add-glyphs-status${error ? " dialog-warning" : ""}`}>{status}</p>
        <p className="dock-hint">New glyphs get standard names, such as Aacute or uni0436, and are selected in the grid.</p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!error || !fresh.length || busy}>
            {fresh.length ? `Add ${fresh.length} glyph${fresh.length === 1 ? "" : "s"}` : "Add"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
