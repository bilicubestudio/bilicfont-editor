// Width tool: a stroke whose width changes along an open path. Widths sit on anchor points (`w`, in font units,
// kept by the engine in the point's name); between them the width changes smoothly with distance along the path,
// and an end without one takes the stroke width from the editor bar.
import type { Contour, OutlinePoint } from "../engine.ts";
import { fitPencil } from "./pencil.ts";

type Pt = { x: number; y: number };
type Sample = { p: Pt; d: Pt; s: number };
type Cap = "butt" | "round" | "square";

const isOn = (p: OutlinePoint) => p.type !== undefined;

/** An open path with a width set on at least one of its anchors. */
export function profiled(c: Contour): boolean {
  return !c.closed && c.points.length > 1 && c.points.some((p) => isOn(p) && (p.w ?? 0) > 0) && !c.points.some((p) => p.type === "qcurve");
}

const norm = (v: Pt): Pt => {
  const l = Math.hypot(v.x, v.y);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

/** The path as segments of samples, each with its direction and distance along the path. */
function sampleSegments(c: Contour): { segs: Sample[][]; anchorS: number[]; anchors: OutlinePoint[] } {
  const anchors: OutlinePoint[] = [];
  const segs: Sample[][] = [];
  const anchorS: number[] = [];
  let s = 0;
  let from: OutlinePoint | null = null;
  let handles: Pt[] = [];
  for (const p of c.points) {
    if (!isOn(p)) {
      handles.push(p);
      continue;
    }
    if (from) {
      const pts: Pt[] = handles.length === 2 ? [from, handles[0], handles[1], p] : [from, p];
      const steps = pts.length === 4 ? 32 : 16;
      const seg: Sample[] = [];
      let prev: Pt | null = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const at = pts.length === 4 ? cubic(pts, t) : { x: from.x + (p.x - from.x) * t, y: from.y + (p.y - from.y) * t };
        let d = pts.length === 4 ? cubicD(pts, t) : { x: p.x - from.x, y: p.y - from.y };
        if (Math.hypot(d.x, d.y) < 1e-6) d = { x: p.x - from.x, y: p.y - from.y };
        if (prev) s += Math.hypot(at.x - prev.x, at.y - prev.y);
        seg.push({ p: at, d: norm(d), s });
        prev = at;
      }
      segs.push(seg);
    }
    anchors.push(p);
    anchorS.push(s);
    from = p;
    handles = [];
  }
  return { segs, anchorS, anchors };
}

function cubic(p: Pt[], t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t * t * t * p[3].x,
    y: u * u * u * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t * t * t * p[3].y,
  };
}
function cubicD(p: Pt[], t: number): Pt {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p[1].x - p[0].x) + 6 * u * t * (p[2].x - p[1].x) + 3 * t * t * (p[3].x - p[2].x),
    y: 3 * u * u * (p[1].y - p[0].y) + 6 * u * t * (p[2].y - p[1].y) + 3 * t * t * (p[3].y - p[2].y),
  };
}

/** The width at every anchor: its own, or evened out between the nearest set ones (the ends default to `base`). */
export function anchorWidths(c: Contour, base: number): number[] {
  const { anchorS, anchors } = sampleSegments(c);
  const stops = anchors.map((a, i) => ({ s: anchorS[i], w: a.w && a.w > 0 ? a.w : i === 0 || i === anchors.length - 1 ? base : NaN }));
  return stops.map((st, i) => {
    if (!Number.isNaN(st.w)) return st.w;
    let a = i - 1;
    while (Number.isNaN(stops[a].w)) a--;
    let b = i + 1;
    while (Number.isNaN(stops[b].w)) b++;
    const span = stops[b].s - stops[a].s;
    return span > 0 ? stops[a].w + ((st.s - stops[a].s) / span) * (stops[b].w - stops[a].w) : stops[a].w;
  });
}

