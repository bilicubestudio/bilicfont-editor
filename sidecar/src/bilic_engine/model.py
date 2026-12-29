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


IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def _compose(inner, outer):
    """Matrix for applying `inner` first, then `outer` (PostScript [a b c d e f])."""
    a1, b1, c1, d1, e1, f1 = inner
    a2, b2, c2, d2, e2, f2 = outer
    return (
        a1 * a2 + b1 * c2, a1 * b2 + b1 * d2,
        c1 * a2 + d1 * c2, c1 * b2 + d1 * d2,
        e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2,
    )


def decomposed_contours(glyph, matrix=IDENTITY, depth: int = 0) -> list[dict[str, Any]]:
    """The glyph's contours with components resolved, in font units."""
    a, b, c, d, e, f = matrix
    out = []
    for contour in glyph.layers["Fore"]:
        cd = contour_to_dict(contour)
        if matrix != IDENTITY:
            for p in cd["points"]:
                x, y = p["x"], p["y"]
                p["x"], p["y"] = _num(a * x + c * y + e), _num(b * x + d * y + f)
        out.append(cd)
    if depth < 8:  # guard against reference cycles
        font = glyph.font
        for name, ref_matrix, *_ in glyph.references:
            if name in font:
                out.extend(decomposed_contours(font[name], _compose(tuple(ref_matrix), matrix), depth + 1))
    return out


def contours_to_svg_path(contours: list[dict[str, Any]]) -> str:
    """SVG path data in font units (y up; the UI flips it when drawing)."""
    parts: list[str] = []
    for contour in contours:
        pts = contour["points"]
        if not pts:
            continue
        closed = contour["closed"]
        start = next((i for i, p in enumerate(pts) if "type" in p), None)
        if start is None:  # all off-curve quadratic contour: start at an implied midpoint
            p0, p1 = pts[0], pts[1 % len(pts)]
            pts = [{"x": (p0["x"] + p1["x"]) / 2, "y": (p0["y"] + p1["y"]) / 2, "type": "qcurve"}] + pts[1:] + [p0]
            start = 0
        if closed:
            pts = pts[start:] + pts[:start] + [pts[start]]
        first = pts[0]
        parts.append(f"M{_fmt(first['x'])} {_fmt(first['y'])}")
        pending: list[dict[str, Any]] = []
        for p in pts[1:]:
            if "type" not in p:
                pending.append(p)
                continue
            if not pending:
                parts.append(f"L{_fmt(p['x'])} {_fmt(p['y'])}")
            elif p["type"] == "curve" and len(pending) == 2:
                c1, c2 = pending
                parts.append(f"C{_fmt(c1['x'])} {_fmt(c1['y'])} {_fmt(c2['x'])} {_fmt(c2['y'])} {_fmt(p['x'])} {_fmt(p['y'])}")
            else:  # quadratic run with implied on-curve points between off-curves
                for i, q in enumerate(pending):
                    if i + 1 < len(pending):
                        nx = (q["x"] + pending[i + 1]["x"]) / 2
                        ny = (q["y"] + pending[i + 1]["y"]) / 2
                    else:
                        nx, ny = p["x"], p["y"]
                    parts.append(f"Q{_fmt(q['x'])} {_fmt(q['y'])} {_fmt(nx)} {_fmt(ny)}")
            pending = []
        if closed:
            parts.append("Z")
    return "".join(parts)


def _fmt(v: float) -> str:
    return str(_num(v))


def glyph_summary(glyph, with_outline: bool = True) -> dict[str, Any]:
    """Light-weight glyph info for the font overview grid."""
    contours = decomposed_contours(glyph) if with_outline else None
    entry: dict[str, Any] = {
        "name": glyph.glyphname,
        "unicode": glyph.unicode if glyph.unicode >= 0 else None,
        "width": _num(glyph.width),
        "hasComponents": bool(glyph.references),
    }
    if with_outline:
        entry["svgPath"] = contours_to_svg_path(contours)
    return entry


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
