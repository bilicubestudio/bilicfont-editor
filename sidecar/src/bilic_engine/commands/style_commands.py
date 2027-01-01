"""Element → Style (M17.1): change weight, italic, oblique, condense/extend, change x-height and change glyph.

Each command acts on the named glyphs, or every glyph with its own outline, as one undo step. Glyphs made only of
components are left alone: they follow their base glyphs. FontForge finds stems from the glyph's hints, so a glyph
without hints is autohinted first (undo restores its old hints too).

Change x-height is done here rather than by FontForge: its Python genericGlyphChange ignores the zone map (vMap) in
this build. Points keep their place below a band above the baseline, move by the full difference in a band around the
x-height, and stretch in between (the counter); above the x-height band they stretch up to the glyph's top, which
stays where it was. Bars at the baseline and x-height keep their thickness.
"""

from __future__ import annotations

import math
from typing import Any

from .component_commands import _apply as _apply_state, _set_refs, _state as _outline_state
from ..model import contour_to_dict, contours_to_layer
from .glyph_commands import (DEFAULT_LAYER, _area, _builder_shapes, _clean_outline, _commit, _finish, _glyph,
                             _safe_minus, _solid, _write)
from .glyph_manage_commands import _rebuild, _whole
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session


def _invalid(message: str) -> EngineError:
    return EngineError(message, "invalid_params")


def _targets(entry: OpenFont, names: list | None) -> list[str]:
    """The named glyphs, else every glyph with its own outline; glyphs with only components are skipped."""
    font = entry.font
    if names is None:
        pool = [g.glyphname for g in font.glyphs()]
    else:
        if not isinstance(names, list) or not all(isinstance(n, str) for n in names):
            raise _invalid("names must be a list of glyph names")
        pool = []
        for n in names:
            _glyph(entry, n)
            if n not in pool:
                pool.append(n)
    return [n for n in pool if not font[n].layers[DEFAULT_LAYER].isEmpty()]


def _state(glyph) -> dict[str, Any]:
    return {**_outline_state(glyph), "hints": (tuple(glyph.hhints), tuple(glyph.vhints))}


def _put(session: Session, entry: OpenFont, states: dict[str, dict]):
    def run() -> None:
        for n, st in states.items():
            if n in entry.font:
                _apply_state(session, entry, n, st)
                g = entry.font[n]
                g.hhints, g.vhints = st["hints"]
    return run


def _run(session: Session, entry: OpenFont, label: str, names: list[str], change, hint: bool = True,
         font_before: dict | None = None, font_after: dict | None = None) -> dict[str, Any]:
    """Apply `change(glyph)` to each glyph as one undo step. font_before/after: font attributes changed with it."""
    font = entry.font
    if not names and not font_after:
        raise EngineError("No glyphs with an outline to change", "nothing_to_do")
    before = {n: _state(font[n]) for n in names}
    failed: set[str] = set()
    for n in names:
        g = font[n]
        if hint and not g.hhints and not g.vhints:
            g.autoHint()
        try:
            change(g)
        except Exception:  # noqa: BLE001 - FontForge raises plain errors; the glyph is put back below
            failed.add(n)
    # FontForge can leave a glyph it could not handle with NaN points: put it back and report it as skipped.
    skipped = [n for n in names if n in failed or _broken(font[n])]
    if skipped:
        _put(session, entry, {n: before[n] for n in skipped})()
    for n in names:
        if n not in skipped:
            g = font[n]
            g.round()
            if g.hhints or g.vhints:
                g.autoHint()  # the old stems no longer match the outline
    after = {n: _state(font[n]) for n in names}
    changed = [n for n in names if before[n] != after[n]]
    fb, fa = font_before or {}, font_after or {}
    font_changed = {k: v for k, v in fa.items() if fb.get(k) != v}
    if not changed and not font_changed:
        return {"changed": 0, "glyphs": [], "skipped": skipped, "history": entry.history()}

    def undo_font() -> None:
        for k in font_changed:
            setattr(font, k, fb[k])

    def redo_font() -> None:
        for k, v in font_changed.items():
            setattr(font, k, v)

    undo_glyphs = _put(session, entry, {n: before[n] for n in changed})
    redo_glyphs = _put(session, entry, {n: after[n] for n in changed})
    redo_font()
    _commit(session, entry, label, changed, lambda: (undo_glyphs(), undo_font()), lambda: (redo_glyphs(), redo_font()))
    return {"changed": len(changed), "glyphs": changed, "skipped": skipped, "history": entry.history()}


