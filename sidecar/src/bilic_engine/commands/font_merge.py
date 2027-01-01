"""Between two open fonts (M19.1): Merge fonts, Compare fonts and Interpolate fonts.

Merge brings glyphs of another open font into this one as one undo step: by default the glyphs this font does not
have, optionally also replacing the ones with the same name. Components come with their base glyphs, a different
units per em is scaled, and the kerning between the glyphs that came in (and the ones already here) follows.

Compare lists what differs: glyphs only in one font, glyphs whose outline, width, Unicode value, components or anchors
differ, kerning pairs, and the main font info. Interpolate makes a new font at any point between two fonts, or beyond
them, the same way a family instance is made.
"""

from __future__ import annotations

from typing import Any

from .font_commands import _summary
from .glyph_commands import _layer_names, _write
from .glyph_manage_commands import _new_glyph, _record, _whole
from .interpolation import PairInterpolator, interpolated_font
from .layer_tools import compare as compare_outlines
from .master_compat import outline
from .quality_commands import _replace_features, feature_code
from .registry import EngineError, Param, command
from .session import OpenFont, Session
from .spacing_commands import Kerner, _edit_subtable, _kern_subtables, _pairs_of, _write_pairs


def _other(session: Session, entry: OpenFont, otherId: str) -> OpenFont:
    other = session.get(otherId)
    if other is entry or other.font is entry.font:
        raise EngineError("choose another font: this is the same font", "invalid_params")
    return other


# -- kerning as plain pairs ------------------------------------------------------------

def kern_pairs(font, lefts: set[str] | None = None) -> dict[tuple[str, str], int]:
    """Every kerning pair the shaper would apply (first subtable wins), class kerning spelled out as glyph pairs.
    With lefts, only pairs whose left glyph is one of them."""
    out: dict[tuple[str, str], int] = {}
    names = [g.glyphname for g in font.glyphs()] if lefts is None else [n for n in lefts if n in font]
    for sub, is_class in _kern_subtables(font):
        if not is_class:
            for left in names:
                for right, value in _pairs_of(font[left], sub).items():
                    out.setdefault((left, right), value)
            continue
        try:
            first, second, offsets = font.getKerningClass(sub)
        except (OSError, EnvironmentError, TypeError):
            continue
        ncols = len(second)
        wanted = set(names)
        for fi, lnames in enumerate(first):
            for left in lnames or ():
                if left not in wanted:
                    continue
                for si, rnames in enumerate(second):
                    value = offsets[fi * ncols + si]
                    if value:
                        for right in rnames or ():
                            out.setdefault((left, right), int(value))
    return out


# -- merge -----------------------------------------------------------------------------

def _scaled(w: dict[str, Any], k: float) -> dict[str, Any]:
    """A whole-glyph record (see _whole) with every coordinate multiplied by k."""
    if k == 1:
        return w
    w = dict(w)
    w["width"] = round(w["width"] * k)
    w["vwidth"] = round(w["vwidth"] * k)
    w["layers"] = [{**snap, "contours": [
        {**c, "points": [{**p, "x": round(p["x"] * k, 2), "y": round(p["y"] * k, 2)} for p in c["points"]]}
        for c in snap["contours"]]} for snap in w["layers"]]
    w["refs"] = [(n, (m[0], m[1], m[2], m[3], m[4] * k, m[5] * k)) for n, m in w["refs"]]
    w["anchors"] = [(a[0], a[1], a[2] * k, a[3] * k, *a[4:]) for a in w["anchors"]]
    return w


