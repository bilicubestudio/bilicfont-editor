"""Whether one closed outline lies wholly inside another, for turning contours by nesting on export."""

from __future__ import annotations

Pt = tuple[float, float]


def point_inside(poly: list[Pt], x: float, y: float) -> bool:
    """Even-odd ray test: whether (x, y) is inside the polygon."""
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < xi + (y - yi) * (xj - xi) / (yj - yi):
            hit = not hit
        j = i
    return hit


def _cross(a: Pt, b: Pt, c: Pt, d: Pt) -> bool:
    """Whether segments ab and cd cross at a point inside both (touching ends don't count)."""
    def side(p: Pt, q: Pt, r: Pt) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return side(c, d, a) * side(c, d, b) < 0 and side(a, b, c) * side(a, b, d) < 0


def ring_inside(inner: list[Pt], outer: list[Pt]) -> bool:
    """Every point of `inner` inside `outer`, and no edge of one crossing the other. Points alone are not enough: a bar
    whose four corners sit in the legs of an A still crosses the A's counter, and is an outline, not a counter."""
    if len(inner) < 3 or len(outer) < 3 or not all(point_inside(outer, x, y) for x, y in inner):
        return False
    x0, x1 = min(p[0] for p in inner), max(p[0] for p in inner)
    y0, y1 = min(p[1] for p in inner), max(p[1] for p in inner)
    n, m = len(inner), len(outer)
    for j in range(m):
        c, d = outer[j], outer[(j + 1) % m]
        if max(c[0], d[0]) < x0 or min(c[0], d[0]) > x1 or max(c[1], d[1]) < y0 or min(c[1], d[1]) > y1:
            continue
        for i in range(n):
            if _cross(inner[i], inner[(i + 1) % n], c, d):
                return False
    return True