def _redraw(glyph) -> None:
    """Draw the glyph's outline again through a glyph pen: same points, anchors and components kept."""
    anchors = glyph.anchorPoints
    refs = [(n, tuple(m)) for n, m, *_ in glyph.references]
    layer = glyph.layers[DEFAULT_LAYER]
    pen = glyph.glyphPen()
    layer.draw(pen)
    pen = None  # noqa: F841 - releasing the pen finishes the outline
    _set_refs(glyph, refs)
    glyph.anchorPoints = anchors


def _broken(glyph) -> bool:
    return any(not (math.isfinite(p.x) and math.isfinite(p.y))
               for c in glyph.layers[DEFAULT_LAYER] for p in c)


def _number(value: Any, name: str, low: float, high: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise _invalid(f"{name} must be a number from {low:g} to {high:g}")
    return float(value)


def _choice(value: Any, name: str, options: tuple[str, ...]) -> str:
    if value not in options:
        raise _invalid(f"{name} must be one of {', '.join(options)}")
    return value


NAMES_DOC = "Glyph names; left out means every glyph with its own outline"


@command(
    "style.changeWeight",
    "Make stems heavier (positive amount) or lighter (negative), in font units added to each stem's width",
    mutates=True,
    fontId=Param(str), amount=Param(float, description="Units added to every stem, -200 to 200"),
    names=Param(list, required=False, description=NAMES_DOC),
    counters=Param(str, required=False, description="auto, squish (keep the glyph width) or retain (keep the counters)"),
    removeOverlap=Param(bool, required=False, description="Clean up where the thicker strokes cross themselves"),
)
def change_weight(session: Session, fontId: str, amount: float, names: list | None = None, counters: str = "auto",
                  removeOverlap: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    amount = _number(amount, "amount", -200, 200)
    if amount == 0:
        raise _invalid("amount must not be 0")
    counters = _choice(counters, "counters", ("auto", "squish", "retain"))
    return _run(session, entry, "Change weight", _targets(entry, names),
                lambda g: g.changeWeight(amount, "auto", 0, 0, counters, 1 if removeOverlap else 0), hint=False)


@command(
    "style.condenseExtend",
    "Make glyphs narrower or wider while stems keep their width: counters and side bearings become "
    "scale/100 × old + add",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    counterScale=Param(float, required=False, description="Percent, 10 to 400"),
    counterAdd=Param(float, required=False, description="Units added to each counter"),
    sideBearingScale=Param(float, required=False, description="Percent, 10 to 400; left out follows counterScale"),
    sideBearingAdd=Param(float, required=False, description="Units; left out follows counterAdd"),
    correctItalic=Param(bool, required=False, description="Undo the slant first, then put it back"),
)
def condense_extend(session: Session, fontId: str, names: list | None = None, counterScale: float = 100,
                    counterAdd: float = 0, sideBearingScale: float | None = None,
                    sideBearingAdd: float | None = None, correctItalic: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    cs = _number(counterScale, "counterScale", 10, 400) / 100
    ca = _number(counterAdd, "counterAdd", -1000, 1000)
    ss = cs if sideBearingScale is None else _number(sideBearingScale, "sideBearingScale", 10, 400) / 100
    sa = ca if sideBearingAdd is None else _number(sideBearingAdd, "sideBearingAdd", -1000, 1000)
    if (cs, ca, ss, sa) == (1, 0, 1, 0):
        raise _invalid("nothing to change: scales are 100% and additions 0")
    label = "Condense" if cs * 1000 + ca < 1000 else "Extend"
    return _run(session, entry, label, _targets(entry, names),
                lambda g: g.condenseExtend(cs, ca, ss, sa, bool(correctItalic)))


@command(
    "style.oblique",
    "Slant glyphs without changing their shapes (a skew around the baseline). Positive angles lean right",
    mutates=True,
    fontId=Param(str), angle=Param(float, description="Degrees, -45 to 45; positive leans right"),
    names=Param(list, required=False, description=NAMES_DOC),
    setItalicAngle=Param(bool, required=False, description="Also set the font's italic angle (default true)"),
)
def oblique(session: Session, fontId: str, angle: float, names: list | None = None,
            setItalicAngle: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    angle = _number(angle, "angle", -45, 45)
    if angle == 0:
        raise _invalid("angle must not be 0")
    import psMat  # noqa: PLC0415 - FontForge's module, loaded with fontforge

    matrix = psMat.skew(math.radians(angle))
    font = entry.font
    fb = {"italicangle": font.italicangle}
    fa = {"italicangle": -angle} if setItalicAngle else None
    return _run(session, entry, "Oblique", _targets(entry, names), lambda g: g.transform(matrix), hint=False,
                font_before=fb, font_after=fa)


ITALIC_SERIFS = ("keep", "flat", "slant", "pen")


@command(
    "style.italic",
    "Make a true italic: slant, narrow the lowercase, turn serifs and change shapes such as a single-storey a "
    "and an f with a tail. Positive angles lean right",
    mutates=True,
    fontId=Param(str), angle=Param(float, description="Degrees, 1 to 45; positive leans right"),
    names=Param(list, required=False, description=NAMES_DOC),
    serifs=Param(str, required=False, description="keep, flat, slant or pen: how baseline serifs of the lowercase change"),
    singleStoreyA=Param(bool, required=False, description="Turn the two-storey a into a single-storey a"),
    fTail=Param(bool, required=False, description="Give f a tail below the baseline"),
    setItalicAngle=Param(bool, required=False, description="Also set the font's italic angle (default true)"),
)
def italic(session: Session, fontId: str, angle: float, names: list | None = None, serifs: str = "keep", singleStoreyA: bool = True, fTail: bool = True,
           setItalicAngle: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    angle = _number(angle, "angle", 1, 45)
    serifs = _choice(serifs, "serifs", ITALIC_SERIFS)
    targets = _targets(entry, names)
    # FontForge narrows the lowercase by its own defaults; passing the *_condense tuples crashes this build.
    kwargs: dict[str, Any] = {"italic_angle": -angle, "a": bool(singleStoreyA), "f": 1 if fTail else 0}
    if serifs != "keep":
        kwargs[f"deserif_{serifs}"] = True
    fb = {"italicangle": font.italicangle}
    fa = {"italicangle": -angle} if setItalicAngle else None
    done: list[bool] = []

    def change(g) -> None:
        # italicize works on the font's selection; the first call does every target, later calls nothing.
        if done:
            return
        done.append(True)
        font.selection.none()
        font.selection.select(*targets)
        font.italicize(**kwargs)
        font.selection.none()

    for n in targets:
        g = font[n]
        _redraw(g)  # italicize breaks (NaN points) on outlines written as layer objects; a pen-drawn copy is fine
        if not g.hhints and not g.vhints:
            g.autoHint()  # italicize needs stems
    return _run(session, entry, "Italic", targets, change, hint=False, font_before=fb, font_after=fa)


def xheight_map(y: float, xh: float, new: float, top: float, band: float, overshoot: float) -> float:
    """Where a point at height y goes when the x-height moves from xh to new (see the module note)."""
    if y <= band:
        return y
    lo, hi = xh - band, xh + overshoot
    delta = new - xh
    if y <= lo:
        return band + (y - band) * (lo + delta - band) / (lo - band)
    if y <= hi or top <= hi:
        return y + delta
    if y >= top:
        return y
    return hi + delta + (y - hi) * (top - hi - delta) / (top - hi)


@command(
    "style.changeXHeight",
    "Move the x-height: lowercase bowls, arches and bars move to the new height while their thickness, the "
    "baseline and the tops of ascenders stay",
    mutates=True,
    fontId=Param(str), xHeight=Param(float, description="The new x-height in font units"),
    names=Param(list, required=False, description=NAMES_DOC),
    updateFont=Param(bool, required=False, description="Also set the font's x-height value (default true)"),
)
def change_x_height(session: Session, fontId: str, xHeight: float, names: list | None = None,
                    updateFont: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    xh = float(font.os2_xheight or 0)
    if xh <= 0:
        raise EngineError("The font has no x-height: set it in Font info first", "no_x_height")
    new = _number(xHeight, "xHeight", xh * 0.5, xh * 1.6)
    if new == xh:
        raise _invalid("xHeight is the same as the current x-height")
    band = round(xh * 0.2)
    overshoot = max(10.0, round(font.em * 0.02))

    def change(g) -> None:
        top = g.boundingBox()[3]
        if top < xh * 0.6:  # punctuation and other low glyphs keep their shape
            return
        layer = g.layers[DEFAULT_LAYER]
        for contour in layer:
            for i in range(len(contour)):
                p = contour[i]
                p.y = xheight_map(p.y, xh, new, top, band, overshoot)
                contour[i] = p
        g.layers[DEFAULT_LAYER] = layer
        g.anchorPoints = tuple(
            (n, t, x, xheight_map(y, xh, new, top, band, overshoot), *rest) for n, t, x, y, *rest in g.anchorPoints)

    fb = {"os2_xheight": font.os2_xheight}
    fa = {"os2_xheight": int(round(new))} if updateFont else None
    return _run(session, entry, "Change x-height", _targets(entry, names), change, hint=False,
                font_before=fb, font_after=fa)


@command(
    "style.changeGlyph",
    "Scale stems, counters, side bearings and height separately (FontForge's generic glyph change). "
    "Percentages; 100 leaves a part as it is",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    stemWidth=Param(float, required=False, description="Vertical stems, percent"),
    stemHeight=Param(float, required=False, description="Horizontal stems (bars), percent"),
    counters=Param(float, required=False, description="Horizontal counters, percent"),
    leftSideBearing=Param(float, required=False, description="Percent; left out follows counters"),
    rightSideBearing=Param(float, required=False, description="Percent; left out follows counters"),
    height=Param(float, required=False, description="Vertical counters and side bearings, percent"),
)
def change_glyph(session: Session, fontId: str, names: list | None = None, stemWidth: float = 100,
                 stemHeight: float = 100, counters: float = 100, leftSideBearing: float | None = None,
                 rightSideBearing: float | None = None, height: float = 100) -> dict[str, Any]:
    entry = session.get(fontId)
    sw = _number(stemWidth, "stemWidth", 10, 400) / 100
    sh = _number(stemHeight, "stemHeight", 10, 400) / 100
    hc = _number(counters, "counters", 10, 400) / 100
    lsb = hc if leftSideBearing is None else _number(leftSideBearing, "leftSideBearing", 0, 400) / 100
    rsb = hc if rightSideBearing is None else _number(rightSideBearing, "rightSideBearing", 0, 400) / 100
    vc = _number(height, "height", 10, 400) / 100
    if (sw, sh, hc, lsb, rsb, vc) == (1, 1, 1, 1, 1, 1):
        raise _invalid("nothing to change: every value is 100%")
    args: dict[str, Any] = {
        "stemType": "horizontalVertical", "stemWidthScale": sw, "stemHeightScale": sh,
        "vCounterType": "scaled", "vCounterScale": vc,
    }
    if lsb == hc and rsb == hc:
        args.update(hCounterType="uniform", hCounterScale=hc)
    else:
        args.update(hCounterType="nonUniform", hCounterScale=hc, lsbScale=lsb, rsbScale=rsb)
    return _run(session, entry, "Change glyph", _targets(entry, names), lambda g: g.genericGlyphChange(**args))


# -- glyphs made from other glyphs: small capitals and sub/superscripts -----------------------------------------------

def _letters(entry: OpenFont, names: list | None) -> list[str]:
    """Targets that are cased letters (small capitals are made only from those)."""
    font = entry.font
    out = []
    for n in _targets(entry, names):
        u = font[n].unicode
        if u >= 0 and chr(u).isalpha() and (chr(u).isupper() or chr(u).islower()):
            out.append(n)
    return out


def _derive(session: Session, entry: OpenFont, label: str, sources: list[str], make, suffix: str) -> dict[str, Any]:
    """Run `make()`, which makes new glyphs from `sources` (names ending in `suffix`) and substitutions to them,
    as one undo step. Undo removes the new glyphs, the substitutions pointing at them and lookups or subtables that
    came with them, puts back glyphs that were replaced and the sources' hints; redo runs `make()` again."""
    font = entry.font
    names_before = {g.glyphname for g in font.glyphs()}
    replaced = {n: _whole(font, n) for n in names_before if n.endswith(suffix)}
    lookups_before = {lk: set(font.getLookupSubtables(lk)) for lk in font.gsub_lookups}
    src_before = {n: _state(font[n]) for n in sources}
    subs_before = {n: tuple(font[n].getPosSub("*")) for n in sources}
    result = make()
    made = sorted({g.glyphname for g in font.glyphs()} - names_before)
    redone = sorted(n for n in replaced if n in font and _whole(font, n) != replaced[n])
    if not made and not redone:
        return {**result, "created": [], "glyphs": [], "history": entry.history()}
    touched = set(made) | set(redone)

    def undo() -> None:
        for n in sources:
            if n not in font:
                continue
            g = font[n]
            for sub, kind, *rest in g.getPosSub("*"):
                if kind == "Substitution" and rest and rest[0] in touched:
                    g.removePosSub(sub)
            for old in subs_before[n]:
                if old[1] == "Substitution" and old[2] in touched:
                    g.addPosSub(old[0], old[2])
        for n in made:
            if n in font:
                font.removeGlyph(n)
        for n in redone:
            if n in font:
                font.removeGlyph(n)
            _rebuild(session, entry, replaced[n])
        for lk in list(font.gsub_lookups):
            if lk not in lookups_before:
                font.removeLookup(lk)
            else:
                for sub in font.getLookupSubtables(lk):
                    if sub not in lookups_before[lk]:
                        font.removeLookupSubtable(sub)
        _put(session, entry, src_before)()

    glyphs = made + redone
    entry.record(HistoryEntry(label, glyphs, undo, lambda: make(), reload=True))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs, reload=True, fields=["features"])
    return {**result, "created": made, "glyphs": glyphs, "history": entry.history()}


@command(
    "style.smallCaps",
    "Make small capitals: a.sc, b.sc ... drawn from the capitals (a lowercase letter whose capital is missing gets "
    "none), with the OpenType features smcp (lowercase to small caps) and c2sc (capitals to small caps). Existing "
    ".sc glyphs are made again. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC + "; only cased letters are used"),
    height=Param(float, required=False, description="Height of the small capitals in font units; left out, "
                 "FontForge picks it from the font (about the x-height)"),
)
def small_caps(session: Session, fontId: str, names: list | None = None, height: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if height is not None:
        _number(height, "height", 10, font.em * 2)
    letters = _letters(entry, names)
    if not letters:
        raise EngineError("No cased letters with an outline to make small capitals from", "nothing_to_do")

    def make() -> dict[str, Any]:
        for n in letters:
            g = font[n]
            if not g.hhints and not g.vhints:
                g.autoHint()
        font.selection.select(*letters)
        if height is None:
            font.addSmallCaps()
        else:
            font.addSmallCaps(scheight=float(height))
        for g in font.glyphs():
            if g.glyphname.endswith(".sc"):
                g.round()
        return {}

    return _derive(session, entry, "Small capitals", letters, make, ".sc")


SUBSUPER = {
    "sups": "Superscript",
    "subs": "Subscript",
    "sinf": "Scientific inferiors",
}


def _subsuper_defaults(font, kind: str) -> tuple[float, float]:
    """Size (percent) and vertical offset from the font's OS/2 superscript or subscript values."""
    em = font.em
    if kind == "sups":
        size, off = font.os2_supysize, font.os2_supyoff
    else:
        size, off = font.os2_subysize, -font.os2_subyoff
    size = round(size / em * 100) if size > 0 else 65
    if not off:
        off = round(em * 0.35) if kind == "sups" else -round(em * 0.14)
    return min(max(size, 20), 100), off


def _single_subtable(font, kind: str) -> str:
    """The first single-substitution subtable for feature `kind`, made if the font has none."""
    for lk in font.gsub_lookups:
        lk_type, _flags, feats = font.getLookupInfo(lk)
        if lk_type == "gsub_single" and any(tag == kind for tag, _ in feats):
            subs = font.getLookupSubtables(lk)
            if subs:
                return subs[0]
    lookup = f"'{kind}' {SUBSUPER[kind]}"
    font.addLookup(lookup, "gsub_single", (), ((kind, (("DFLT", ("dflt",)), ("latn", ("dflt",)))),))
    sub = f"{lookup} subtable"
    font.addLookupSubtable(lookup, sub)
    return sub


@command(
    "style.subSuper",
    "Make superscripts (sups), subscripts (subs) or scientific inferiors (sinf) from glyphs: a smaller copy named "
    "name.sups (etc.) with stems kept heavier than a plain scale, moved up or down, and a substitution in that "
    "OpenType feature. Size and offset default to the font's OS/2 superscript or subscript values. Existing copies "
    "are made again. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    kind=Param(str, required=False, description="sups (default), subs or sinf"),
    size=Param(float, required=False, description="Percent of the original size; default from OS/2"),
    offset=Param(float, required=False, description="Vertical move in font units, up positive; default from OS/2"),
    stems=Param(float, required=False, description="Stem thickness, percent of the original; default between "
                "size and 100"),
)
def sub_super(session: Session, fontId: str, names: list | None = None, kind: str | None = None,
              size: float | None = None, offset: float | None = None, stems: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    kind = _choice(kind or "sups", "kind", tuple(SUBSUPER))
    d_size, d_off = _subsuper_defaults(font, kind)
    s = (d_size if size is None else _number(size, "size", 20, 100)) / 100
    off = d_off if offset is None else _number(offset, "offset", -font.em, font.em)
    st = (round((s + (1 - s) * 0.4) * 100) if stems is None else _number(stems, "stems", 10, 200)) / 100
    suffix = "." + kind
    sources = [n for n in _targets(entry, names) if not n.endswith(suffix)]
    if not sources:
        raise EngineError("No glyphs with an outline to make them from", "nothing_to_do")
    import psMat  # noqa: PLC0415 - FontForge's module, loaded with fontforge

    args = {"stemType": "uniform", "stemScale": st, "hCounterType": "uniform", "hCounterScale": s,
            "vCounterType": "scaled", "vCounterScale": s}

    def make() -> dict[str, Any]:
        sub = _single_subtable(font, kind)
        skipped = []
        for n in sources:
            src = font[n]
            target = n + suffix
            if target in font:
                font.removeGlyph(target)
            g = font.createChar(-1, target)
            pen = g.glyphPen()
            src.layers[DEFAULT_LAYER].draw(pen)
            pen = None  # noqa: F841 - releasing the pen finishes the outline
            g.width = src.width
            g.autoHint()
            try:
                g.genericGlyphChange(**args)
                ok = not _broken(g)
            except Exception:  # noqa: BLE001 - FontForge raises plain errors
                ok = False
            if not ok:
                font.removeGlyph(target)
                skipped.append(n)
                continue
            g.transform(psMat.translate(0, off))
            g.round()
            g.autoHint()
            for old, k, *_ in src.getPosSub("*"):
                if old == sub and k == "Substitution":
                    src.removePosSub(sub)
            src.addPosSub(sub, target)
        return {"skipped": skipped}

    return _derive(session, entry, SUBSUPER[kind], sources, make, suffix)


# -- effects: outline, inline, shadow ---------------------------------------------------------------------------------
# FontForge has these in its C code only. They are rebuilt here on Offset path (glyph.offset): a shape shrunk by a
# distance is the same shape with every edge moved inward, corners kept sharp (miter).

def _closed(contours: list) -> list:
    return [c for c in contours if c.get("closed") and len(c["points"]) > 2]


def _offset(ff, contours: list, distance: float) -> list:
    """Closed contours grown (distance > 0) or shrunk, as contour dicts; parts that shrink away disappear."""
    picked = list(range(len(contours)))
    result: list = []
    for s in _builder_shapes(contours, picked):
        shape = contours_to_layer(ff, s, False)
        shape.correctDirection()
        ring = shape.dup()
        ring.stroke("circular", abs(distance) * 2, "butt", "miter")
        ring.correctDirection()
        if distance > 0:
            out = shape.dup()
            out += ring
            result += _clean_outline(out, False)
        else:
            ring.removeOverlap()
            result += _clean_outline(_safe_minus(shape, ring), False)
    return result


def _nested(ff, contours: list) -> list:
    """Contours lying inside each other, filled and empty by turns from the outside in."""
    out = contours_to_layer(ff, contours, False)
    return [c for c in _finish(out) if _solid(c)]


def _effect(session: Session, entry: OpenFont, label: str, names: list | None, make) -> dict[str, Any]:
    """Replace each glyph's outline with make(contours, width) -> (contours, width); no contours when it cannot."""
    ff = session.fontforge

    def change(g) -> None:
        quadratic = bool(g.layers[DEFAULT_LAYER].is_quadratic)
        current = _closed([contour_to_dict(c) for c in g.layers[DEFAULT_LAYER]])
        if not current:
            raise ValueError("no closed contours")
        result, width = make(current, g.width)
        if not result:
            raise ValueError("nothing left")
        _write(session, entry, g.glyphname, DEFAULT_LAYER, result)
        glyph = entry.font[g.glyphname]
        glyph.width = width
        if quadratic:
            glyph.layers[DEFAULT_LAYER].is_quadratic = True

    return _run(session, entry, label, _targets(entry, names), change, hint=False)


@command(
    "style.outline",
    "Outline effect: each glyph becomes hollow, an outline of the given thickness along its edges (counters get "
    "the same wall). Glyphs too thin for it are skipped. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    width=Param(float, description="Thickness of the outline in font units"),
)
def outline_effect(session: Session, fontId: str, width: float, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    w = _number(width, "width", 1, entry.font.em / 4)
    ff = session.fontforge

    def make(cur: list, width: float) -> tuple[list, float]:
        inner = _offset(ff, cur, -w)
        return (_nested(ff, cur + inner) if inner else []), width

    return _effect(session, entry, "Outline", names, make)


@command(
    "style.inline",
    "Inline effect: an outline of the given thickness, then a gap, then a smaller filled glyph inside, like an "
    "engraved letter. Glyphs too thin for it are skipped. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    width=Param(float, description="Thickness of the outline in font units"),
    gap=Param(float, description="Space between the outline and the glyph inside, font units"),
)
def inline_effect(session: Session, fontId: str, width: float, gap: float, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    w = _number(width, "width", 1, entry.font.em / 4)
    gp = _number(gap, "gap", 1, entry.font.em / 4)
    ff = session.fontforge

    def make(cur: list, width: float) -> tuple[list, float]:
        ring = _offset(ff, cur, -w)
        core = _offset(ff, cur, -(w + gp))
        return (_nested(ff, cur + ring + core) if ring and core else []), width

    return _effect(session, entry, "Inline", names, make)


@command(
    "style.shadow",
    "Shadow effect: each glyph is extended in one direction like a solid block, and its face stays visible as an "
    "outline of faceWidth on top (0: one solid silhouette). angle: the shadow's direction in degrees, counter-"
    "clockwise from the right (-45 is down and to the right). The advance width grows by the shadow's sideways "
    "part. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, required=False, description=NAMES_DOC),
    length=Param(float, description="How far the shadow reaches, font units"),
    angle=Param(float, required=False, description="Direction in degrees, default -45"),
    faceWidth=Param(float, required=False, description="Outline of the face in font units; 0 for none, default "
                    "2% of the em"),
)
def shadow_effect(session: Session, fontId: str, length: float, names: list | None = None, angle: float | None = None,
                  faceWidth: float | None = None) -> dict[str, Any]:
    import psMat  # noqa: PLC0415 - FontForge's module, loaded with fontforge

    entry = session.get(fontId)
    em = entry.font.em
    ln = _number(length, "length", 1, em)
    ang = -45.0 if angle is None else _number(angle, "angle", -360, 360)
    fw = round(em * 0.02) if faceWidth is None else _number(faceWidth, "faceWidth", 0, em / 4)
    ff = session.fontforge
    dx, dy = ln * math.cos(math.radians(ang)), ln * math.sin(math.radians(ang))

    def make(cur: list, width: float) -> tuple[list, float]:
        # The glyph swept along the shadow is the glyph plus its edges stroked with a thin pen as long as the
        # shadow, held along it and moved by half its length (the pen is centred on the edge).
        layer = contours_to_layer(ff, cur, False)
        layer.correctDirection()
        sweep = layer.dup()
        sweep.stroke("calligraphic", ln, 1, math.radians(ang), "butt", "miter")
        sweep.transform(psMat.translate(dx / 2, dy / 2))
        sweep.correctDirection()
        whole = layer.dup()
        whole += sweep
        whole.removeOverlap()
        if fw:
            face = _offset(ff, cur, -fw)
            if face:
                whole = _safe_minus(whole, contours_to_layer(ff, face, False))
        result = [c for c in _clean_outline(whole, False) if _solid(c)]
        if dx < 0:
            for c in result:
                for p in c["points"]:
                    p["x"] -= dx
        return result, width + round(abs(dx))

    return _effect(session, entry, "Shadow", names, make)