def _fill(session: Session, entry: OpenFont, w: dict[str, Any], layers: set[str], unicode: int | None) -> None:
    """Make the glyph named w['name'] (created when missing) hold what w describes, on the layers this font has."""
    font = entry.font
    if w["name"] not in font:
        glyph = _new_glyph(font, w["name"], unicode, w["width"])
        if unicode is None:
            glyph.unicode = -1  # merged glyphs take their Unicode value from the other font, not from their name
    for snap in w["layers"]:
        if snap["layer"] in layers:
            _write(session, entry, w["name"], snap["layer"], snap["contours"])
    g = font[w["name"]]
    g.width = w["width"]
    g.vwidth = w["vwidth"]
    g.references = tuple(reversed(w["refs"]))  # FontForge reverses what it is given
    g.anchorPoints = tuple(tuple(a) for a in w["anchors"])
    if w["comment"]:
        g.comment = w["comment"]
    if w["color"] is not None and w["color"] >= 0:
        g.color = w["color"]
    g.glyphclass = w["glyphclass"]


def merge_plan(target, source, glyphs: list[str] | None, replace: bool) -> tuple[list[str], list[str], list[str]]:
    """(glyphs to add, glyphs to replace, glyphs left alone because this font has them), in the source's order.
    Base glyphs of components come along when this font lacks them."""
    wanted = list(dict.fromkeys(glyphs)) if glyphs is not None else [g.glyphname for g in source.glyphs()]
    for n in wanted:
        if not isinstance(n, str) or n not in source:
            raise EngineError(f"the other font has no glyph named {n}", "unknown_glyph", {"glyph": n})
    chosen = set(wanted)
    todo = list(wanted)
    while todo:  # components need their base glyphs
        for ref, *_ in source[todo.pop()].references:
            if ref not in chosen and ref not in target and ref in source:
                chosen.add(ref)
                todo.append(ref)
    order = [g.glyphname for g in source.glyphs() if g.glyphname in chosen]
    add = [n for n in order if n not in target]
    same = [n for n in order if n in target]
    return add, (same if replace else []), ([] if replace else same)


