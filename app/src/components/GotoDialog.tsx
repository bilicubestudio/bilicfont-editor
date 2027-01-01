import { useEffect, useMemo, useRef, useState } from "react";
import { formatUnicode } from "../glyphNames";
import { findGlyph, goToGlyph, suggestGlyphs, useGotoDialog } from "../goto";
import { useApp } from "../store";

/** View → Go to glyph (Ctrl+Shift+G): type a name, a character or a code point; Enter goes to the glyph picked. */
export default function GotoDialog() {
  const open = useGotoDialog((s) => s.open);
  const show = useGotoDialog((s) => s.show);
  const glyphs = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid?.glyphs : undefined));
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setText("");
      setActive(0);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const rows = useMemo(() => {
    const all = glyphs ?? [];
    const hit = findGlyph(all, text);
    const names = [...(hit ? [hit.name] : []), ...suggestGlyphs(all, text, 12).filter((n) => n !== hit?.name)];
    const byName = new Map(all.map((g) => [g.name, g]));
    return names.slice(0, 12).map((n) => byName.get(n)!).filter(Boolean);
  }, [glyphs, text]);

  const go = (name: string | undefined) => {
    if (!name) return;
    show(false);
    goToGlyph(name);
  };

  return (
    <dialog ref={ref} className="dialog palette" onClose={() => show(false)} aria-label="Go to glyph">
      <input
        className="palette-input"
        value={text}
        autoFocus
        spellCheck={false}
        placeholder="Go to glyph: a name, a character, or U+00E9"
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (rows.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            go(rows[active]?.name);
          }
        }}
      />
      <ul className="palette-list" role="listbox">
        {rows.map((g, i) => (
          <li
            key={g.name}
            role="option"
            aria-selected={i === active}
            className={i === active ? "active" : undefined}
            onMouseMove={() => setActive(i)}
            onClick={() => go(g.name)}
          >
            <span>{g.name}</span>
            <span className="palette-menu">{g.unicode != null ? String.fromCodePoint(g.unicode) : ""}</span>
            <span className="palette-key">{g.unicode != null ? `U+${formatUnicode(g.unicode)}` : ""}</span>
          </li>
        ))}
        {text.trim() && !rows.length ? <li className="palette-empty">No glyph matches.</li> : null}
      </ul>
    </dialog>
  );
}
