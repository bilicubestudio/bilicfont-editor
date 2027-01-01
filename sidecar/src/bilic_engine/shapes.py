"""Finding a shape (a set of contours) in a glyph's outline, for Find / Replace.

FontForge's own font.find closes the font it searches (a reference-counting fault in its iterator), so the search is
done here on the JSON outline format. A match maps the pattern onto the glyph by a translation, and when asked by a
mirror, a rotation and/or a uniform scale; points are compared on-curve to on-curve, off-curve to off-curve, in
either direction and from any starting point of a closed contour.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

Contour = dict[str, Any]


@dataclass(frozen=True)
class Placement:
    """How the pattern sits in the glyph: p -> z * mirror(p) + t, with points as complex numbers."""

    mirror: int  # 0 none, 1 top-bottom, 2 left-right, 3 both
    z: complex
    t: complex

    def apply(self, p: complex) -> complex:
        return self.z * _mirror(p, self.mirror) + self.t


def _mirror(p: complex, m: int) -> complex:
    if m == 1:
        return p.conjugate()
    if m == 2:
        return -p.conjugate()
    if m == 3:
        return -p
    return p


def _points(c: Contour) -> tuple[list[complex], list[bool]]:
    pts = c.get("points") or []
    return [complex(p["x"], p["y"]) for p in pts], ["type" in p for p in pts]


def _orders(n: int, closed: bool, on: list[bool]):
    """Index sequences of a glyph contour to lay the pattern's points on: each direction and, for a closed
    contour, each starting point."""
    forward = list(range(n))
    backward = forward[::-1]
    for seq in (forward, backward):
        starts = range(n) if closed else [0]
        for k in starts:
            yield [seq[(k + i) % n] for i in range(n)]


def _estimate(p: list[complex], g: list[complex], anchor: int, rotate: bool, scale: bool, m: int) -> Placement | None:
    a0, a1 = _mirror(p[0], m), _mirror(p[anchor], m)
    if a1 == a0:
        z = complex(1, 0)
    else:
        z = (g[anchor] - g[0]) / (a1 - a0)
        if not rotate and not scale:
            z = complex(1, 0)
        elif not rotate:
            z = complex(abs(z), 0) if z.real > 0 else None  # a flip it was not asked for is no match
        elif not scale:
            z = z / abs(z) if abs(z) else None
    if z is None:
        return None
    return Placement(m, z, g[0] - z * a0)


def _fits(p: list[complex], g: list[complex], place: Placement, tol: float) -> bool:
    return all(abs(place.apply(a) - b) <= tol for a, b in zip(p, g))


def _candidates(pat: Contour, con: Contour, tol: float, flips: bool, rotate: bool, scale: bool):
    p, pon = _points(pat)
    g, gon = _points(con)
    n = len(p)
    if n == 0 or n != len(g) or bool(pat.get("closed", True)) != bool(con.get("closed", True)):
        return
    anchor = max(range(n), key=lambda i: abs(p[i] - p[0]))
    mirrors = (0, 1, 2, 3) if flips else (0,)
    for order in _orders(n, bool(con.get("closed", True)), gon):
        if [gon[i] for i in order] != pon:
            continue
        gs = [g[i] for i in order]
        for m in mirrors:
            place = _estimate(p, gs, anchor, rotate, scale, m)
            if place is not None and _fits(p, gs, place, tol * max(1.0, abs(place.z))):
                yield place


def _fits_somewhere(pat: Contour, con: Contour, place: Placement, tol: float) -> bool:
    p, pon = _points(pat)
    g, gon = _points(con)
    if len(p) != len(g) or bool(pat.get("closed", True)) != bool(con.get("closed", True)):
        return False
    for order in _orders(len(g), bool(con.get("closed", True)), gon):
        if [gon[i] for i in order] == pon and _fits(p, [g[i] for i in order], place, tol * max(1.0, abs(place.z))):
            return True
    return False


def find_shape(pattern: list[Contour], contours: list[Contour], tol: float = 1.0, flips: bool = False,
               rotate: bool = False, scale: bool = False) -> list[tuple[list[int], Placement]]:
    """Every place the pattern occurs in the contours, without sharing a contour: (contour indices, placement)."""
    if not pattern:
        return []
    used: set[int] = set()
    found: list[tuple[list[int], Placement]] = []
    first, rest = pattern[0], pattern[1:]
    for ci, con in enumerate(contours):
        if ci in used:
            continue
        for place in _candidates(first, con, tol, flips, rotate, scale):
            picked = [ci]
            for pc in rest:
                hit = next((cj for cj, other in enumerate(contours)
                            if cj not in used and cj not in picked and _fits_somewhere(pc, other, place, tol)), None)
                if hit is None:
                    break
                picked.append(hit)
            else:
                used.update(picked)
                found.append((picked, place))
                break
    return found


def _round(v: float) -> float | int:
    r = round(v, 2)
    return int(r) if r == int(r) else r


def place_contours(contours: list[Contour], place: Placement) -> list[Contour]:
    out = []
    for c in contours:
        pts = []
        for p in c.get("points") or []:
            q = place.apply(complex(p["x"], p["y"]))
            pts.append({**p, "x": _round(q.real), "y": _round(q.imag)})
        out.append({**c, "points": pts})
    return out


def replace_shape(pattern: list[Contour], replacement: list[Contour], contours: list[Contour],
                  **match: Any) -> tuple[list[Contour], int]:
    """The contours with every occurrence of the pattern swapped for the replacement, placed the way it sits
    relative to the pattern; and how many occurrences there were."""
    hits = find_shape(pattern, contours, **match)
    if not hits:
        return contours, 0
    gone = {ci for idx, _ in hits for ci in idx}
    inserts: dict[int, list[Contour]] = {min(idx): place_contours(replacement, place) for idx, place in hits}
    out: list[Contour] = []
    for ci, c in enumerate(contours):
        out.extend(inserts.get(ci, []))
        if ci not in gone:
            out.append(c)
    return out, len(hits)