@command(
    "font.merge",
    "Merge fonts: bring glyphs of another open font into this one. By default every glyph this font does not have "
    "(or only the given ones); with replace, glyphs with the same name are overwritten too. Components bring their "
    "base glyphs, a different units per em is scaled, and kerning pairs of the glyphs that came in follow (pairs "
    "this font already has are kept). A Unicode value another glyph here already has is left off. One undo step",
    mutates=True,
    fontId=Param(str), sourceId=Param(str, True, "the open font to take glyphs from"),
    glyphs=Param(list, False, "glyph names of the other font; default all"),
    replace=Param(bool, False, "also overwrite glyphs with the same name"),
    kerning=Param(bool, False, "bring kerning pairs, default true"),
)
def font_merge(session: Session, fontId: str, sourceId: str, glyphs: list | None = None, replace: bool = False,
               kerning: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    src = _other(session, entry, sourceId).font
    font = entry.font
    add, over, kept = merge_plan(font, src, glyphs, replace)
    if not add and not over:
        raise EngineError("nothing to merge: this font already has those glyphs (choose Replace to overwrite them)",
                          "nothing_to_merge", {"kept": kept})
    k = font.em / src.em
    layers = set(_layer_names(font))
    incoming = {n: _scaled(_whole(src, n), k) for n in add + over}
    taken = {g.unicode: g.glyphname for g in font.glyphs() if g.unicode >= 0}
    dropped = [n for n in add if incoming[n]["unicode"] >= 0 and incoming[n]["unicode"] in taken]
    moved = set(add) | set(over)
    pairs: dict[tuple[str, str], int] = {}
    if kerning:
        here = Kerner(font)
        names_after = {g.glyphname for g in font.glyphs()} | set(add)
        for (left, right), value in kern_pairs(src).items():
            if (left in moved or right in moved) and left in names_after and right in names_after:
                if left in moved or here.source(left, right) is None:
                    pairs[(left, right)] = round(value * k)
    before_over = [_whole(font, n) for n in over]
    before_code = feature_code(font)

    def do() -> None:
        for n in add:
            w = incoming[n]
            u = w["unicode"] if w["unicode"] >= 0 and n not in dropped else None
            _fill(session, entry, {**w, "altuni": None}, layers, u)
            if w["altuni"]:
                free = tuple(a for a in w["altuni"] if a[0] not in taken)
                if free:
                    font[n].altuni = free
        for n in over:
            _fill(session, entry, incoming[n], layers, None)
        if pairs:
            sub = _edit_subtable(font)
            by_left: dict[str, dict[str, int]] = {}
            for (left, right), value in pairs.items():
                by_left.setdefault(left, {})[right] = value
            for left, rights in by_left.items():
                current = _pairs_of(font[left], sub)
                current.update(rights)
                _write_pairs(font[left], sub, current)

    def undo() -> None:
        for n in reversed(add):
            if n in font:
                font.removeGlyph(n)
        for w in before_over:
            _fill(session, entry, w, layers, None)
            font[w["name"]].color = w["color"]
        _replace_features(font, before_code)

    do()
    label = f"Merge {len(add) + len(over)} glyph{'s' if len(add) + len(over) != 1 else ''}"
    _record(session, entry, label, add + over, undo, do)
    return {"added": add, "replaced": over, "kept": kept, "unicodeDropped": dropped, "kerningPairs": len(pairs),
            "scaled": k != 1, "history": entry.history()}


# -- compare ---------------------------------------------------------------------------

INFO_FIELDS = [
    ("familyName", "familyname"), ("fontName", "fontname"), ("weight", "weight"), ("version", "version"),
    ("unitsPerEm", "em"), ("ascent", "ascent"), ("descent", "descent"), ("italicAngle", "italicangle"),
    ("xHeight", "os2_xheight"), ("capHeight", "os2_capheight"), ("weightClass", "os2_weight"),
    ("widthClass", "os2_width"),
]
LIMIT = 500


def _glyph_diff(a, b, k: float, tolerance: float) -> list[str]:
    what = []
    ca = outline(a)
    cb = [{**c, "points": [{**p, "x": p["x"] * k, "y": p["y"] * k} for p in c["points"]]} for c in outline(b)]
    why = compare_outlines(ca, cb, tolerance)
    if why:
        what.append(f"outline: {why}")
    if abs(a.width - b.width * k) > tolerance:
        what.append(f"width {a.width} against {round(b.width * k)}")
    if a.unicode != b.unicode:
        fmt = lambda u: f"U+{u:04X}" if u >= 0 else "none"  # noqa: E731
        what.append(f"Unicode {fmt(a.unicode)} against {fmt(b.unicode)}")
    ra = [(n, tuple(round(v, 2) for v in m)) for n, m, *_ in a.references]
    rb = [(n, tuple(round(v * (k if i >= 4 else 1), 2) for i, v in enumerate(m))) for n, m, *_ in b.references]
    if [r[0] for r in ra] != [r[0] for r in rb]:
        what.append("other components")
    elif any(max(abs(x - y) for x, y in zip(p[1], q[1])) > max(tolerance, 0.01) for p, q in zip(ra, rb)):
        what.append("components placed differently")
    aa = sorted((x[0], x[1], round(x[2], 1), round(x[3], 1)) for x in a.anchorPoints)
    ab = sorted((x[0], x[1], round(x[2] * k, 1), round(x[3] * k, 1)) for x in b.anchorPoints)
    if [x[:2] for x in aa] != [x[:2] for x in ab]:
        what.append("other anchors")
    elif any(abs(p[2] - q[2]) > tolerance or abs(p[3] - q[3]) > tolerance for p, q in zip(aa, ab)):
        what.append("anchors moved")
    return what


@command(
    "font.compare",
    "Compare fonts: how another open font differs from this one. Glyphs only in one of them; glyphs whose outline, "
    "width, Unicode value, components or anchors differ (the other font scaled to this units per em; points within "
    "tolerance count as the same); kerning pairs only in one font or with another value; and the main font info. "
    f"Lists stop at {LIMIT} entries (counts are complete)",
    fontId=Param(str), otherId=Param(str, True, "the open font to compare with"),
    tolerance=Param(float, False, "font units a point may move and still count as the same, default 0.5"),
    kerning=Param(bool, False, "compare kerning too, default true"),
)
def font_compare(session: Session, fontId: str, otherId: str, tolerance: float = 0.5, kerning: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    a = entry.font
    b = _other(session, entry, otherId).font
    if tolerance < 0:
        raise EngineError("tolerance must be 0 or more", "invalid_params")
    k = a.em / b.em
    names_a = [g.glyphname for g in a.glyphs()]
    names_b = [g.glyphname for g in b.glyphs()]
    set_a, set_b = set(names_a), set(names_b)
    only_here = [n for n in names_a if n not in set_b]
    only_there = [n for n in names_b if n not in set_a]
    differ = []
    same = 0
    for n in names_a:
        if n not in set_b:
            continue
        what = _glyph_diff(a[n], b[n], k, tolerance)
        if what:
            differ.append({"name": n, "what": what})
        else:
            same += 1
    info = []
    for key, attr in INFO_FIELDS:
        va, vb = getattr(a, attr), getattr(b, attr)
        if va != vb:
            info.append({"field": key, "here": va, "there": vb})
    result: dict[str, Any] = {
        "onlyHere": only_here[:LIMIT], "onlyThere": only_there[:LIMIT], "differ": differ[:LIMIT],
        "counts": {"onlyHere": len(only_here), "onlyThere": len(only_there), "differ": len(differ), "same": same},
        "info": info, "scaled": k != 1,
    }
    if kerning:
        pa, pb = kern_pairs(a), {p: round(v * k) for p, v in kern_pairs(b).items()}
        k_here = [{"left": p[0], "right": p[1], "here": v} for p, v in pa.items() if p not in pb]
        k_there = [{"left": p[0], "right": p[1], "there": v} for p, v in pb.items() if p not in pa]
        k_diff = [{"left": p[0], "right": p[1], "here": v, "there": pb[p]} for p, v in pa.items() if p in pb and pb[p] != v]
        result["kerning"] = {
            "onlyHere": k_here[:LIMIT], "onlyThere": k_there[:LIMIT], "differ": k_diff[:LIMIT],
            "counts": {"onlyHere": len(k_here), "onlyThere": len(k_there), "differ": len(k_diff),
                       "same": sum(1 for p, v in pa.items() if pb.get(p) == v)},
        }
    return result


# -- interpolate -----------------------------------------------------------------------

@command(
    "font.interpolate",
    "Interpolate fonts: a new font between this font (amount 0) and another open font (amount 1), or beyond them "
    "(below 0 or above 1 extrapolates, from -1 to 2). Every glyph whose outline matches in both fonts (same contours "
    "and points, same components) is mixed with its width, anchors and kerning; the rest are taken from this font "
    "and listed in skipped. The new font opens unsaved",
    mutates=True,
    fontId=Param(str), otherId=Param(str, True, "the open font to interpolate towards"),
    amount=Param(float, True, "0 is this font, 1 the other, 0.5 half way"),
    style=Param(str, False, "style name of the new font, default from the amount"),
)
def font_interpolate(session: Session, fontId: str, otherId: str, amount: float, style: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    other = _other(session, entry, otherId)
    if not -1 <= amount <= 2:
        raise EngineError("amount must be between -1 and 2", "invalid_params")
    a, b = entry.font, other.font
    if a.em != b.em:
        raise EngineError(f"the fonts have different units per em ({a.em} and {b.em}); give them the same first",
                          "invalid_params")
    ip = PairInterpolator(a, b)
    font, skipped = interpolated_font(session, ip, [1 - amount, amount])
    family = a.familyname or "Untitled"
    style = (style or "").strip() or f"Interpolated {round(amount * 100):g}%"
    font.familyname = family
    font.fullname = f"{family} {style}"
    font.fontname = f"{family.replace(' ', '')}-{''.join(ch for ch in style if ch.isalnum())}"
    font.weight = style
    font.os2_weight = max(1, min(1000, int(round((1 - amount) * a.os2_weight + amount * b.os2_weight))))
    new = session.add_font(font, None, None)
    new.dirty = True
    session.emit("font.opened", fontId=new.id)
    return {"font": _summary(new), "skipped": skipped}



