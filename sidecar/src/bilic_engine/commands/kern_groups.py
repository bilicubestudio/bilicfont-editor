"""Kerning groups (M14.3): left and right groups kept as a FontForge kerning class subtable.

The groups live in the first class subtable of the font's 'kern' lookups, so FontForge reads them and export writes
them as GPOS PairPos format 2. Left groups are the class's first classes (a glyph on the left of a pair), right
groups its second classes. A group is named after its first glyph ("@O"). Glyph pairs live in pair subtables
that come before the class subtable, so a glyph pair between two grouped glyphs is an exception that wins over
the group value.
"""

from __future__ import annotations

import unicodedata
from typing import Any, Callable

from .glyph_commands import _commit, _glyph
from .registry import EngineError, Param, command
from .session import Session
from .spacing_commands import Kerner, _edit_subtable, _kern_subtables, _pairs_of, _write_pairs

GROUP_SUBTABLE = "kern-groups"
SIDES = ("left", "right")

Classes = tuple[tuple, tuple, tuple]  # first classes, second classes, offsets, as FontForge gives them


def class_subtable(font) -> str | None:
    """The class subtable groups are kept in: the first one of the kern lookups."""
    return next((s for s, is_class in _kern_subtables(font) if is_class), None)


def _ensure_class_subtable(font) -> str:
    sub = class_subtable(font)
    if sub:
        return sub
    pair_sub = _edit_subtable(font)
    lookup = font.getLookupOfSubtable(pair_sub)
    last = font.getLookupSubtables(lookup)[-1]
    name = GROUP_SUBTABLE
    while name in font.getLookupSubtables(lookup):
        name += "-1"
    # After the pair subtables, so glyph pairs stay exceptions that win.
    font.addKerningClass(lookup, name, (None,), (None,), (0,), last)
    return name


def _read(font, sub: str | None) -> Classes:
    if sub is None:
        return ((None,), (None,), (0,))
    first, second, offsets = font.getKerningClass(sub)
    return tuple(first), tuple(second), tuple(offsets)


def _groups_of(classes: tuple) -> list[list[str]]:
    """Groups of one side: classes 1 and up, as lists of glyph names (class 0 is 'everything else')."""
    return [list(c) for c in classes[1:] if c]


def _name(glyphs: list[str]) -> str:
    return "@" + glyphs[0]


def groups_summary(font) -> dict[str, Any]:
    sub = class_subtable(font)
    first, second, offsets = _read(font, sub)
    n2 = len(second)
    left = [{"name": _name(list(c)), "glyphs": list(c)} for c in first[1:] if c]
    right = [{"name": _name(list(c)), "glyphs": list(c)} for c in second[1:] if c]
    pairs = []
    for i in range(1, len(first)):
        for j in range(1, n2):
            v = int(offsets[i * n2 + j])
            if v and first[i] and second[j]:
                pairs.append({"left": _name(list(first[i])), "right": _name(list(second[j])), "value": v})
    others = sum(1 for s, is_class in _kern_subtables(font) if is_class) - (1 if sub else 0)
    return {"subtable": sub, "left": left, "right": right, "pairs": pairs, "otherClassSubtables": others}


def membership(font) -> tuple[dict[str, str], dict[str, str]]:
    """Glyph name -> group name, for the left and the right side."""
    first, second, _ = _read(font, class_subtable(font))
    lm = {g: _name(list(c)) for c in first[1:] if c for g in c}
    rm = {g: _name(list(c)) for c in second[1:] if c for g in c}
    return lm, rm


def _apply(font, sub: str, classes: Classes) -> None:
    first, second, offsets = classes
    font.alterKerningClass(sub, tuple(first), tuple(second), tuple(offsets))


def _restorer(font, sub: str, classes: Classes) -> Callable[[], None]:
    return lambda: _apply(font, sub, classes)


