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
        name = point_name(p)
        if name:
            entry["name"] = name
        if p.on_curve:
            is_open_end = not closed and (i == 0 or i == n - 1)
            prev = points[i - 1]  # index -1 wraps for closed contours
            if not closed and i == 0:
                kind = "move"
            else:
                kind = "line" if prev.on_curve else on_curve_type
            entry["type"] = kind
            entry["smooth"] = False if is_open_end else _is_smooth(prev, p, points[(i + 1) % n])
            w = _width_of(p)
            if w is not None:
                entry["w"] = w
            if CORNER_JOIN in _name_tags(p):
                entry["cornerJoin"] = True
            if ROUND_START in _name_tags(p):
                entry["roundStart"] = True
            trap = _trap_of(p)
            if trap:
                entry["trap"] = trap
        out.append(entry)
    result: dict[str, Any] = {"closed": closed, "points": out}
    if getattr(contour, "name", None):
        result["name"] = contour.name
    group = group_of(contour)
    if group:
        result["group"] = group
    first = next((p for p in contour if p.on_curve), None)
    if first is not None:
        if HIDDEN in _name_tags(first):
            result["hidden"] = True
        if LOCKED in _name_tags(first):
            result["locked"] = True
    if closed and is_skeleton(contour):
        result["stroke"] = True
    elif not closed and any(PLAIN in _name_tags(p) for p in contour if p.on_curve):
        result["stroke"] = False
    return result


# Editor data kept in a point's name, as space-separated tags, so files and undo keep it.
WIDTH_PREFIX = "w:"  # Width tool: the stroke width at this point ("w:40")
CORNER_JOIN = "cj"  # Round corners: two rounded corners meet here, and both stay re-editable
ROUND_START = "rc"  # Round corners: a rounded corner's curve starts here, so it stays re-editable
TRAP_PREFIX = "it:"  # Ink trap: the trap's deepest point with its size and depth ("it:20,15"), so it stays re-editable
SKELETON = "sk"  # On the first on-curve point of a closed contour: it is a stroke skeleton, not an outline
PLAIN = "pl"  # On the first on-curve point of an open path: a plain path (drawn in Shape mode), not stroked
GROUP_PREFIX = "g:"  # On the first on-curve point: the contour belongs to this group (Element > Group, "g:Group1")
HIDDEN = "hd"  # On the first on-curve point: hidden in the editor (Objects panel); still exported
LOCKED = "lk"  # On the first on-curve point: locked in the editor, seen but not picked (Objects panel)


_TAGS = {CORNER_JOIN, ROUND_START, SKELETON, PLAIN, HIDDEN, LOCKED}
_PREFIXES = (WIDTH_PREFIX, TRAP_PREFIX, GROUP_PREFIX)
NAME_MAX = 63


def point_name(p) -> str | None:
    """The user's name for a point (Path > Name point): the one tag in its name that is not editor data."""
    for tag in _name_tags(p):
        if tag not in _TAGS and not tag.startswith(_PREFIXES):
            return tag
    return None


