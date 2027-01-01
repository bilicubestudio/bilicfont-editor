"""Find problems, the checks FontForge's validation doesn't cover or covers without a limit you can set (M17.10).

Each check looks at one glyph's outline or components and counts what it finds; each fix changes the outline so the
check passes. Limits are in font units, except nearlyHV, which is in degrees.

- closePoints: two points next to each other on a contour, closer than the limit. Fix: the later point goes (with the
  handles between), the earlier one keeps the outgoing curve.
- nearlyHV: a straight line or a handle a little off horizontal or vertical (more than 0, at most the limit). Fix: the
  handle, or the line's end point with its handles, moves so the line is exactly horizontal or vertical.
- tooManyPoints: more points in the glyph than the limit. No fix: the glyph needs redrawing or Simplify.
- transformedReference: a component that is scaled, rotated or slanted; TrueType hinting handles those badly and some
  renderers draw them wrongly. Fix: the component becomes an outline.
"""

from __future__ import annotations

import math
from typing import Any

LIMITS = {"closePoints": 2.0, "nearlyHV": 1.0, "tooManyPoints": 1500.0}

CHECKS: dict[str, dict[str, Any]] = {
    "closePoints": {"label": "Points too close", "limit": "units", "fix": "mergeClosePoints"},
    "nearlyHV": {"label": "Line or handle nearly horizontal or vertical", "limit": "degrees", "fix": "snapNearlyHV"},
    "tooManyPoints": {"label": "Too many points", "limit": "points", "fix": None},
    "transformedReference": {"label": "Scaled, rotated or slanted component", "limit": None, "fix": "unlinkTransformedRefs"},
}


def _dev(p, q) -> float | None:
    """How far the line p→q is from horizontal or vertical, in degrees (None for a zero-length line)."""
    dx, dy = q.x - p.x, q.y - p.y
    if abs(dx) < 1e-9 and abs(dy) < 1e-9:
        return None
    a = abs(math.degrees(math.atan2(dy, dx))) % 180
    return min(a, 180 - a, abs(90 - a))


def _segments(contour):
    """Pairs of neighbouring points (index, index) along a contour, wrapping when it is closed."""
    n = len(contour)
    last = n if contour.closed else n - 1
    return [(i, (i + 1) % n) for i in range(last)] if n > 1 else []


def _on_curve(contour) -> list[int]:
    return [i for i, p in enumerate(contour) if p.on_curve]


def close_points(glyph, limit: float) -> int:
    count = 0
    for c in glyph.foreground:
        on = _on_curve(c)
        pairs = list(zip(on, on[1:] + ([on[0]] if c.closed else [])))
        for a, b in pairs:
            if a != b and math.hypot(c[b].x - c[a].x, c[b].y - c[a].y) < limit:
                count += 1
    return count


def nearly_hv(glyph, limit: float) -> int:
    count = 0
    for c in glyph.foreground:
        for i, j in _segments(c):
            p, q = c[i], c[j]
            if not (p.on_curve or q.on_curve):
                continue
            d = _dev(p, q)
            if d is not None and 1e-6 < d <= limit:
                count += 1
    return count


def point_count(glyph) -> int:
    return sum(len(c) for c in glyph.foreground)


def transformed_refs(glyph) -> list[str]:
    return [name for name, m, *_ in glyph.references if (m[0], m[1], m[2], m[3]) != (1, 0, 0, 1)]


def run_checks(glyph, enabled: set[str], limits: dict[str, float]) -> list[str]:
    found = []
    if "closePoints" in enabled and close_points(glyph, limits["closePoints"]):
        found.append("closePoints")
    if "nearlyHV" in enabled and nearly_hv(glyph, limits["nearlyHV"]):
        found.append("nearlyHV")
    if "tooManyPoints" in enabled and point_count(glyph) > limits["tooManyPoints"]:
        found.append("tooManyPoints")
    if "transformedReference" in enabled and transformed_refs(glyph):
        found.append("transformedReference")
    return found


# -- fixes ---------------------------------------------------------------------------------------------------------

def _rebuild(ff, contour, points):
    new = ff.contour()
    new.is_quadratic = contour.is_quadratic
    for p in points:
        new += p
    new.closed = contour.closed
    return new


def _merge_contour(ff, contour, limit: float):
    pts = list(contour)
    changed = True
    while changed and sum(p.on_curve for p in pts) > 2:
        changed = False
        on = [i for i, p in enumerate(pts) if p.on_curve]
        pairs = list(zip(on, on[1:] + ([on[0]] if contour.closed else [])))
        for a, b in pairs:
            if a != b and math.hypot(pts[b].x - pts[a].x, pts[b].y - pts[a].y) < limit:
                # Drop b and the handles between a and b; b's outgoing handles now leave from a.
                drop = set(range(a + 1, b + 1)) if b > a else set(range(a + 1, len(pts))) | set(range(0, b + 1))
                pts = [p for k, p in enumerate(pts) if k not in drop]
                changed = True
                break
    return _rebuild(ff, contour, pts)


def merge_close_points(ff, glyph, limit: float) -> None:
    layer = glyph.foreground
    out = ff.layer()
    out.is_quadratic = layer.is_quadratic
    for c in layer:
        out += _merge_contour(ff, c, limit) if len(c) > 2 else c
    glyph.foreground = out


def _snap_contour(ff, contour, limit: float):
    pts = [ff.point(p.x, p.y, p.on_curve) for p in contour]
    for old, new in zip(contour, pts):
        new.name = old.name
    n = len(pts)
    for i, j in _segments(contour):
        p, q = pts[i], pts[j]
        if not (p.on_curve or q.on_curve):
            continue
        d = _dev(p, q)
        if d is None or not (1e-6 < d <= limit):
            continue
        dx, dy = q.x - p.x, q.y - p.y
        horizontal = abs(dx) >= abs(dy)
        if q.on_curve and p.on_curve:
            # Move the line's end point, with its handles, onto the exact line.
            shift = (0.0, p.y - q.y) if horizontal else (p.x - q.x, 0.0)
            moved = [j]
            for k in ((j - 1) % n, (j + 1) % n):
                if not pts[k].on_curve and k != i:
                    moved.append(k)
        else:
            target = j if not q.on_curve else i  # the handle moves, the on-curve point stays
            anchor = pts[i] if target == j else pts[j]
            t = pts[target]
            shift = (0.0, anchor.y - t.y) if horizontal else (anchor.x - t.x, 0.0)
            moved = [target]
        for k in moved:
            pts[k].x += shift[0]
            pts[k].y += shift[1]
    return _rebuild(ff, contour, pts)


def snap_nearly_hv(ff, glyph, limit: float) -> None:
    # Straightening one line can tilt its neighbour a little, so go round again (a few times at most).
    for _ in range(4):
        if not nearly_hv(glyph, limit):
            return
        layer = glyph.foreground
        out = ff.layer()
        out.is_quadratic = layer.is_quadratic
        for c in layer:
            out += _snap_contour(ff, c, limit)
        glyph.foreground = out


def unlink_transformed_refs(glyph) -> None:
    for name in dict.fromkeys(transformed_refs(glyph)):
        glyph.unlinkRef(name)
