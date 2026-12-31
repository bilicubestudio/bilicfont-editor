// Smooth tool: brush over a path to even out its curves. Each run of swept anchors, between the nearest anchors the
// brush didn't touch, is sampled, smoothed and fitted again with as few curves as the tolerance allows, so bumps and
// small corners round off and spare points go. Those outer anchors stay where they are.
import type { Contour } from "../engine.ts";
import { fromNodes, isOn, parseKey, segmentAt, toNodes, type Node, type PointKey } from "./geometry.ts";
import { fitRun } from "./pencil.ts";

type Pt = { x: number; y: number };

const STEPS = 32; // samples per segment before resampling

/** The polyline again at even spacing `gap`, keeping both ends. */
function resample(pts: Pt[], gap: number): Pt[] {
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let d = gap - carry;
    while (d <= len) {
      out.push({ x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len });
      d += gap;
    }
    carry = len - (d - gap);
  }
  const last = pts[pts.length - 1];
  const end = out[out.length - 1];
  if (Math.hypot(last.x - end.x, last.y - end.y) < gap / 2) out[out.length - 1] = last;
  else out.push(last);
  return out;
}

/**
 * Even the samples out over a reach of about `radius` font units: repeated 1-2-1 averaging at even spacing, which
 * works like a Gaussian blur along the path. The ends stay put.
 */
function soften(pts: Pt[], radius: number): Pt[] {
  const gap = Math.max(1, radius / 6);
  let cur = resample(pts, gap);
  // Each pass spreads by a variance of half a sample squared; enough passes give a spread of `radius`.
  const passes = Math.min(400, Math.ceil(2 * (radius / gap) ** 2));
  for (let pass = 0; pass < passes && cur.length > 2; pass++) {
    cur = cur.map((p, i) => (i === 0 || i === cur.length - 1 ? p : { x: (cur[i - 1].x + 2 * p.x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * p.y + cur[i + 1].y) / 4 }));
  }
  return cur;
}

function smoothContour(c: Contour, picked: Set<number>, tol: number): Contour {
  if (c.points.some((p) => p.type === "qcurve")) return c;
  const nodes = toNodes(c);
  const n = nodes.length;
  const isPicked = (k: number) => picked.has(nodes[k].index) && (c.closed || (k > 0 && k < n - 1));
  if (n < 3 || !nodes.some((_, k) => isPicked(k))) return c;
  // Walk from an anchor the brush missed (node 0 when it swept the whole closed contour), so every run has one before it.
  const start = c.closed ? Math.max(0, nodes.findIndex((_, k) => !isPicked(k))) : 0;
  const order = nodes.map((_, i) => (start + i) % n);
  const fixed = (pos: number) => pos === 0 || !isPicked(order[pos]);
  const out: Node[] = [];
  let pos = 0;
  while (pos < n) {
    if (fixed(pos)) {
      out.push(nodes[order[pos]]);
      pos++;
      continue;
    }
    let end = pos;
    while (end + 1 < n && !fixed(end + 1)) end++;
    const bPos = end + 1; // n means the run wraps back to the first anchor
    const samples: Pt[] = [nodes[order[pos - 1]].on];
    for (let p = pos; p <= bPos; p++) for (let s = 1; s <= STEPS; s++) samples.push(segmentAt(nodes, order[p % n], s / STEPS));
    // The run leaves its first anchor and reaches its last one along the outline's own directions there, so it joins on.
    const a = nodes[order[pos - 1]].on;
    const bOn = nodes[order[bPos % n]].on;
    const lead = segmentAt(nodes, order[pos], 0.01);
    const tail = segmentAt(nodes, order[bPos % n], 0.99);
    const t1 = { x: lead.x - a.x, y: lead.y - a.y };
    const t2 = { x: tail.x - bOn.x, y: tail.y - bOn.y };
    const pts = soften(samples, tol * 2);
    const fitted = fitRun(pts, t1, t2, tol / 2);
    const fn = toNodes({ closed: false, points: [{ ...a, type: "move" }, ...fitted] });
    const last = fn[fn.length - 1];
    for (const nd of fn.slice(1, -1)) out.push({ ...nd, index: -1 });
    const b = bPos < n ? nodes[order[bPos]] : out[0];
    const joined: Node = { ...b, on: { ...b.on, type: last.on.type }, handles: last.handles };
    if (bPos < n) out.push(joined);
    else out[0] = joined;
    pos = bPos + 1;
  }
  const next = fromNodes(c.closed, out);
  return c.stroke === undefined ? next : { ...next, stroke: c.stroke };
}

/** Smooth the outline around the swept on-curve points `candidates`; `tol` is how far, in font units, it may move. */
export function smoothPoints(contours: Contour[], candidates: Set<PointKey>, tol: number): Contour[] {
  const byContour = new Map<number, Set<number>>();
  for (const k of candidates) {
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    if (!p || !isOn(p)) continue;
    if (!byContour.has(ci)) byContour.set(ci, new Set());
    byContour.get(ci)!.add(pi);
  }
  if (!byContour.size) return contours;
  return contours.map((c, ci) => (byContour.has(ci) ? smoothContour(c, byContour.get(ci)!, tol) : c));
}
