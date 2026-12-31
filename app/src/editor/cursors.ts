// Canvas cursors drawn as small SVGs: a black arrow for Selection, a white arrow for Direct Selection, and a pen
// nib with a badge that says what a click will do. The nib follows Lucide's pen-tool icon (ISC licence).

type Badge = "plus" | "minus" | "close" | "corner" | "start" | "continue";

const SIZE = 32;
const outlined = (d: string, fill = "none") =>
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>` +
  `<path d="${d}" fill="${fill}" stroke="#000" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;

const NIB = [
  "M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z",
  "m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18",
  "m2.3 2.3 7.286 7.286",
  "M13 11a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
];

const BADGES: Record<Badge, string> = {
  plus: "M23 26h7M26.5 22.5v7",
  minus: "M23 26h7",
  close: "M29.5 26a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  corner: "M23 28l3.5-5 3.5 5",
  start: "M23.5 23l6 6M29.5 23l-6 6",
  continue: "M23.5 29.5l6-7",
};

function url(svg: string, x: number, y: number, fallback: string): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${svg}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(doc)}") ${x} ${y}, ${fallback}`;
}

const ARROW = "M4 3v18l4.6-4.4 3 6.6 2.8-1.3-3-6.5 6.4-.2z";

/** Selection: a solid black arrow. */
export const SELECTION_CURSOR = url(outlined(ARROW, "#000"), 4, 3, "default");
/** Direct Selection: a white arrow, so it tells apart from Selection at a glance. */
export const DIRECT_CURSOR = url(outlined(ARROW, "#fff"), 4, 3, "default");

const penCache = new Map<string, string>();

/** The pen nib, tip at the hotspot, with an optional badge: + add, − delete, ○ close, ^ corner, × new path, / carry on. */
export function penCursor(badge?: Badge): string {
  const k = badge ?? "";
  let c = penCache.get(k);
  if (!c) {
    const nib = `<g transform="translate(1 1)">${NIB.map((d) => outlined(d)).join("")}</g>`;
    c = url(nib + (badge ? outlined(BADGES[badge]) : ""), 3, 3, "crosshair");
    penCache.set(k, c);
  }
  return c;
}
