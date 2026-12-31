import type { Preview } from "../engine";
import { colorParts } from "../colorLayers";
import { useColorView } from "../colorView";

interface Props {
  preview: Preview;
  line: number;
  /** Font size in CSS pixels (one em). */
  size: number;
  selected?: number | null;
  onGlyph?: (index: number, open: boolean) => void;
  boxes?: boolean;
  /** A glyph name to draw in the selection colour (the glyph being edited). */
  current?: string;
}

/** One laid-out line of the preview, drawn as SVG in font units. */
export default function TextLine({ preview, line, size, selected = null, onGlyph, boxes = false, current }: Props) {
  const { ascent, descent, unitsPerEm, paths } = preview;
  const l = preview.lines[line];
  const colorOn = useColorView((s) => s.on);
  const palette = useColorView((s) => s.palette);
  if (!l) return null;
  const partsOf = (name: string) => (colorOn ? colorParts(preview.colors?.layers, preview.colors?.palettes, palette, name, (n) => paths[n]) : null);
  const k = size / unitsPerEm;
  const width = Math.max(l.width, 1);
  const height = ascent + descent;
  return (
    <svg
      className="text-line"
      width={width * k}
      height={height * k}
      viewBox={`0 ${-ascent} ${width} ${height}`}
      role="img"
      aria-label={l.glyphs.map((g) => (g.unicode != null ? String.fromCodePoint(g.unicode) : g.name ?? "")).join("")}
    >
      {l.glyphs.map((g, i) =>
        g.name ? (
          <g key={i} transform={`translate(${g.x} 0)`}>
            {boxes ? (
              <rect
                className={`advance-box${selected === i ? " selected" : ""}`}
                x={0}
                y={-ascent}
                width={g.width}
                height={height}
                onMouseDown={() => onGlyph?.(i, false)}
                onDoubleClick={() => onGlyph?.(i, true)}
              />
            ) : null}
            {(() => {
              const parts = partsOf(g.name);
              const hit = { onMouseDown: onGlyph ? () => onGlyph(i, false) : undefined, onDoubleClick: onGlyph ? () => onGlyph(i, true) : undefined };
              // A colour glyph: its layers bottom to top, each in its palette colour (no fill: the text colour).
              return parts?.length ? (
                <g transform="scale(1,-1)" {...hit}>
                  {parts.map((p, j) => (
                    <path key={j} d={p.d} style={p.fill ? { fill: p.fill } : undefined} />
                  ))}
                </g>
              ) : (
                <path
                  className={[g.missing ? "missing" : "", current && g.name === current ? "current" : ""].filter(Boolean).join(" ") || undefined}
                  d={paths[g.name]}
                  transform="scale(1,-1)"
                  {...hit}
                />
              );
            })()}
          </g>
        ) : null,
      )}
      {boxes ? <line className="baseline" x1={0} x2={width} y1={0} y2={0} /> : null}
    </svg>
  );
}
