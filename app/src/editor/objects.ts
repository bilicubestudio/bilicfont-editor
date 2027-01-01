// The Objects panel (M21.2), as Illustrator's Layers panel: the glyph's outline as a list of objects, front first. An
// object is a group (Element > Group) or a shape that is in none: a closed shape with its counters (an O and its
// hole are one object), an open path or a stroke skeleton. Pure functions, so the rules are testable.
import type { Contour } from "../engine.ts";
import { fillOriented, outlineBounds, traceContour, withCounters } from "./geometry.ts";

export type ObjectKind = "group" | "shape" | "path" | "stroke";

export interface GlyphObject {
  /** Stable while the outline doesn't change: "g:<group>" for a group, "c:<first contour>" for a shape. */
  id: string;
  kind: ObjectKind;
  /** The group's name, the contour's own name (Path > Name contour), or what it is ("Shape", "Path", "Stroke"). */
  name: string;
  /** Whether `name` was given by the user (a group's or a contour's name) rather than made up. */
  named: boolean;
  /** Every contour of the object, in outline order. */
  indices: number[];
  /** A group's shapes, front first; empty for a shape. */
  members: GlyphObject[];
}

const KIND_NAMES: Record<Exclude<ObjectKind, "group">, string> = { shape: "Shape", path: "Path", stroke: "Stroke" };

function kindOf(c: Contour): Exclude<ObjectKind, "group"> {
  if (c.stroke === true) return "stroke";
  return c.closed ? "shape" : "path";
}

/** The shapes among `indices` (each closed shape with its counters), front first. */
function shapesOf(contours: Contour[], indices: number[]): GlyphObject[] {
  const inSet = new Set(indices);
  const taken = new Set<number>();
  const out: GlyphObject[] = [];
  // A counter belongs to the shape around it, so shapes claim their counters before the counters are listed.
  for (const ci of indices) {
    if (taken.has(ci)) continue;
    const own = withCounters(contours, ci).filter((i) => inSet.has(i) && !taken.has(i));
    if (own[0] !== ci) continue; // a counter: listed with its shape
    own.forEach((i) => taken.add(i));
    const c = contours[ci];
    const kind = kindOf(c);
    out.push({ id: `c:${ci}`, kind, name: c.name || KIND_NAMES[kind], named: !!c.name, indices: own.sort((a, b) => a - b), members: [] });
  }
  for (const ci of indices) {
    if (taken.has(ci)) continue; // a counter whose shape is elsewhere: an object of its own
    const kind = kindOf(contours[ci]);
    out.push({ id: `c:${ci}`, kind, name: contours[ci].name || KIND_NAMES[kind], named: !!contours[ci].name, indices: [ci], members: [] });
  }
  return out.sort((a, b) => Math.max(...b.indices) - Math.max(...a.indices));
}

/**
 * The glyph's objects, front first: the last contour is drawn on top and is what Minus Front cuts with. A group sits
 * where its frontmost shape is.
 */
export function listObjects(contours: Contour[]): GlyphObject[] {
  const groups = new Map<string, number[]>();
  const loose: number[] = [];
  contours.forEach((c, ci) => {
    if (c.group) groups.set(c.group, [...(groups.get(c.group) ?? []), ci]);
    else loose.push(ci);
  });
  const out: GlyphObject[] = [...shapesOf(contours, loose)];
  for (const [name, indices] of groups) {
    out.push({ id: `g:${name}`, kind: "group", name, named: true, indices, members: shapesOf(contours, indices) });
  }
  return out.sort((a, b) => Math.max(...b.indices) - Math.max(...a.indices));
}

/**
 * The outline with the contours of one object moved in the stacking order: `before` is the object it goes in front
 * of in the list (so behind it in the outline), or null to send it to the back. The object's contours keep their
 * own order. Returns null when nothing moves.
 */
