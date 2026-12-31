"""Compatibility between masters (M15.2): can each glyph be interpolated between the masters of a family?

Every master is compared with the default master. Two outlines interpolate when they have the same contours in the
same order, each with the same run of on- and off-curve points from the same start point, in the same direction.
A start point, direction or contour order that differs is fixed safely here: the master's own contours are turned,
reversed or reordered to follow the default master (the shape does not change). A different number of contours or
points, missing glyphs, different components or anchors are left for the designer and only reported.
Stroke skeletons (Shape/Stroke mode) are editor data left out of exports, so they are not compared.
"""

from __future__ import annotations

import itertools
from typing import Any

from .family import get_family, master_entries
from .glyph_commands import _commit, _snapshot, _restore, _write
from .kern_groups import membership
from ..model import contour_to_dict
from .registry import EngineError, Param, command
from .session import Session

MAX_ORDER_SEARCH = 7  # contours tried in every order up to this count; more are matched greedily


# -- outlines as plain data ---------------------------------------------------------

def outline(glyph) -> list[dict[str, Any]]:
    """The glyph's exported contours (stroke skeletons left out)."""
    return [c for c in (contour_to_dict(c) for c in glyph.foreground) if c.get("stroke") is not True]


def pattern(contour: dict[str, Any]) -> str:
    """On/off-curve run: 'o' on-curve, '.' off-curve, with the contour's openness."""
    return ("c" if contour["closed"] else "o") + ":" + "".join("o" if "type" in p else "." for p in contour["points"])


def _retype(points: list[dict[str, Any]], closed: bool, quad: bool) -> list[dict[str, Any]]:
    """Set each on-curve point's type from its neighbour, as after turning or reversing a contour."""
    n = len(points)
    out = []
    for i, p in enumerate(points):
        p = dict(p)
        if "type" in p:
            if not closed and i == 0:
                p["type"] = "move"
            else:
                prev = points[i - 1]
                p["type"] = "line" if "type" in prev else ("qcurve" if quad else "curve")
        out.append(p)
    return out


def _quad(contour: dict[str, Any]) -> bool:
    return any(p.get("type") == "qcurve" for p in contour["points"])