def _check_groups(entry, groups: list) -> list[list[str]]:
    out: list[list[str]] = []
    seen: set[str] = set()
    for g in groups:
        glyphs = g.get("glyphs") if isinstance(g, dict) else g
        if not isinstance(glyphs, list) or not all(isinstance(n, str) for n in glyphs):
            raise EngineError("each group needs a list of glyph names", "invalid_params")
        names = [n for n in dict.fromkeys(glyphs) if n]
        if not names:
            continue
        for n in names:
            _glyph(entry, n)
            if n in seen:
                raise EngineError(f"glyph '{n}' is in two groups on the same side", "invalid_params")
            seen.add(n)
        out.append(names)
    return out


@command(
    "kerning.groups", "Kerning groups (left and right, kept as a FontForge kerning class) and the kerning between groups",
    fontId=Param(str),
)
def kerning_groups(session: Session, fontId: str) -> dict[str, Any]:
    return groups_summary(session.get(fontId).font)


@command(
    "kerning.setGroups", "Replace the kerning groups of one side. A group is named after its first glyph; "
    "kerning between groups is kept for groups that keep their first glyph (or most of their glyphs)",
    mutates=True,
    fontId=Param(str), side=Param(str, True, "left or right"),
    groups=Param(list, True, "[{glyphs: [names]}] in order"),
)
def kerning_set_groups(session: Session, fontId: str, side: str, groups: list) -> dict[str, Any]:
    if side not in SIDES:
        raise EngineError("side must be left or right", "invalid_params")
    entry = session.get(fontId)
    font = entry.font
    new = _check_groups(entry, groups)
    sub = _ensure_class_subtable(font)
    before = _read(font, sub)
    first, second, offsets = before
    old = _groups_of(first if side == "left" else second)
    old_index = {tuple(g): i + 1 for i, g in enumerate(old)}  # class number of each old group
    # Each new group takes over the old class with the same first glyph, else the one sharing most glyphs.
    used: set[int] = set()
    origin: list[int | None] = []
    for g in new:
        match = next((old_index[tuple(o)] for o in old if o[0] == g[0] and old_index[tuple(o)] not in used), None)
        if match is None:
            best = max(((len(set(g) & set(o)), old_index[tuple(o)]) for o in old if old_index[tuple(o)] not in used), default=(0, None))
            match = best[1] if best[0] else None
        if match is not None:
            used.add(match)
        origin.append(match)
    n1, n2 = len(first), len(second)
    value = lambda i, j: int(offsets[i * n2 + j])  # noqa: E731
    new_classes = (None, *[tuple(g) for g in new])
    if side == "left":
        rows = [0] + [o if o is not None else -1 for o in origin]
        f2, s2 = new_classes, second
        offs = [0 if r < 0 else value(r, j) for r in rows for j in range(n2)]
    else:
        cols = [0] + [o if o is not None else -1 for o in origin]
        f2, s2 = first, new_classes
        offs = [0 if c < 0 else value(i, c) for i in range(n1) for c in cols]
    after: Classes = (tuple(f2), tuple(s2), tuple(offs))
    _apply(font, sub, after)
    touched = sorted({n for g in new for n in g} | {n for g in old for n in g})
    _commit(session, entry, f"Set {side} kerning groups", touched, _restorer(font, sub, before), _restorer(font, sub, after))
    return {**groups_summary(font), "history": entry.history()}


def _set_group_value(font, left: str, right: str, value: int) -> tuple[str, Classes, Classes]:
    sub = class_subtable(font)
    if sub is None:
        raise EngineError("the font has no kerning groups", "invalid_params")
    before = _read(font, sub)
    first, second, offsets = before
    names1 = [None] + [_name(list(c)) if c else None for c in first[1:]]
    names2 = [None] + [_name(list(c)) if c else None for c in second[1:]]
    if left not in names1:
        raise EngineError(f"no left group '{left}'", "invalid_params")
    if right not in names2:
        raise EngineError(f"no right group '{right}'", "invalid_params")
    i, j = names1.index(left), names2.index(right)
    offs = list(offsets)
    offs[i * len(second) + j] = value
    after: Classes = (first, second, tuple(offs))
    _apply(font, sub, after)
    return sub, before, after


