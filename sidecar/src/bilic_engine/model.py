"""Serialize FontForge fonts and glyphs to plain JSON-ready dicts.

Glyph outline format (UFO-style point types, so the UI and AI see one convention
for both cubic and quadratic outlines):

    {"closed": true, "points": [
        {"x": 100, "y": 0, "type": "line", "smooth": false},
        {"x": 150, "y": 50},                       # off-curve: no "type"
        {"x": 200, "y": 100, "type": "curve", "smooth": true},
        ...]}

On-curve point types:
    move   first point of an open contour
    line   straight segment from the previous on-curve point
    curve  cubic segment (preceded by off-curve points)
    qcurve quadratic segment (preceded by off-curve points)
"""

from __future__ import annotations

from typing import Any

SCHEMA_VERSION = 1


def _num(value: float) -> int | float:
    """Return ints for integral coordinates so the JSON stays compact."""
    rounded = round(value)
    return int(rounded) if abs(value - rounded) < 1e-9 else round(value, 3)


SMOOTH_SIN_TOLERANCE = 0.02  # ~1.1 degrees between incoming and outgoing direction


def _is_smooth(prev, p, nxt) -> bool:
    """A point is smooth when it touches a curve and its in/out directions are collinear.

    Computed from geometry because FontForge's point.type is not reliable for
    outlines drawn through the pen API (straight corners report splineCurve).
    """
    if prev.on_curve and nxt.on_curve:
        return False  # line-to-line joins are corners in the UFO convention
    ax, ay = p.x - prev.x, p.y - prev.y
    bx, by = nxt.x - p.x, nxt.y - p.y
    la, lb = (ax * ax + ay * ay) ** 0.5, (bx * bx + by * by) ** 0.5
    if la == 0 or lb == 0:
        return False
    cross = (ax * by - ay * bx) / (la * lb)
    dot = ax * bx + ay * by
    return abs(cross) <= SMOOTH_SIN_TOLERANCE and dot > 0


def contour_to_dict(contour) -> dict[str, Any]:
    points = list(contour)
    n = len(points)
    closed = bool(contour.closed)
    on_curve_type = "qcurve" if contour.is_quadratic else "curve"
    out = []
    for i, p in enumerate(points):
        entry: dict[str, Any] = {"x": _num(p.x), "y": _num(p.y)}
        if p.on_curve:
            is_open_end = not closed and (i == 0 or i == n - 1)
            prev = points[i - 1]  # index -1 wraps for closed contours
            if not closed and i == 0:
                kind = "move"
            else:
                kind = "line" if prev.on_curve else on_curve_type
            entry["type"] = kind
            entry["smooth"] = False if is_open_end else _is_smooth(prev, p, points[(i + 1) % n])
        out.append(entry)
    return {"closed": closed, "points": out}


def glyph_to_dict(glyph, layer: str | int = "Fore") -> dict[str, Any]:
    xmin, ymin, xmax, ymax = glyph.boundingBox()
    empty = xmin == xmax == ymin == ymax == 0
    contours = [contour_to_dict(c) for c in glyph.layers[layer]]
    return {
        "name": glyph.glyphname,
        "unicode": glyph.unicode if glyph.unicode >= 0 else None,
        "width": _num(glyph.width),
        "leftSideBearing": None if empty else _num(glyph.left_side_bearing),
        "rightSideBearing": None if empty else _num(glyph.right_side_bearing),
        "bbox": None if empty else [_num(xmin), _num(ymin), _num(xmax), _num(ymax)],
        "contours": contours,
        "components": [
            {"glyph": name, "transform": [_num(v) for v in matrix]}
            for name, matrix, *_ in glyph.references
        ],
        "anchors": [
            {"name": a[0], "type": a[1], "x": _num(a[2]), "y": _num(a[3])}
            for a in glyph.anchorPoints
        ],
    }


def font_to_dict(font) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "path": font.path,
        "fontName": font.fontname,
        "familyName": font.familyname,
        "fullName": font.fullname,
        "weight": font.weight,
        "unitsPerEm": font.em,
        "ascent": font.ascent,
        "descent": font.descent,
        "italicAngle": _num(font.italicangle),
        "isQuadratic": bool(font.is_quadratic),
        "glyphCount": sum(1 for _ in font.glyphs()),
        "glyphOrder": [g.glyphname for g in font.glyphs()],
    }
