// Point Reduce on a drawn edge whose handles are a unit or two long (seen while testing v0.9.0).
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { key, reducePoints } from "../src/editor/geometry.ts";

function fromSvg(d: string): Contour {
  const n = d.match(/-?[\d.]+/g)!.map(Number);
  const points: Contour["points"] = [{ x: n[0], y: -n[1], type: "line", smooth: false }];
  for (let i = 2; i + 5 < n.length; i += 6)
    points.push({ x: n[i], y: -n[i + 1] }, { x: n[i + 2], y: -n[i + 3] }, { x: n[i + 4], y: -n[i + 5], type: "curve", smooth: true });
  return { closed: true, points };
}

const EDGE =
  "M165 -467C168 -497 176 -522 183 -545C184 -546 184 -546 184 -547C185 -548 185 -548 185 -549C187 -554 205 -594 205 -597" +
  "C207 -601 208 -605 210 -608C210 -609 211 -610 211 -611C212 -614 213 -617 215 -620C217 -625 218 -629 220 -634" +
  "C220 -636 221 -637 221 -639C222 -641 222 -643 223 -645C224 -649 225 -654 226 -658C229 -663 229 -674 230 -680" +
  "C306 -613 428 -604 439 -471C424 -470 409 -468 398 -467Z";

test("tiny rounded handles don't make every point a corner", () => {
  const c = fromSvg(EDGE);
  const all = new Set(c.points.flatMap((p, i) => (p.type ? [key(0, i)] : [])));
  const out = reducePoints([c], all, 2)[0].points.filter((p) => p.type);
  assert.deepEqual(out.map((p) => [p.x, p.y]), [[165, 467], [230, 680], [439, 471], [398, 467]]);
});