def variants(contour: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """The same contour from every start point and in both directions: (what changed, contour)."""
    pts = contour["points"]
    closed = contour["closed"]
    quad = _quad(contour)
    out = [("", contour)]
    rev = list(reversed(pts))
    if not closed:
        out.append(("direction", {**contour, "points": _retype(rev, False, quad)}))
        return out
    for flipped, seq in ((False, pts), (True, rev)):
        for k in range(len(seq)):
            if not flipped and k == 0:
                continue
            if "type" not in seq[k]:
                continue  # a contour starts on an on-curve point
            turned = seq[k:] + seq[:k]
            what = ",".join(w for w, on in (("direction", flipped), ("startPoint", seq[k] is not pts[0])) if on)
            out.append((what, {**contour, "points": _retype(turned, True, quad)}))
    return out


def _dist(a: dict[str, Any], b: dict[str, Any]) -> float:
    return sum((p["x"] - q["x"]) ** 2 + (p["y"] - q["y"]) ** 2 for p, q in zip(a["points"], b["points"]))


def _centre(c: dict[str, Any]) -> tuple[float, float]:
    xs = [p["x"] for p in c["points"]] or [0]
    ys = [p["y"] for p in c["points"]] or [0]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2


def _best_variant(ref: dict[str, Any], c: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    """The turn/reversal of c whose points line up with ref, closest first; None when no structure matches."""
    want = pattern(ref)
    best = None
    for what, v in variants(c):
        if pattern(v) != want:
            continue
        d = _dist(ref, v)
        if best is None or d < best[0] - 1e-6 or (abs(d - best[0]) <= 1e-6 and what == ""):
            best = (d, what, v)
    return (best[1], best[2]) if best else None


def match(ref: list[dict[str, Any]], other: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], set[str]] | None:
    """Reorder, turn and reverse other's contours to follow ref. Returns (the fixed contours, what was changed),
    or None when they cannot be made to match (different counts or point structure)."""
    if len(ref) != len(other):
        return None
    n = len(ref)
    options = [[_best_variant(r, c) for c in other] for r in ref]

    def cost(i: int, j: int) -> float:
        o = options[i][j]
        if o is None:
            return float("inf")
        (cx, cy), (dx, dy) = _centre(ref[i]), _centre(other[j])
        return (cx - dx) ** 2 + (cy - dy) ** 2 + _dist(ref[i], o[1]) / max(1, len(ref[i]["points"]))

    if n <= MAX_ORDER_SEARCH:
        best = None
        for perm in itertools.permutations(range(n)):
            total = sum(cost(i, perm[i]) for i in range(n))
            if total < float("inf") and (best is None or total < best[0] - 1e-6 or (abs(total - best[0]) <= 1e-6 and perm == tuple(range(n)))):
                best = (total, perm)
        if best is None:
            return None
        perm = best[1]
    else:
        free = set(range(n))
        perm_list = []
        for i in range(n):
            j = min(free, key=lambda j: cost(i, j), default=None)
            if j is None or cost(i, j) == float("inf"):
                return None
            perm_list.append(j)
            free.remove(j)
        perm = tuple(perm_list)
    changed: set[str] = set()
    if tuple(perm) != tuple(range(n)):
        changed.add("contourOrder")
    fixed = []
    for i, j in enumerate(perm):
        what, v = options[i][j]
        changed |= {w for w in what.split(",") if w}
        fixed.append(v)
    return fixed, changed


# -- the report ---------------------------------------------------------------------

def glyph_issues(name: str, ref_glyph, glyph) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    a, b = outline(ref_glyph), outline(glyph)
    if len(a) != len(b):
        out.append({"kind": "contourCount", "message": f"{len(b)} contours, the default master has {len(a)}", "fixable": False})
    else:
        m = match(a, b)
        if m is None:
            diff = [i + 1 for i, (x, y) in enumerate(zip(a, b)) if sorted(pattern(x)) != sorted(pattern(y))]
            where = f" (contour {', '.join(map(str, diff[:4]))})" if diff else ""
            out.append({"kind": "pointStructure", "message": f"points differ from the default master{where}", "fixable": False})
        else:
            for what in sorted(m[1]):
                label = {"contourOrder": "contours are in another order", "startPoint": "a contour starts at another point",
                         "direction": "a contour runs the other way"}[what]
                out.append({"kind": what, "message": label, "fixable": True})
    ra = sorted(n for n, *_ in ref_glyph.references)
    rb = sorted(n for n, *_ in glyph.references)
    if ra != rb:
        out.append({"kind": "components", "message": f"components {', '.join(rb) or 'none'}; the default master has {', '.join(ra) or 'none'}", "fixable": False})
    aa = sorted((x[0], x[1]) for x in ref_glyph.anchorPoints)
    ab = sorted((x[0], x[1]) for x in glyph.anchorPoints)
    if aa != ab:
        out.append({"kind": "anchors", "message": "anchors differ from the default master", "fixable": False})
    for issue in out:
        issue["glyph"] = name
    return out


def check(session: Session, fam) -> dict[str, Any]:
    default = fam.default_master()
    if default is None or default.font_id not in session.fonts:
        raise EngineError("open the default master first", "invalid_params")
    ref = session.fonts[default.font_id].font
    masters = []
    bad: dict[str, set[str]] = {}
    for m, entry in master_entries(session, fam):
        if m is default:
            continue
        font = entry.font
        issues: list[dict[str, Any]] = []
        ref_names = {g.glyphname for g in ref.glyphs()}
        names = {g.glyphname for g in font.glyphs()}
        for n in sorted(ref_names - names):
            issues.append({"glyph": n, "kind": "missing", "message": f"not in {m.name}", "fixable": False})
        for n in sorted(names - ref_names):
            issues.append({"glyph": n, "kind": "extra", "message": "not in the default master", "fixable": False})
        for n in sorted(ref_names & names):
            issues.extend(glyph_issues(n, ref[n], font[n]))
        la, ra = membership(ref)
        lb, rb = membership(font)
        if la != lb or ra != rb:
            issues.append({"glyph": None, "kind": "kerningGroups", "message": "kerning groups differ from the default master", "fixable": False})
        for i in issues:
            if i["glyph"]:
                bad.setdefault(i["glyph"], set()).add(m.name)
        masters.append({
            "fontId": m.font_id, "name": m.name, "issues": issues,
            "fixable": sum(1 for i in issues if i["fixable"]),
            "glyphs": len({i["glyph"] for i in issues if i["glyph"]}),
        })
    closed = [m.name for m in fam.masters if m.font_id not in session.fonts]
    return {
        "familyId": fam.id,
        "defaultFontId": default.font_id,
        "masters": masters,
        "incompatible": {g: sorted(v) for g, v in sorted(bad.items())},
        "notOpen": closed,
        "compatible": not bad and not any(m["issues"] for m in masters),
    }


@command(
    "family.checkCompatibility",
    "Check that every master can be interpolated with the default master: glyphs, contours, points, start points, "
    "direction, components, anchors, kerning groups. Issues marked fixable can be fixed with family.fixCompatibility",
    familyId=Param(str),
)
def family_check(session: Session, familyId: str) -> dict[str, Any]:
    return check(session, get_family(session, familyId))


@command(
    "family.fixCompatibility",
    "Fix the safe compatibility issues: turn, reverse and reorder contours of the other masters to follow the default "
    "master (shapes do not change). One undo step per master. glyphs: only these (default: all)",
    familyId=Param(str), glyphs=Param(list, False), mutates=True,
)
def family_fix(session: Session, familyId: str, glyphs: list | None = None) -> dict[str, Any]:
    fam = get_family(session, familyId)
    default = fam.default_master()
    if default is None or default.font_id not in session.fonts:
        raise EngineError("open the default master first", "invalid_params")
    ref = session.fonts[default.font_id].font
    fixed: dict[str, list[str]] = {}
    for m, entry in master_entries(session, fam):
        if m is default:
            continue
        font = entry.font
        names = [n for n in (glyphs or [g.glyphname for g in ref.glyphs()]) if n in ref and n in font]
        changes: dict[str, list[dict[str, Any]]] = {}
        for n in names:
            a, b = outline(ref[n]), outline(font[n])
            r = match(a, b) if len(a) == len(b) else None
            if r and r[1]:
                skeletons = [c for c in (contour_to_dict(c) for c in font[n].foreground) if c.get("stroke") is True]
                changes[n] = r[0] + skeletons
        if not changes:
            continue
        before = {n: _snapshot(font[n], "Fore") for n in changes}
        after = {n: {"layer": "Fore", "contours": c, "width": font[n].width} for n, c in changes.items()}

        def apply(snaps, entry=entry):
            def run() -> None:
                for n, s in snaps.items():
                    _restore(session, entry, n, s)
            return run

        for n, c in changes.items():
            _write(session, entry, n, "Fore", c)
        _commit(session, entry, "Match masters", list(changes), apply(before), apply(after))
        fixed[m.name] = sorted(changes)
    return {**check(session, fam), "fixed": fixed}


@command(
    "family.copyGlyph",
    "Copy a glyph's outline and width from one master to other masters (all others by default), as a start to draw "
    "it heavier or lighter. A glyph a master lacks is created. One undo step per master",
    familyId=Param(str), fromFontId=Param(str), glyph=Param(str), toFontIds=Param(list, False), mutates=True,
)
def family_copy_glyph(session: Session, familyId: str, fromFontId: str, glyph: str, toFontIds: list | None = None) -> dict[str, Any]:
    fam = get_family(session, familyId)
    source = session.get(fromFontId).font
    if glyph not in source:
        raise EngineError(f"glyph '{glyph}' not found", "unknown_glyph", {"glyph": glyph})
    src = source[glyph]
    contours = [contour_to_dict(c) for c in src.foreground]
    targets = [(m, e) for m, e in master_entries(session, fam) if e.id != fromFontId and (toFontIds is None or e.id in toFontIds)]
    if not targets:
        raise EngineError("no other open master to copy to", "invalid_params")
    copied = []
    for m, entry in targets:
        font = entry.font
        created = glyph not in font
        if created:
            font.createChar(src.unicode if src.unicode >= 0 else -1, glyph)
        before = None if created else _snapshot(font[glyph], "Fore")
        after = {"layer": "Fore", "contours": contours, "width": src.width}

        def undo(entry=entry, before=before, created=created):
            if created:
                entry.font.removeGlyph(glyph)
            else:
                _restore(session, entry, glyph, before)

        def redo(entry=entry, after=after, created=created):
            if created and glyph not in entry.font:
                entry.font.createChar(src.unicode if src.unicode >= 0 else -1, glyph)
            _restore(session, entry, glyph, after)

        redo()
        _commit(session, entry, f"Copy {glyph} from master", [glyph], undo, redo)
        if created:
            session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=[glyph], reload=True)
        copied.append(m.name)
    return {"glyph": glyph, "copiedTo": copied}
