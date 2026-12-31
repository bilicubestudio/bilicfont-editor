// Canvas cursors drawn as small SVGs, one set per theme: black lines on the light canvas, blue on the dark one.
// Selection is a solid arrow, Direct Selection a hollow one; the pen, pencil and knife follow Lucide's pen-tool,
// pencil and slice icons (ISC licence). A badge beside the pen says what a click does. Each cursor carries
// images for the usual screen scales so the browser never has to stretch a small one, which is what blurs edges.

export type CursorTheme = "light" | "dark";
export type PenBadge = "plus" | "minus" | "close" | "corner" | "start" | "continue";

const SIZE = 32;
const SCALES = [1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const INK: Record<CursorTheme, string> = { light: "#000", dark: "#4d9bff" };
const PAPER: Record<CursorTheme, string> = { light: "#fff", dark: "#262626" };

const NIB = [
  "M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z",
  "m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18",
  "m2.3 2.3 7.286 7.286",
  "M13 11a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
];
const PENCIL = [
  "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
  "m15 5 4 4",
];
const KNIFE = ["M11 16.586V19a1 1 0 0 1-1 1H2L18.37 3.63a1 1 0 1 1 3 3l-9.663 9.663a1 1 0 0 1-1.414 0L8 14"];
const ARROW = "M5 3v17l4.2-4.1 2.9 6.3 2.6-1.2-2.9-6.2 5.9-.1z";
// A quarter turn with a head at each end, bowed toward the top right (the ne corner); turned for the others.
const TURN = ["M9 9.5a13 13 0 0 1 13.5 13.5", "M12 6.5 9 9.5l3 3", "M19.5 20l3 3 3-3"];
const TURN_ANGLE: Record<"nw" | "ne" | "se" | "sw", number> = { ne: 0, se: 90, sw: 180, nw: 270 };

// Marks drawn below right of the tool, about a third of its size.
const BADGES: Record<PenBadge, string> = {
  plus: "M22 25h6M25 22v6",
  minus: "M22 25h6",
  close: "M27.5 25a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0",
  corner: "M22 26.5l3-4 3 4",
  start: "M22.5 22.5l5 5M27.5 22.5l-5 5",
  continue: "M22.5 27.5l5-5",
};

const line = (d: string, ink: string, width = 1.5, fill = "none") =>
  `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;

function css(body: string, x: number, y: number, fallback: string): string {
  const img = (px: number) =>
    `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`,
    )}")`;
  return `image-set(${SCALES.map((s) => `${img(Math.round(SIZE * s))} ${s}x`).join(", ")}) ${x} ${y}, ${fallback}`;
}

// A thin cross with an open centre, so the point under it stays visible.
const cross = (ink: string) => line("M16 4v8M16 20v8M4 16h8M20 16h8", ink, 1.25);

export interface CursorSet {
  selection: string;
  direct: string;
  pen: (badge?: PenBadge) => string;
  pencil: string;
  knife: string;
  crosshair: string;
  rectangle: string;
  ellipse: string;
  /** Rotating by a corner of the bounding box: a curved arrow round that corner. */
  rotate: (corner: "nw" | "ne" | "se" | "sw") => string;
  /** Shape Builder: an arrow with + to join areas, − (Alt) to delete them. */
  builder: (remove: boolean) => string;
}

function build(theme: CursorTheme): CursorSet {
  const ink = INK[theme];
  const paper = PAPER[theme];
  const icon = (paths: string[]) => `<g transform="translate(1 1)">${paths.map((d) => line(d, ink)).join("")}</g>`;
  const pens = new Map<string, string>();
  const turns = new Map<string, string>();
  return {
    selection: css(line(ARROW, ink, 1.25, ink), 5, 3, "default"),
    direct: css(line(ARROW, ink, 1.25, paper), 5, 3, "default"),
    pen: (badge) => {
      const k = badge ?? "";
      if (!pens.has(k)) pens.set(k, css(icon(NIB) + (badge ? line(BADGES[badge], ink) : ""), 3, 3, "crosshair"));
      return pens.get(k)!;
    },
    pencil: css(icon(PENCIL), 3, 23, "crosshair"),
    knife: css(icon(KNIFE), 3, 21, "crosshair"),
    crosshair: css(cross(ink), 16, 16, "crosshair"),
    rectangle: css(cross(ink) + line("M22 22h7v7h-7z", ink, 1.25), 16, 16, "crosshair"),
    ellipse: css(cross(ink) + line("M29 25.5a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0", ink, 1.25), 16, 16, "crosshair"),
    rotate: (corner) => {
      // Plain lines like the other cursors: no halo, which showed as a white border.
      if (!turns.has(corner)) turns.set(corner, css(`<g transform="rotate(${TURN_ANGLE[corner]} 16 16)">${TURN.map((d) => line(d, ink, 1.5)).join("")}</g>`, 16, 16, "crosshair"));
      return turns.get(corner)!;
    },
    builder: (remove) => css(line(ARROW, ink, 1.25, ink) + line(remove ? BADGES.minus : BADGES.plus, ink), 5, 3, "default"),
  };
}

const sets: Partial<Record<CursorTheme, CursorSet>> = {};

/** The cursors for a theme, built once. */
export function cursorsFor(theme: CursorTheme): CursorSet {
  return (sets[theme] ??= build(theme));
}