def check_name(value: Any, what: str, point: bool = False) -> str | None:
    """A point or contour name: one word of printable characters, without quotes; empty for no name."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or len(value) > NAME_MAX or not value.isprintable() or any(
            ch.isspace() or ch in "\"" for ch in value):
        raise OutlineError(f"{what}: a name is one word of up to {NAME_MAX} characters, without spaces or quotes")
    if point and (value in _TAGS or value.startswith(_PREFIXES)):
        raise OutlineError(f"{what}: '{value}' is kept for the editor's own data; pick another name")
    return value


def group_of(contour) -> str | None:
    """The group a contour belongs to (Element > Group), or None."""
    for p in contour:
        if p.on_curve:
            for tag in _name_tags(p):
                if tag.startswith(GROUP_PREFIX) and len(tag) > len(GROUP_PREFIX):
                    return tag[len(GROUP_PREFIX):]
    return None


def is_skeleton(contour) -> bool:
    """A closed contour drawn as a stroke skeleton (Shape/Stroke mode): stroked in the editor, left out of exports."""
    return any(SKELETON in _name_tags(p) for p in contour if p.on_curve)


def _name_tags(p) -> list[str]:
    return (getattr(p, "name", None) or "").split()


def _trap_of(p) -> list[float] | None:
    """The size and depth of the ink trap whose deepest point this is, or None."""
    for tag in _name_tags(p):
        if tag.startswith(TRAP_PREFIX):
            try:
                size, depth = (float(v) for v in tag[len(TRAP_PREFIX):].split(","))
            except ValueError:
                return None
            return [_num(size), _num(depth)] if size > 0 and depth > 0 else None
    return None


def _width_of(p) -> float | None:
    """A stroke width the Width tool set at this point, or None."""
    for tag in _name_tags(p):
        if tag.startswith(WIDTH_PREFIX):
            try:
                w = float(tag[len(WIDTH_PREFIX):])
            except ValueError:
                return None
            return _num(w) if w > 0 else None
    return None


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
        last = len(pts) - 1
        for i, p in enumerate(pts[1:], start=1):
            if "type" not in p:
                pending.append(p)
                continue
            if not pending and closed and i == last:
                break  # "Z" draws the closing line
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


def save_copy(font, path: str) -> None:
    """Save `font` to `path` as a copy, not as a save: FontForge clears every glyph's "changed" mark when it saves,
    which Select > Changed glyphs reads, so the marks are put back."""
    changed = [g for g in font.glyphs() if g.changed]
    try:
        font.save(path)
    finally:
        for g in changed:
            g.changed = True


def mark_color(glyph) -> str | None:
    """The glyph's mark colour as #rrggbb, or None (FontForge keeps a negative value for "no colour")."""
    c = glyph.color
    return None if c is None or c < 0 or c > 0xFFFFFF else f"#{c:06x}"


# The editor's stroke pen (its bar's width, cap, join and nib), which the app sends with view.setStrokePen: a glyph's
# picture in the overview draws its stroked paths with it, as the editor shows them, though they stay paths until
# Expand stroke. SUMMARY_STROKE (set by glyph_commands) turns stroked contours into filled outlines.
STROKE_PEN: dict[str, Any] = {"width": 80, "cap": "round", "join": "round", "nib": "round", "angle": 30, "ratio": 0.2}
SUMMARY_STROKE = None


def is_stroked(cd: dict[str, Any]) -> bool:
    """An open path that is stroked (not a plain one drawn in Shape mode), or a closed stroke skeleton."""
    if cd.get("closed"):
        return cd.get("stroke") is True
    return cd.get("stroke") is not False and len(cd.get("points", [])) > 1


