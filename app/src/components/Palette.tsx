import { useEffect, useMemo, useRef, useState } from "react";
import { commandsOf, findGlyphs, glyphQuery, search, usePalette, type Command } from "../palette";
import { shortcutGroups } from "../shortcuts";
import { useApp } from "../store";
import { sendEditorCommand, useEditorBus } from "../editorBus";
import { label, type ActionId } from "../editor/keymap";
import { TOOLS } from "./glyphEditor/tools";
import { useMenus } from "./MenuBar";

/** The command palette (Ctrl+K) and the shortcut sheet (Ctrl+/), drawn only while open. */
export default function Palette() {
  const open = usePalette((s) => s.open);
  if (open === "palette") return <CommandPalette />;
  if (open === "shortcuts") return <ShortcutSheet />;
  return null;
}

/** A modal that remembers what had focus and gives it back when it closes. */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    back.current = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => {
      if (back.current?.isConnected) back.current.focus();
    };
  }, []);
  return ref;
}

function CommandPalette() {
  const hide = usePalette((s) => s.hide);
  const ref = useModal();
  const menus = useMenus();
  const editorOpen = useEditorBus((s) => s.handler !== null);
  const glyphs = useApp((s) => (s.activeId ? s.docs[s.activeId]?.grid?.glyphs : undefined));
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const commands = useMemo(() => {
    const tools: Command[] = editorOpen
      ? TOOLS.map((t) => ({
          label: `${t.name} tool`,
          menu: "Tools",
          shortcut: label(`tool.${t.id}` as ActionId) || undefined,
          run: () => sendEditorCommand({ kind: "action", id: `tool.${t.id}` as ActionId }),
        }))
      : [];
    return [...commandsOf(menus), ...tools];
  }, [menus, editorOpen]);

  const gq = glyphQuery(query);
  const results: Command[] = gq
    ? findGlyphs(glyphs ?? [], gq).map((g) => ({
        label: g.name,
        menu: g.unicode != null ? `U+${g.unicode.toString(16).toUpperCase().padStart(4, "0")}` : "Glyph",
        run: () => useApp.getState().openGlyph(g.name),
      }))
    : search(commands, query);

  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const choose = (c: Command | undefined) => {
    if (!c) return;
    hide();
    // Run after the dialog is gone and focus is back where it was (the canvas, the grid).
    requestAnimationFrame(() => c.run());
  };

  return (
    <dialog
      ref={ref}
      className="dialog palette"
      aria-label="Command palette"
      onClose={hide}
      onMouseDown={(e) => e.target === e.currentTarget && hide()}
    >
      <input
        autoFocus
        className="palette-input"
        value={query}
        placeholder="Type a command, or >a for a character, /name for a glyph"
        aria-label="Search commands"
        aria-controls="palette-list"
        aria-activedescendant={results.length ? `palette-${at}` : undefined}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = results.length;
            if (n) setAt((at + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(results[at]);
          }
        }}
      />
      <ul id="palette-list" className="palette-list" role="listbox" ref={listRef}>
        {results.map((c, i) => (
          <li
            key={`${c.menu}/${c.label}`}
            id={`palette-${i}`}
            data-i={i}
            role="option"
            aria-selected={i === at}
            className={i === at ? "active" : ""}
            onMouseMove={() => i !== at && setAt(i)}
            onClick={() => choose(c)}
          >
            <span className="palette-label">{c.label}</span>
            <span className="palette-menu">{c.menu}</span>
            <span className="palette-key">{c.shortcut ?? ""}</span>
          </li>
        ))}
        {!results.length ? (
          <li className="palette-empty" role="presentation">
            {gq ? (glyphs ? "No glyph matches" : "Open a font to jump to its glyphs") : "No command matches"}
          </li>
        ) : null}
      </ul>
    </dialog>
  );
}

function ShortcutSheet() {
  const hide = usePalette((s) => s.hide);
  const ref = useModal();
  const groups = useMemo(() => shortcutGroups(), []);
  return (
    <dialog ref={ref} className="dialog shortcut-sheet" aria-labelledby="shortcut-title" onClose={hide} onMouseDown={(e) => e.target === e.currentTarget && hide()}>
      <h2 id="shortcut-title">Keyboard shortcuts</h2>
      <div className="shortcut-groups">
        {groups.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            <dl>
              {g.rows.map((r) => (
                <div key={r.name} className="shortcut-row">
                  <dt>{r.name}</dt>
                  <dd>
                    {r.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="dialog-buttons">
        <button autoFocus onClick={hide}>Close</button>
      </div>
    </dialog>
  );
}
