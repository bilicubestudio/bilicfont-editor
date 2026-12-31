// A colour glyph in SVG (M16.3, gradients M16.5): its layers bottom to top, each filled with its palette colour (no
// colour: the text colour) or its gradient, in font units inside a y-flipped group, as the grid and text lines draw.
import { useId } from "react";
import type { ColorPart } from "../colorLayers";

export default function ColorGlyph({ parts, ...props }: { parts: ColorPart[] } & React.SVGProps<SVGGElement>) {
  const id = useId().replace(/:/g, "");
  return (
    <g transform="scale(1,-1)" {...props}>
      {parts.some((p) => p.paint) ? (
        <defs>
          {parts.map((p, i) => {
            if (!p.paint) return null;
            const stops = p.paint.stops.map((s, k) => <stop key={k} offset={s.offset} style={{ stopColor: s.color ?? "var(--ink)" }} />);
            return p.paint.type === "linear" ? (
              <linearGradient key={i} id={`${id}-${i}`} gradientUnits="userSpaceOnUse" x1={p.paint.start[0]} y1={p.paint.start[1]} x2={p.paint.end[0]} y2={p.paint.end[1]}>
                {stops}
              </linearGradient>
            ) : (
              <radialGradient key={i} id={`${id}-${i}`} gradientUnits="userSpaceOnUse" cx={p.paint.center[0]} cy={p.paint.center[1]} r={p.paint.radius}>
                {stops}
              </radialGradient>
            );
          })}
        </defs>
      ) : null}
      {parts.map((p, i) => (
        <path key={i} d={p.d} style={p.paint ? { fill: `url(#${id}-${i})` } : p.fill ? { fill: p.fill } : undefined} />
      ))}
    </g>
  );
}
