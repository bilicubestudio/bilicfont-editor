"""Shapes for the designkit: plain-Python contours plus boolean operations through FontForge.

A Shape is a list of closed contours; a contour is a list of segments:
("M", x, y) to start, ("L", x, y) for lines and ("C", x1, y1, x2, y2, x, y) for
cubic curves. Outer contours are clockwise and counters counter-clockwise, the
PostScript convention FontForge expects, so unions keep their counters.
"""

from __future__ import annotations

import math
from typing import Any, Iterable

Segment = tuple
Contour = list
Shape = list

# Rotation/affine matrices use FontForge's order: (xx, xy, yx, yy, dx, dy)
# with x' = xx*x + yx*y + dx and y' = xy*x + yy*y + dy.
Matrix = tuple


def polygon(points: Iterable[tuple[float, float]]) -> Contour:
    pts = list(points)
    return [("M", *pts[0])] + [("L", *p) for p in pts[1:]]


def rect(x0: float, y0: float, x1: float, y1: float) -> Contour:
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    return polygon([(x0, y0), (x0, y1), (x1, y1), (x1, y0)])  # clockwise


def ellipse(cx: float, cy: float, rx: float, ry: float, kappa: float = 0.5523, clockwise: bool = True) -> Contour:
    kx, ky = rx * kappa, ry * kappa
    top, right, bottom, left = (cx, cy + ry), (cx + rx, cy), (cx, cy - ry), (cx - rx, cy)
    c: Contour = [("M", *top)]
    if clockwise:
        c.append(("C", cx + kx, cy + ry, cx + rx, cy + ky, *right))
        c.append(("C", cx + rx, cy - ky, cx + kx, cy - ry, *bottom))
        c.append(("C", cx - kx, cy - ry, cx - rx, cy - ky, *left))
        c.append(("C", cx - rx, cy + ky, cx - kx, cy + ry, *top))
    else:
        c.append(("C", cx - kx, cy + ry, cx - rx, cy + ky, *left))
        c.append(("C", cx - rx, cy - ky, cx - kx, cy - ry, *bottom))
        c.append(("C", cx + kx, cy - ry, cx + rx, cy - ky, *right))
        c.append(("C", cx + rx, cy + ky, cx + kx, cy + ry, *top))
    return c


def reverse(contour: Contour) -> Contour:
    """Same outline, opposite direction."""
    start = tuple(contour[0][1:3])
    segs = list(contour[1:])
    ends = [start] + [tuple(seg[-2:]) for seg in segs]
    if ends[-1] != start:
        segs.append(("L", *start))
        ends.append(start)
    out: Contour = [("M", *start)]
    for i in range(len(segs) - 1, -1, -1):
        seg, begin = segs[i], ends[i]
        out.append(("L", *begin) if seg[0] == "L" else ("C", seg[3], seg[4], seg[1], seg[2], *begin))
    return out


def transform(shape: Shape, m: Matrix) -> Shape:
    xx, xy, yx, yy, dx, dy = m

    def tp(x: float, y: float) -> tuple[float, float]:
        return xx * x + yx * y + dx, xy * x + yy * y + dy

    out = []
    for contour in shape:
        new = []
        for seg in contour:
            if seg[0] == "C":
                new.append(("C", *tp(seg[1], seg[2]), *tp(seg[3], seg[4]), *tp(seg[5], seg[6])))
            else:
                new.append((seg[0], *tp(seg[1], seg[2])))
        # A mirror flips the winding; reverse to keep outer contours clockwise.
        out.append(reverse(new) if xx * yy - xy * yx < 0 else new)
    return out


def rotate_about(cx: float, cy: float, degrees: float) -> Matrix:
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    return (c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy)


def bounds(shape: Shape) -> tuple[float, float, float, float] | None:
    xs, ys = [], []
    for contour in shape:
        for seg in contour:
            for i in range(1, len(seg), 2):
                xs.append(seg[i])
                ys.append(seg[i + 1])
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)


# -- FontForge bridge ---------------------------------------------------------------

