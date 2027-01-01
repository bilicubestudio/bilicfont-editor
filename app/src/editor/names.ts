// Path → Name point and Name contour: a one-word name kept with the point or contour in the font file.

import type { Contour } from "../engine.ts";
import type { PointKey } from "./geometry.ts";

export const NAME_MAX = 63;
const RESERVED = new Set(["cj", "rc", "sk", "pl"]); // the engine keeps its own point data under these

/** Why a name cannot be used, or null when it can (an empty name takes the name away). */
export function nameProblem(name: string, point: boolean): string | null {
  const t = name.trim();
  if (!t) return null;
  if (t.length > NAME_MAX) return `A name is at most ${NAME_MAX} characters.`;
  if (/[\s"\\]/.test(t) || /[\u0000-\u001f\u007f]/.test(t)) return "A name is one word, without spaces or quotes.";
  if (point && (RESERVED.has(t) || t.startsWith("w:"))) return `"${t}" is kept for the editor's own data; pick another name.`;
  return null;
}

/** The one point picked, when exactly one is. */
export function onePickedPoint(contours: Contour[], sel: Set<PointKey>): { ci: number; pi: number } | null {
  if (sel.size !== 1) return null;
  const [ci, pi] = [...sel][0].split(":").map(Number);
  return contours[ci]?.points[pi] ? { ci, pi } : null;
}

/** The one contour the picked points belong to, when they all belong to one. */
export function onePickedContour(contours: Contour[], sel: Set<PointKey>): number | null {
  const cis = new Set([...sel].map((k) => Number(k.split(":")[0])));
  if (cis.size !== 1) return null;
  const ci = [...cis][0];
  return contours[ci] ? ci : null;
}

export function namePoint(contours: Contour[], ci: number, pi: number, name: string): Contour[] {
  const t = name.trim();
  return contours.map((c, i) =>
    i !== ci
      ? c
      : {
          ...c,
          points: c.points.map((p, j) => {
            if (j !== pi) return p;
            const { name: _old, ...rest } = p;
            return t ? { ...rest, name: t } : rest;
          }),
        },
  );
}

export function nameContour(contours: Contour[], ci: number, name: string): Contour[] {
  const t = name.trim();
  return contours.map((c, i) => {
    if (i !== ci) return c;
    const { name: _old, ...rest } = c;
    return t ? { ...rest, name: t } : rest;
  });
}