export function moveObject(contours: Contour[], moving: number[], before: number[] | null): Contour[] | null {
  const m = new Set(moving);
  if (before?.some((i) => m.has(i))) return null;
  const rest = contours.map((c, i) => ({ c, i })).filter((x) => !m.has(x.i));
  const picked = contours.map((c, i) => ({ c, i })).filter((x) => m.has(x.i));
  // In front of `before` in the list is after it in the outline: right after its last contour.
  let at = 0;
  if (before) {
    const last = Math.max(...before);
    at = rest.findIndex((x) => x.i === last) + 1;
  }
  const next = [...rest.slice(0, at), ...picked, ...rest.slice(at)];
  if (next.every((x, k) => x.i === k)) return null;
  return next.map((x) => x.c);
}

/** One word of up to 63 characters without quotes, as names are in the font file; null when it isn't. */
export function cleanName(text: string): string | null {
  const v = text.trim();
  if (!v || v.length > 63 || /[\s"]/.test(v) || [...v].some((ch) => ch < " ")) return null;
  return v;
}

/**
 * An object renamed: a group takes the new name on all its shapes (it must not be another group's), a shape on its
 * first contour. An empty name takes a shape's name away; a group keeps one. Returns an error message instead when
 * the name can't be used.
 */
export function renameObject(contours: Contour[], obj: GlyphObject, text: string): Contour[] | string {
  if (obj.kind === "group") {
    const name = cleanName(text);
    if (!name) return "A group's name is one word of up to 63 characters, without spaces or quotes.";
    if (name !== obj.name && contours.some((c) => c.group === name)) return `There is already a group named ${name}.`;
    return contours.map((c) => (c.group === obj.name ? { ...c, group: name } : c));
  }
  const first = obj.indices[0];
  if (!text.trim()) {
    return contours.map((c, i) => {
      if (i !== first || !c.name) return c;
      const { name: _dropped, ...rest } = c;
      return rest;
    });
  }
  const name = cleanName(text);
  if (!name) return "A shape's name is one word of up to 63 characters, without spaces or quotes.";
  return contours.map((c, i) => (i === first ? { ...c, name } : c));
}

/** A small picture of some contours for the list: an SVG path in their own box, y flipped to point up. */
export function thumbnail(contours: Contour[]): { d: string; viewBox: string } | null {
  const b = outlineBounds(contours);
  if (!b) return null;
  let d = "";
  const f = (v: number) => String(Math.round(v * 10) / 10);
  const sink = {
    moveTo: (x: number, y: number) => void (d += `M${f(x)} ${f(y)}`),
    lineTo: (x: number, y: number) => void (d += `L${f(x)} ${f(y)}`),
    bezierCurveTo: (a: number, c: number, e: number, g: number, x: number, y: number) => void (d += `C${[a, c, e, g, x, y].map(f).join(" ")}`),
    quadraticCurveTo: (a: number, c: number, x: number, y: number) => void (d += `Q${[a, c, x, y].map(f).join(" ")}`),
    closePath: () => void (d += "Z"),
  };
  for (const c of fillOriented(contours)) traceContour(sink, c, (x, y) => [x, -y]);
  const [x0, y0, x1, y1] = b;
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08 || 1;
  return { d, viewBox: [x0 - pad, -y1 - pad, x1 - x0 + 2 * pad || 1, y1 - y0 + 2 * pad || 1].map(f).join(" ") };
}

/**
 * The contours with `flag` (hidden or locked) set on or off: on some contours, or on all of them when `indices` is
 * null (Show all, Unlock all). Returns null when nothing changes.
 */
export function setFlag(contours: Contour[], indices: number[] | null, flag: "hidden" | "locked", on: boolean): Contour[] | null {
  const pick = indices ? new Set(indices) : null;
  let changed = false;
  const next = contours.map((c, i) => {
    if (pick && !pick.has(i)) return c;
    if (!!c[flag] === on) return c;
    changed = true;
    if (on) return { ...c, [flag]: true };
    const { [flag]: _dropped, ...rest } = c;
    return rest;
  });
  return changed ? next : null;
}