/** The stroke's outline as a polygon (font units), going round once; null for a path that can't be stroked. */
export function widthPolygon(c: Contour, base: number, cap: Cap): Pt[] | null {
  if (!profiled(c)) return null;
  const { segs, anchorS } = sampleSegments(c);
  if (!segs.length) return null;
  const ws = anchorWidths(c, base);
  const half = (s: number) => {
    let k = 0;
    while (k < anchorS.length - 2 && s > anchorS[k + 1]) k++;
    const span = anchorS[k + 1] - anchorS[k];
    const u = span > 0 ? Math.min(1, Math.max(0, (s - anchorS[k]) / span)) : 0;
    // Eased, so the width has no kink at a width point: a sharp change of width would put a notch in the edge.
    const t = u * u * (3 - 2 * u);
    return (ws[k] + (ws[k + 1] - ws[k]) * t) / 2;
  };
  const side = (sign: 1 | -1): Pt[] => {
    const out: Pt[] = [];
    let lastN: Pt | null = null;
    for (const seg of segs) {
      seg.forEach((sm, i) => {
        const n = { x: -sm.d.y * sign, y: sm.d.x * sign };
        const r = half(sm.s);
        if (i === 0 && lastN) {
          // A corner: a round join from the last direction to this one, the short way round.
          const a0 = Math.atan2(lastN.y, lastN.x);
          let da = Math.atan2(n.y, n.x) - a0;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          const steps = Math.ceil(Math.abs(da) / (Math.PI / 12));
          for (let k = 1; k < steps; k++) {
            const a = a0 + (da * k) / steps;
            out.push({ x: sm.p.x + Math.cos(a) * r, y: sm.p.y + Math.sin(a) * r });
          }
        }
        if (i === 0 && lastN && Math.abs(lastN.x - n.x) < 1e-6 && Math.abs(lastN.y - n.y) < 1e-6) return;
        out.push({ x: sm.p.x + n.x * r, y: sm.p.y + n.y * r });
      });
      const end = seg[seg.length - 1];
      lastN = { x: -end.d.y * sign, y: end.d.x * sign };
    }
    return out;
  };
  const left = unloop(side(1));
  const right = unloop(side(-1)).reverse();
  const first = segs[0][0];
  const lastSeg = segs[segs.length - 1];
  const last = lastSeg[lastSeg.length - 1];
  const capAt = (sm: Sample, r: number, atEnd: boolean): Pt[] => {
    const n = { x: -sm.d.y, y: sm.d.x };
    const d = atEnd ? sm.d : { x: -sm.d.x, y: -sm.d.y };
    const from = atEnd ? n : { x: -n.x, y: -n.y }; // the side the outline arrives on
    if (cap === "butt") return [];
    if (cap === "square") return [{ x: sm.p.x + (from.x + d.x) * r, y: sm.p.y + (from.y + d.y) * r }, { x: sm.p.x + (-from.x + d.x) * r, y: sm.p.y + (-from.y + d.y) * r }];
    const out: Pt[] = [];
    for (let k = 1; k < 12; k++) {
      const a = (Math.PI * k) / 12;
      out.push({ x: sm.p.x + (from.x * Math.cos(a) + d.x * Math.sin(a)) * r, y: sm.p.y + (from.y * Math.cos(a) + d.y * Math.sin(a)) * r });
    }
    return out;
  };
  return [...left, ...capAt(last, half(last.s), true), ...right, ...capAt(first, half(first.s), false)];
}

function crossAt(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? { x: a.x + r.x * t, y: a.y + r.y * t } : null;
}

/**
 * Cut out the small loops an offset line makes on the inside of a curve tighter than the pen: where the line
 * crosses itself, everything between the two crossings goes. Crossings are looked for within a stretch of the
 * line, so only local folds are removed.
 */
export function unloop(pts: Pt[], reach = 120): Pt[] {
  const out = pts.slice();
  for (let i = 0; i < out.length - 3; i++) {
    for (let j = Math.min(out.length - 2, i + reach); j >= i + 2; j--) {
      const x = crossAt(out[i], out[i + 1], out[j], out[j + 1]);
      if (x) {
        out.splice(i + 1, j - i, x);
        break;
      }
    }
  }
  return out;
}

/** The polygon as a contour of straight lines, for the live preview. */
export function widthPreview(c: Contour, base: number, cap: Cap): Contour | null {
  const poly = widthPolygon(c, base, cap);
  return poly ? { closed: true, points: poly.map((p) => ({ x: p.x, y: p.y, type: "line" as const })) } : null;
}

/** The stroke as a smooth closed outline (curves fitted to the polygon); overlaps are for the engine to remove. */
export function widthOutline(c: Contour, base: number, cap: Cap): Contour | null {
  const poly = widthPolygon(c, base, cap);
  if (!poly || poly.length < 3) return null;
  // The fit works on a dense stroke: fill long straight edges in so they read as such and the ring closes.
  const dense: Pt[] = [];
  [...poly, poly[0]].forEach((p, i, all) => {
    if (i) {
      const q = all[i - 1];
      const steps = Math.floor(Math.hypot(p.x - q.x, p.y - q.y) / 4);
      for (let k = 1; k < steps; k++) dense.push({ x: q.x + ((p.x - q.x) * k) / steps, y: q.y + ((p.y - q.y) * k) / steps });
    }
    dense.push(p);
  });
  return fitPencil(dense, 1.5, 1);
}

/** What the Width tool shows at each anchor: where, across which direction, how wide, and whether it was set. */
export function widthMarks(c: Contour, base: number): { at: Pt; n: Pt; w: number; own: boolean; index: number }[] {
  const { segs, anchors } = sampleSegments(c);
  if (!segs.length) return [];
  const ws = anchorWidths(c, base);
  const indices = c.points.flatMap((p, i) => (isOn(p) ? [i] : []));
  return anchors.map((a, k) => {
    const dIn = k > 0 ? segs[k - 1][segs[k - 1].length - 1].d : null;
    const dOut = k < segs.length ? segs[k][0].d : null;
    const d = norm(dIn && dOut ? { x: dIn.x + dOut.x, y: dIn.y + dOut.y } : (dIn ?? dOut)!);
    return { at: { x: a.x, y: a.y }, n: { x: -d.y, y: d.x }, w: ws[k], own: (a.w ?? 0) > 0, index: indices[k] };
  });
}
