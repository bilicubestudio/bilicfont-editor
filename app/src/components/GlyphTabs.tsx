import { X } from "lucide-react";
import { useApp, type OpenDoc } from "../store";

/** The glyphs open in the editor, as tabs over the editor and the font window. */
export default function GlyphTabs({ doc }: { doc: OpenDoc }) {
  const openGlyph = useApp((s) => s.openGlyph);
  const closeTab = useApp((s) => s.closeTab);
  if (!doc.tabs.length) return null;
  const glyphs = doc.grid?.glyphs;
  return (
    <nav className="glyph-tabs" role="tablist" aria-label="Open glyphs">
      {doc.tabs.map((name) => {
        const g = glyphs?.find((x) => x.name === name);
        const on = doc.editing === name;
        return (
          <div key={name} className={on ? "glyph-tab on" : "glyph-tab"} onAuxClick={(e) => e.button === 1 && closeTab(name)}>
            <button role="tab" aria-selected={on} onClick={() => openGlyph(name)} title={g?.unicode != null ? `${name} (U+${g.unicode.toString(16).toUpperCase().padStart(4, "0")})` : name}>
              {g?.svgPath && doc.grid ? (
                <svg className="tab-glyph" viewBox={`0 ${-doc.grid.ascent} ${Math.max(g.width, 1)} ${doc.grid.ascent + doc.grid.descent}`} aria-hidden="true">
                  <path d={g.svgPath} transform="scale(1,-1)" />
                </svg>
              ) : null}
              <span>{name}</span>
            </button>
            <button className="tab-close" onClick={() => closeTab(name)} title={on ? "Close (Ctrl+W)" : "Close"} aria-label={`Close ${name}`}>
              <X size={12} />
            </button>
          </div>
        );
      })}
    </nav>
  );
}