def to_layer(ff, shape: Shape):
    layer = ff.layer()
    layer.is_quadratic = False
    for contour in shape:
        start = (contour[0][1], contour[0][2])
        pts: list[tuple[float, float, bool]] = [(*start, True)]
        for seg in contour[1:]:
            if seg[0] == "L":
                pts.append((seg[1], seg[2], True))
            else:
                pts += [(seg[1], seg[2], False), (seg[3], seg[4], False), (seg[5], seg[6], True)]
        if len(pts) > 1 and pts[-1][2] and (pts[-1][0], pts[-1][1]) == start:
            pts.pop()  # the closing point is the start point
        c = ff.contour()
        c.is_quadratic = False
        for x, y, on in pts:
            c += ff.point(x, y, on)
        c.closed = True
        layer += c
    return layer


def from_layer(layer) -> Shape:
    shape: Shape = []
    for contour in layer:
        if contour.is_quadratic:
            contour = contour.dup()
            contour.is_quadratic = False
        pts = [(p.x, p.y, p.on_curve) for p in contour]
        if len(pts) < 2:
            continue
        k = next((i for i, p in enumerate(pts) if p[2]), None)
        if k is None:
            continue
        pts = pts[k:] + pts[:k]
        out: Contour = [("M", pts[0][0], pts[0][1])]
        off: list[tuple[float, float]] = []
        for x, y, on in pts[1:] + [pts[0]]:
            if not on:
                off.append((x, y))
                continue
            if len(off) == 2:
                out.append(("C", off[0][0], off[0][1], off[1][0], off[1][1], x, y))
            elif len(off) == 1:  # quadratic leftover: elevate exactly
                (qx, qy), (sx, sy) = off[0], out[-1][-2:]
                out.append(("C", sx + 2 / 3 * (qx - sx), sy + 2 / 3 * (qy - sy),
                            x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y))
            else:
                out.append(("L", x, y))
            off = []
        shape.append(out)
    return shape


_SCRATCH: dict[int, Any] = {}


def _scratch_font(ff):
    """One private font per FontForge module for boolean operations, opened once and never closed."""
    font = _SCRATCH.get(id(ff))
    if font is None:
        font = ff.font()
        font.encoding = "UnicodeFull"
        _SCRATCH[id(ff)] = font
    return font


class Booleans:
    """Union, subtraction and intersection, run in a private scratch font."""

    def __init__(self, ff, em: int):
        self.ff = ff
        self.font = _scratch_font(ff)
        if self.font.em != em:
            self.font.em = em
        self._n = 0

    def close(self) -> None:
        # The scratch font is shared and stays open: closing a FontForge font corrupts memory that crashes the
        # engine later, at random (seen in nameFromUnicode after Start design). Each scratch glyph is removed
        # right after use, so the font stays empty.
        pass

    def _glyph(self, shape: Shape):
        self._n += 1
        g = self.font.createChar(-1, f"scratch{self._n}")
        g.foreground = to_layer(self.ff, shape)
        return g

    def union(self, shape: Shape) -> Shape:
        if not shape:
            return []
        g = self._glyph(shape)
        g.removeOverlap()
        g.correctDirection()
        out = from_layer(g.foreground)
        self.font.removeGlyph(g.glyphname)
        return out

    def subtract(self, a: Shape, b: Shape) -> Shape:
        """a minus b. FontForge's glyph.exclude(X) yields X minus the glyph, so the glyph holds b."""
        if not a or not b:
            return a
        a, b = self.union(a), self.union(b)
        g = self._glyph(b)
        g.exclude(to_layer(self.ff, a))
        g.correctDirection()
        out = from_layer(g.foreground)
        self.font.removeGlyph(g.glyphname)
        return out

    def intersect(self, a: Shape, b: Shape) -> Shape:
        """Area inside both a and b (each is unioned first, so counters count as outside)."""
        if not a or not b:
            return []
        g = self._glyph(self.union(a) + self.union(b))
        g.intersect()
        g.correctDirection()
        out = from_layer(g.foreground)
        self.font.removeGlyph(g.glyphname)
        return out