def _pair_writer(font, pairs: dict[tuple[str, str], int | None]) -> Callable[[], None]:
    """Writes glyph pairs (None or 0 removes), each in the pair subtable it already lives in, else the edit one."""
    def run() -> None:
        subs = [s for s, is_class in _kern_subtables(font) if not is_class]
        for (left, right), v in pairs.items():
            sub = next((s for s in subs if right in _pairs_of(font[left], s)), None) or _edit_subtable(font)
            current = _pairs_of(font[left], sub)
            if v:
                current[right] = v
            else:
                current.pop(right, None)
            _write_pairs(font[left], sub, current)
    return run


def _current_pairs(font, keys: list[tuple[str, str]]) -> dict[tuple[str, str], int | None]:
    subs = [s for s, is_class in _kern_subtables(font) if not is_class]
    out: dict[tuple[str, str], int | None] = {}
    for left, right in keys:
        out[(left, right)] = next((_pairs_of(font[left], s)[right] for s in subs if right in _pairs_of(font[left], s)), None)
    return out


def _members(font, ref: str, side: str) -> list[str]:
    summary = groups_summary(font)
    group = next((g for g in summary[side] if g["name"] == ref), None)
    if group is None:
        raise EngineError(f"no {side} group '{ref}'", "invalid_params")
    return group["glyphs"]


