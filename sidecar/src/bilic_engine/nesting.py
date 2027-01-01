"""Whether one closed outline lies wholly inside another, and which contours to turn so each shape fills as in
Illustrator: every shape that lies inside no other is a filled object, and the contours inside it keep the way they
were drawn relative to it (the other way is a hole, the same way stays filled)."""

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


def _area(poly: list[Pt]) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1])) / 2


def object_flips(polys: list[list[Pt] | None], clockwise: list[bool]) -> list[bool]:
    """Which contours to reverse so every object runs clockwise and its fill stays as drawn.

    An object is a contour that lies wholly inside no other (shapes that only overlap are two objects, as in
    Illustrator): it always fills, so one drawn counter-clockwise is turned. A contour inside others belongs to the
    outermost of them and is turned with it, so its direction relative to that object is kept: drawn the other way it
    is a hole (the counter of an O), drawn the same way it stays filled (a shape laid over another, or a crossbar).
    `polys` are the contours as polygons (None for an open or empty one, which is never turned)."""
    n = len(polys)
    inside = [[j for j in range(n) if j != i and polys[i] and polys[j] and ring_inside(polys[i], polys[j])]
              for i in range(n)]
    flips = []
    for i in range(n):
        if not polys[i]:
            flips.append(False)
            continue
        holders = inside[i]
        if not holders:
            root = i
        else:
            roots = [j for j in holders if not inside[j]] or holders
            root = max(roots, key=lambda j: abs(_area(polys[j])))
        flips.append(not clockwise[root])
    return flips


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
