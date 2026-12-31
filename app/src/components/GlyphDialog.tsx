// New glyph and Rename glyph: a name and a Unicode value, checked as you type.
import { useEffect, useRef, useState } from "react";
import { EngineError } from "../engine";
import { createGlyph, formatUnicode, nameProblem, parseUnicode, renameGlyph, setGlyphUnicode } from "../glyphOps";
import { useApp } from "../store";

export default function GlyphDialog() {
  const any = useApp((s) => s.glyphDialog);
  const dialog = any?.mode === "add" ? null : any; // Add glyphs has its own dialog
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const setDialog = useApp((s) => s.setGlyphDialog);
  const openGlyph = useApp((s) => s.openGlyph);
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [openAfter, setOpenAfter] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const renaming = dialog?.mode === "rename" ? dialog.name : null;
  const original = renaming ? doc?.grid?.glyphs.find((g) => g.name === renaming) : null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (dialog && !d.open) {
      setName(renaming ?? "");
      setCode(formatUnicode(original?.unicode));
      setError(null);
      d.showModal();
    }
    if (!dialog && d.open) d.close();
  }, [dialog]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!doc) return null;
  const glyphs = doc.grid?.glyphs ?? [];
  const trimmed = name.trim();
  const unicode = parseUnicode(code);
  const owner = unicode != null ? glyphs.find((g) => g.unicode === unicode && g.name !== renaming) : undefined;
  const problem =
    nameProblem(trimmed, (n) => n !== renaming && glyphs.some((g) => g.name === n)) ??
    (unicode === undefined ? "Unicode: type a hex value such as 00E9, or the character itself." : null);
  const close = () => setDialog(null);

  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!renaming) {
        // A value another glyph has is moved over only after asking, so create without it first.
        const made = await createGlyph(trimmed, owner ? null : unicode ?? null);
        if (made && owner && unicode != null) await setGlyphUnicode(made, unicode);
        close();
        if (made && openAfter) openGlyph(made);
      } else {
        if (trimmed !== renaming) await renameGlyph(renaming, trimmed);
        if ((unicode ?? null) !== (original?.unicode ?? null)) await setGlyphUnicode(trimmed, unicode ?? null);
        close();
      }
    } catch (err) {
      setError(err instanceof EngineError || err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog glyph-dialog" onClose={close} aria-labelledby="glyph-dialog-title">
      <h2 id="glyph-dialog-title">{renaming ? `Rename ${renaming}` : "New glyph"}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus spellCheck={false} placeholder="a.alt, f_i, uni0259" />
        </label>
        <label className="field">
          <span>Unicode</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} placeholder="None, or 00E9, or é" />
        </label>
        <p className={`dock-hint${problem || error ? " dialog-warning" : ""}`}>
          {error ??
            problem ??
            (owner
              ? `U+${formatUnicode(unicode)} belongs to ${owner.name}; you'll be asked before it moves.`
              : renaming
                ? "Components, kerning and OpenType features that use this glyph follow the new name."
                : unicode != null
                  ? `U+${formatUnicode(unicode)} ${String.fromCodePoint(unicode)}`
                  : "Leave Unicode empty for alternates and ligatures (a.alt, f_i).")}
        </p>
        {renaming ? null : (
          <label className="bar-check">
            <input type="checkbox" checked={openAfter} onChange={(e) => setOpenAfter(e.target.checked)} /> Open it in the editor
          </label>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!!problem || busy}>{renaming ? "Rename" : "Create"}</button>
        </div>
      </form>
    </dialog>
  );
}