@command(
    "kerning.setGroupPair", "Set kerning where either side may be a group ('@O') or a glyph. Group with group sets "
    "the group value; a glyph with a group writes the pair for every glyph of the group (exceptions); 0 removes",
    mutates=True,
    fontId=Param(str), left=Param(str), right=Param(str), value=Param(int),
)
def kerning_set_group_pair(session: Session, fontId: str, left: str, right: str, value: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if abs(value) > 10 * font.em:
        raise EngineError("kerning value is out of range", "invalid_params")
    lg, rg = left.startswith("@"), right.startswith("@")
    if lg and rg:
        sub, before, after = _set_group_value(font, left, right, value)
        members = _members(font, left, "left") + _members(font, right, "right")
        _commit(session, entry, f"Kern {left} {right}", sorted(set(members)), _restorer(font, sub, before), _restorer(font, sub, after))
    else:
        lefts = _members(font, left, "left") if lg else [_glyph(entry, left) and left]
        rights = _members(font, right, "right") if rg else [_glyph(entry, right) and right]
        keys = [(a, b) for a in lefts for b in rights]
        old = _current_pairs(font, keys)
        new = {key: value or None for key in keys}
        _pair_writer(font, new)()
        _commit(session, entry, f"Kern {left} {right}", sorted(set(lefts)), _pair_writer(font, old), _pair_writer(font, new))
    return {**groups_summary(font), "history": entry.history()}


@command(
    "kerning.setAt", "Set the kerning between two glyphs the way the Metrics view does: the group value when both "
    "glyphs are in groups and they have no exception, else a glyph pair. exception=true always writes a glyph pair",
    mutates=True,
    fontId=Param(str), left=Param(str), right=Param(str), value=Param(int),
    exception=Param(bool, False, "write a glyph pair even when both glyphs are in groups"),
)
def kerning_set_at(session: Session, fontId: str, left: str, right: str, value: int, exception: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _glyph(entry, left)
    _glyph(entry, right)
    lm, rm = membership(font)
    has_pair = _current_pairs(font, [(left, right)])[(left, right)] is not None
    if not exception and not has_pair and left in lm and right in rm:
        result = kerning_set_group_pair(session, fontId, lm[left], rm[right], value)
        target = "group"
    else:
        result = kerning_set_group_pair(session, fontId, left, right, value)
        target = "pair"
    return {"target": target, "value": Kerner(font).value(left, right), "history": result["history"]}


# -- suggestions -----------------------------------------------------------------

SAMPLES = 9
PRIORITY = "HOnoIVAvxaTYLEDBPRKUWXZSicdeqbhmpruwyklfjtsgz0123456789"


def _flatten(contour: dict[str, Any]) -> list[tuple[float, float]]:
    """A contour as a polyline (cubic and quadratic curves split into short lines)."""
    pts = contour["points"]
    if not pts:
        return []
    on = [i for i, p in enumerate(pts) if p.get("type")]
    if not on:
        return []
    n = len(pts)
    start = on[0]
    order = [pts[(start + k) % n] for k in range(n)] + [pts[start]]
    out: list[tuple[float, float]] = [(order[0]["x"], order[0]["y"])]
    offs: list[dict[str, Any]] = []
    quadratic = any(p.get("type") == "qcurve" for p in pts)
    for p in order[1:]:
        if not p.get("type"):
            offs.append(p)
            continue
        x0, y0 = out[-1]
        x3, y3 = p["x"], p["y"]
        if not offs:
            out.append((x3, y3))
        elif len(offs) == 2 and not quadratic:
            (x1, y1), (x2, y2) = (offs[0]["x"], offs[0]["y"]), (offs[1]["x"], offs[1]["y"])
            for s in range(1, 9):
                t = s / 8
                u = 1 - t
                out.append((u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
                            u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3))
        else:
            # Quadratic run: implied on-curve points halfway between off-curve ones.
            ctrl = [(o["x"], o["y"]) for o in offs]
            ends = [out[-1]] + [((ctrl[k][0] + ctrl[k + 1][0]) / 2, (ctrl[k][1] + ctrl[k + 1][1]) / 2) for k in range(len(ctrl) - 1)] + [(x3, y3)]
            for k, (cx, cy) in enumerate(ctrl):
                (ax, ay), (bx, by) = ends[k], ends[k + 1]
                for s in range(1, 7):
                    t = s / 6
                    u = 1 - t
                    out.append((u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by))
        offs = []
    return out


def _profile(font, glyph, side: str, top: float) -> tuple | None:
    """The glyph's edge on one side at heights through its zone, relative to its outermost point (None = no ink)."""
    from ..model import decomposed_contours

    lines = [_flatten(c) for c in decomposed_contours(glyph) if c.get("closed")]
    lines = [p for p in lines if len(p) > 2]
    if not lines or top <= 0:
        return None
    edges: list[float | None] = []
    for s in range(1, SAMPLES + 1):
        y = top * s / (SAMPLES + 1)
        xs: list[float] = []
        for poly in lines:
            for (x1, y1), (x2, y2) in zip(poly, poly[1:]):
                if (y1 <= y < y2) or (y2 <= y < y1):
                    xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
        if not xs:
            edges.append(None)
        else:
            edges.append(min(xs) if side == "left" else glyph.width - max(xs))
    have = [e for e in edges if e is not None]
    if len(have) < 3:
        return None
    base = min(have)
    return tuple(None if e is None else e - base for e in edges)


def _alike(a: tuple, b: tuple, tol: float) -> bool:
    if [x is None for x in a] != [x is None for x in b]:
        return False
    return all(abs(x - y) <= tol for x, y in zip(a, b) if x is not None)


def _case(glyph) -> str | None:
    if glyph.unicode < 0:
        return None
    cat = unicodedata.category(chr(glyph.unicode))
    if cat == "Lu":
        return "upper"
    if cat in ("Ll", "Lo"):
        return "lower"
    if cat == "Nd":
        return "figure"
    return None


def _base_of(font, glyph) -> str | None:
    """The letter an accented glyph is built on: its first component that is a letter, else its Unicode base."""
    for name, *_ in glyph.references:
        if name in font and font[name].unicode >= 0 and unicodedata.category(chr(font[name].unicode)).startswith("L"):
            return name
    if glyph.unicode >= 0:
        parts = unicodedata.decomposition(chr(glyph.unicode)).split()
        if parts and not parts[0].startswith("<"):
            cp = int(parts[0], 16)
            for g in font.glyphs():
                if g.unicode == cp:
                    return g.glyphname
    return None


def _zone_top(font, case: str) -> float:
    def height(char: str, fallback: float) -> float:
        for g in font.glyphs():
            if g.unicode == ord(char):
                return g.boundingBox()[3]
        return fallback
    if case == "lower":
        return font.os2_xheight or height("x", font.ascent * 0.5)
    return font.os2_capheight or height("H", font.ascent * 0.7)


def suggest_groups(font, side: str, tol: float | None = None) -> list[dict[str, Any]]:
    tol = tol if tol is not None else 0.025 * font.em
    lm, rm = membership(font)
    taken = lm if side == "left" else rm
    existing = {g["glyphs"][0]: g for g in groups_summary(font)[side]}
    rank = {c: i for i, c in enumerate(PRIORITY)}

    def key(g) -> tuple:
        ch = chr(g.unicode) if g.unicode >= 0 else ""
        return (rank.get(ch, len(PRIORITY)), g.unicode if g.unicode >= 0 else 1 << 30, g.glyphname)

    glyphs = sorted((g for g in font.glyphs() if g.glyphname not in taken), key=key)
    bases = {g.glyphname: _base_of(font, g) for g in glyphs}
    composites = {n: b for n, b in bases.items() if b and b != n}
    # Shape groups, case by case: glyphs whose edge on this side has the same profile.
    groups: list[dict[str, Any]] = []
    profiles: dict[str, tuple] = {}
    tops = {c: _zone_top(font, c) for c in ("upper", "lower", "figure")}
    for g in glyphs:
        if g.glyphname in composites:
            continue
        case = _case(g)
        if case is None:
            continue
        p = _profile(font, g, side, tops[case])
        if p is None:
            continue
        profiles[g.glyphname] = p
        home = next((grp for grp in groups if grp["case"] == case and _alike(profiles[grp["glyphs"][0]], p, tol)), None)
        if home:
            home["glyphs"].append(g.glyphname)
        else:
            groups.append({"case": case, "glyphs": [g.glyphname], "reason": "same shape on this side"})
    out = [grp for grp in groups if len(grp["glyphs"]) > 1]
    # Accented glyphs follow their base letter: into the base's suggested group, its existing group, or a new one.
    for name, base in composites.items():
        grp = next((x for x in out if base in x["glyphs"]), None)
        if grp is None and base in taken:
            key_glyph = taken[base][1:]
            grp = next((x for x in out if x.get("extends") == key_glyph), None)
            if grp is None:
                grp = {"glyphs": [], "extends": key_glyph, "reason": f"accented forms join {taken[base]}"}
                out.append(grp)
        if grp is None:
            grp = next((x for x in out if x.get("baseOf") == base), None)
            if grp is None:
                grp = {"glyphs": [base], "baseOf": base, "reason": f"accented forms of {base}"}
                out.append(grp)
        if name not in grp["glyphs"]:
            grp["glyphs"].append(name)
    result = []
    for grp in out:
        if grp.get("extends"):
            ex = existing.get(grp["extends"])
            if not ex or not grp["glyphs"]:
                continue
            result.append({"name": "@" + grp["extends"], "glyphs": grp["glyphs"], "joins": "@" + grp["extends"], "reason": grp["reason"]})
        elif len(grp["glyphs"]) > 1:
            result.append({"name": "@" + grp["glyphs"][0], "glyphs": grp["glyphs"], "joins": None, "reason": grp["reason"]})
    return result


@command(
    "kerning.suggestGroups", "Suggest kerning groups for one side from the glyphs not yet grouped there: glyphs whose "
    "edge has the same shape, and accented glyphs with their base letter. Suggests only; nothing is changed",
    fontId=Param(str), side=Param(str, True, "left or right"),
)
def kerning_suggest_groups(session: Session, fontId: str, side: str) -> dict[str, Any]:
    if side not in SIDES:
        raise EngineError("side must be left or right", "invalid_params")
    return {"side": side, "groups": suggest_groups(session.get(fontId).font, side)}