def display_contours(contours: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The contours as the glyph looks: stroked paths as the outlines of their stroke."""
    stroked = [c for c in contours if is_stroked(c)]
    if not stroked or SUMMARY_STROKE is None:
        return contours
    try:
        return [c for c in contours if not is_stroked(c)] + SUMMARY_STROKE(stroked)
    except Exception:  # a path FontForge cannot stroke keeps its old picture rather than failing the whole grid
        return contours


def has_strokes(glyph) -> bool:
    """Whether the glyph has open paths or stroke skeletons (cheap: a plain path counts too)."""
    return any((not c.closed and len(c) > 1) or (c.closed and is_skeleton(c)) for c in glyph.layers["Fore"])


def glyph_summary(glyph, with_outline: bool = True) -> dict[str, Any]:
    """Light-weight glyph info for the font overview grid."""
    contours = decomposed_contours(glyph) if with_outline else None
    entry: dict[str, Any] = {
        "name": glyph.glyphname,
        "unicode": glyph.unicode if glyph.unicode >= 0 else None,
        "width": _num(glyph.width),
        "hasComponents": bool(glyph.references),
        "color": mark_color(glyph),
    }
    if with_outline:
        entry["svgPath"] = contours_to_svg_path(display_contours(contours))
    return entry


class OutlineError(ValueError):
    """The contour data cannot be turned into a FontForge contour."""


def _check_contour(index: int, cd: Any) -> tuple[list[dict[str, Any]], bool]:
    if not isinstance(cd, dict) or not isinstance(cd.get("points"), list):
        raise OutlineError(f"contour {index}: expected {{closed, points}}")
    points = cd["points"]
    closed = bool(cd.get("closed", True))
    for j, p in enumerate(points):
        if not isinstance(p, dict) or not all(isinstance(p.get(k), (int, float)) and not isinstance(p.get(k), bool)
                                              for k in ("x", "y")):
            raise OutlineError(f"contour {index} point {j}: x and y must be numbers")
        kind = p.get("type")
        if kind not in (None, "move", "line", "curve", "qcurve"):
            raise OutlineError(f"contour {index} point {j}: unknown type '{kind}'")
        if kind == "move" and (closed or j != 0):
            raise OutlineError(f"contour {index} point {j}: 'move' is only allowed as the first point of an open contour")
    if not closed and points and "type" not in points[0]:
        raise OutlineError(f"contour {index}: an open contour must start with an on-curve point")
    if not closed and points and "type" not in points[-1]:
        raise OutlineError(f"contour {index}: an open contour must end with an on-curve point")
    return points, closed


def _check_cubic_runs(index: int, points: list[dict[str, Any]], closed: bool) -> None:
    """Cubic segments carry exactly two off-curve points (or none for a line)."""
    on = [j for j, p in enumerate(points) if "type" in p]
    if not on:
        raise OutlineError(f"contour {index}: a cubic contour needs on-curve points")
    n = len(points)
    for k, j in enumerate(on):
        if k == 0 and not closed:
            continue
        prev = on[k - 1] if k > 0 else on[-1] - n
        run = j - prev - 1
        if run not in (0, 2):
            raise OutlineError(f"contour {index} point {j}: a cubic segment needs 0 or 2 off-curve points, got {run}")


def _quadratic_to_cubic(index: int, points: list[dict[str, Any]], closed: bool) -> list[dict[str, Any]]:
    """Rewrite every qcurve segment as cubic segments with the same shape.

    A run of n quadratic off-curve points has n-1 implied on-curve midpoints; each
    quadratic piece (s, q, e) becomes the cubic (s, s+2/3(q-s), e+2/3(q-e), e).
    """
    start = next((j for j, p in enumerate(points) if "type" in p), None)
    if start is None:
        raise OutlineError(f"contour {index}: needs at least one on-curve point")
    seq = points[start:] + points[:start] if closed else points
    out: list[dict[str, Any]] = [dict(seq[0])]
    if out[0].get("type") == "qcurve":
        out[0]["type"] = "curve"
    cur = (seq[0]["x"], seq[0]["y"])
    pending: list[dict[str, Any]] = []
    tail = seq[1:] + ([seq[0]] if closed else [])
    for i, p in enumerate(tail):
        is_closing = closed and i == len(tail) - 1
        if "type" not in p:
            pending.append(p)
            continue
        if p["type"] == "qcurve" and pending:
            for k, q in enumerate(pending):
                if k + 1 < len(pending):
                    end = ((q["x"] + pending[k + 1]["x"]) / 2, (q["y"] + pending[k + 1]["y"]) / 2)
                else:
                    end = (p["x"], p["y"])
                c1 = (cur[0] + 2 / 3 * (q["x"] - cur[0]), cur[1] + 2 / 3 * (q["y"] - cur[1]))
                c2 = (end[0] + 2 / 3 * (q["x"] - end[0]), end[1] + 2 / 3 * (q["y"] - end[1]))
                out.append({"x": c1[0], "y": c1[1]})
                out.append({"x": c2[0], "y": c2[1]})
                if k + 1 < len(pending):
                    out.append({"x": end[0], "y": end[1], "type": "curve", "smooth": True})
                cur = end
            kind = "curve"
        else:
            out.extend(pending)
            kind = "line" if p["type"] in ("line", "qcurve") else p["type"]
        pending = []
        cur = (p["x"], p["y"])
        if is_closing:
            out[0]["type"] = kind
        else:
            out.append({**p, "type": kind})
    return out


def dict_to_contour(ff, index: int, cd: Any, quadratic: bool):
    """Build a fontforge.contour from the JSON outline format, converted to the layer's curve type."""
    points, closed = _check_contour(index, cd)
    kinds = {p.get("type") for p in points}
    source_quadratic = "qcurve" in kinds and "curve" not in kinds
    if "qcurve" in kinds and "curve" in kinds:
        # e.g. the pen tool adding cubic segments to a contour already converted for a
        # TrueType layer: raise the quadratic segments to cubic first (exactly), then convert.
        points = _quadratic_to_cubic(index, points, closed)
    if not source_quadratic:
        _check_cubic_runs(index, points, closed)
    contour = ff.contour()
    contour.is_quadratic = source_quadratic
    convert = source_quadratic != quadratic
    names: list[tuple[float, float, str]] = []
    skeleton = closed and cd.get("stroke") is True
    plain = not closed and cd.get("stroke") is False
    contour_name = check_name(cd.get("name"), f"contour {index}")
    group = check_name(cd.get("group"), f"contour {index} group")
    first_on = True
    for j, p in enumerate(points):
        pt = ff.point(p["x"], p["y"], "type" in p)
        tags = []
        name = check_name(p.get("name"), f"contour {index} point {j}", point=True)
        if name:
            tags.append(name)
        if "type" in p:
            if skeleton:
                tags.append(SKELETON)
                skeleton = False
            if plain:
                tags.append(PLAIN)
                plain = False
            if group:
                tags.append(f"{GROUP_PREFIX}{group}")
                group = None
            if first_on:
                if cd.get("hidden") is True:
                    tags.append(HIDDEN)
                if cd.get("locked") is True:
                    tags.append(LOCKED)
                first_on = False
            w = p.get("w")
            if isinstance(w, (int, float)) and not isinstance(w, bool) and w > 0:
                tags.append(f"{WIDTH_PREFIX}{_num(round(float(w), 2))}")
            if p.get("cornerJoin") is True:
                tags.append(CORNER_JOIN)
            if p.get("roundStart") is True:
                tags.append(ROUND_START)
            trap = p.get("trap")
            if (isinstance(trap, list) and len(trap) == 2
                    and all(isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 for v in trap)):
                tags.append(f"{TRAP_PREFIX}{_num(round(float(trap[0]), 2))},{_num(round(float(trap[1]), 2))}")
        if tags:
            names.append((p["x"], p["y"], " ".join(tags)))
            if not convert:
                pt.name = names[-1][2]
        contour += pt
    contour.closed = closed
    if contour_name:
        contour.name = contour_name
    if convert:
        # FontForge corrupts memory when it converts a contour holding named points (the engine then dies), so
        # convert it bare and name the points again: on-curve points keep their place through the conversion.
        contour.is_quadratic = quadratic
        for x, y, name in names:
            for k, q in enumerate(contour):
                if q.on_curve and not q.name and q.x == x and q.y == y:
                    q.name = name
                    contour[k] = q
                    break
    return contour


def contours_to_layer(ff, contours: Any, quadratic: bool):
    if not isinstance(contours, list):
        raise OutlineError("contours must be a list")
    layer = ff.layer()
    layer.is_quadratic = quadratic  # set while empty; assigning mixed types crashes FontForge
    for i, cd in enumerate(contours):
        if isinstance(cd, dict) and cd.get("points") == []:
            continue  # an empty contour is simply dropped
        layer += dict_to_contour(ff, i, cd, quadratic)
    return layer


def _glyph_top(font, name: str) -> int | float | None:
    if name in font:
        g = font[name]
        _, ymin, _, ymax = g.boundingBox()
        if ymax > ymin:
            return _num(ymax)
    return None


def vertical_metrics(font) -> dict[str, Any]:
    """x-height and cap height from OS/2, measured from x and H when OS/2 has none.

    FontForge's own font.xHeight is avoided: in headless builds it fails on
    fonts without glyphs and leaves the font in a broken state.
    """
    x_height = font.os2_xheight or _glyph_top(font, "x")
    cap_height = font.os2_capheight or _glyph_top(font, "H")
    return {"xHeight": x_height, "capHeight": cap_height}


def _sets_pitch(g) -> bool:
    """A glyph FontForge counts when it works out whether a font is fixed-pitch: drawn, and not zero-width."""
    if not g.width or g.glyphname in (".null", "nonmarkingreturn"):
        return False
    return bool(len(g.foreground) or g.references)


def ensure_cid_subfonts_safe(font) -> list[str]:
    """Give every subfont of a CID-keyed font a glyph FontForge can take a pitch from.

    FontForge's SFOneWidth never ends when a subfont has none (a `continue` in its do-while loop skips the
    counter), and it runs on the first read or write of any OS/2 or hhea value of a subfont whose OS/2 info is not
    set yet, a new blank subfont for one, and on export. Such a subfont gets a boxed .notdef on the next free CID.
    Returns the names of the subfonts that got one."""
    if not getattr(font, "is_cid", False) or font.cidsubfontcnt < 1:
        return []
    fixed: list[str] = []
    current = font.cidsubfont
    try:
        names: set[str] = set()
        empty: list[int] = []
        for i in range(font.cidsubfontcnt):
            font.cidsubfont = i  # switching also rebuilds the subfont's CID map, which a new subfont lacks
            glyphs = list(font.glyphs())
            names.update(g.glyphname for g in glyphs)
            if not any(_sets_pitch(g) for g in glyphs):
                empty.append(i)
        for i in empty:
            font.cidsubfont = i
            name = ".notdef" if ".notdef" not in names else next(
                f".notdef.{n}" for n in range(2, 10000) if f".notdef.{n}" not in names)
            names.add(name)
            g = font.createChar(-1, name)  # the CID after the last one, in this subfont
            em = int(font.em)
            x0, x1, y1, t = round(em * 0.05), round(em * 0.45), round(em * 0.7), max(1, round(em * 0.04))
            pen = g.glyphPen()
            for path in (((x0, 0), (x0, y1), (x1, y1), (x1, 0)),
                         ((x0 + t, t), (x1 - t, t), (x1 - t, y1 - t), (x0 + t, y1 - t))):
                pen.moveTo(path[0])
                for pt in path[1:]:
                    pen.lineTo(pt)
                pen.closePath()
            pen = None
            g.width = round(em / 2)
            fixed.append(font.cidsubfontnames[i])
    finally:
        font.cidsubfont = current
    return fixed


def font_to_dict(font) -> dict[str, Any]:
    ensure_cid_subfonts_safe(font)
    # A CID-keyed font's own names, not those of the subfont shown: the tab keeps its name when the subfont changes.
    cid = bool(getattr(font, "is_cid", False))
    return {
        "schemaVersion": SCHEMA_VERSION,
        "path": font.path,
        "fontName": (font.cidfontname if cid else "") or font.fontname,
        "familyName": (font.cidfamilyname if cid else "") or font.familyname,
        "fullName": (font.cidfullname if cid else "") or font.fullname,
        "weight": font.weight,
        "unitsPerEm": font.em,
        "ascent": font.ascent,
        "descent": font.descent,
        "italicAngle": _num(font.italicangle),
        "lineGap": font.hhea_linegap,
        **vertical_metrics(font),
        "isQuadratic": bool(font.is_quadratic),
        "glyphCount": sum(1 for _ in font.glyphs()),
        "glyphOrder": [g.glyphname for g in font.glyphs()],
    }
