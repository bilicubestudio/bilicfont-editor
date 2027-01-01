"""Hints (the Hints menu): PostScript stem hints, TrueType instructions and the PostScript Private dictionary.

PostScript hints are horizontal and vertical stems, each a start and a width (a width of -20 or -21 marks a ghost
hint at an edge). FontForge's autohinter finds them from the outlines, best when the Private dictionary has the blue
zones (BlueValues: baseline, x-height and cap-height bands, overshoot included) and the main stem widths (StdVW,
StdHW). TrueType instructions are the bytecode FontForge's AutoInstr writes for quadratic (TrueType) outlines.

Everything here is undoable. Two things the headless FontForge build cannot do safely, so they are not offered:
deleting a Private key (it crashes; an emptied key is written as an empty array instead, which fonts accept), and
reading the fpgm, prep and cvt tables (getTableData crashes on a font without them).
"""

from __future__ import annotations

from typing import Any

from .glyph_commands import DEFAULT_LAYER, _commit, _glyph
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

# Private dictionary keys the Font info dialog edits. Arrays are lists of numbers; the rest are single numbers.
PRIVATE_ARRAYS = ("BlueValues", "OtherBlues", "FamilyBlues", "FamilyOtherBlues", "StdHW", "StdVW", "StemSnapH",
                  "StemSnapV")
PRIVATE_NUMBERS = {"BlueScale": 0.039625, "BlueShift": 7.0, "BlueFuzz": 1.0}  # the PostScript defaults
BLUE_KEYS = ("BlueValues", "OtherBlues", "FamilyBlues", "FamilyOtherBlues")


def _targets(entry: OpenFont, names: list | None) -> list[str]:
    """The glyphs to act on: those named, else every glyph with an outline."""
    if names is None:
        return [g.glyphname for g in entry.font.glyphs() if not g.layers[DEFAULT_LAYER].isEmpty()]
    out: list[str] = []
    for n in names:
        if not isinstance(n, str):
            raise EngineError("names must be glyph names", "invalid_params")
        _glyph(entry, n)
        if n not in out:
            out.append(n)
    return out


def _num(v: float, digits: int = 3) -> float | int:
    v = round(float(v), digits) + 0.0
    return int(v) if v == int(v) else v


def hints_of(glyph) -> dict[str, Any]:
    """A glyph's hints for the editor: stems as [start, width], diagonal stems as [lx, ly, rx, ry, ux, uy] (a point on
    each edge and the unit vector along them), whether it is hinted by hand (Don't autohint) and whether it has
    TrueType instructions."""
    return {
        "h": [[_num(a), _num(b)] for a, b in glyph.hhints],
        "v": [[_num(a), _num(b)] for a, b in glyph.vhints],
        "d": [[_num(v, 4) for pair in d for v in pair] for d in glyph.dhints],
        "manual": bool(glyph.manualHints),
        "instructions": len(glyph.ttinstrs or b""),
    }


def _hint_state(glyph) -> tuple:
    return (tuple(glyph.hhints), tuple(glyph.vhints), tuple(glyph.dhints), bool(glyph.manualHints),
            bytes(glyph.ttinstrs or b""))


def _put_states(entry: OpenFont, states: dict[str, tuple]):
    def run() -> None:
        for n, (h, v, d, manual, instr) in states.items():
            if n in entry.font:
                g = entry.font[n]
                g.hhints = h
                g.vhints = v
                g.dhints = d
                g.manualHints = manual
                g.ttinstrs = instr
    return run


def _apply(session: Session, entry: OpenFont, label: str, names: list[str], change) -> dict[str, Any]:
    """Run `change(glyph)` on each glyph as one undo step; report how many glyphs now have hints."""
    before = {n: _hint_state(entry.font[n]) for n in names}
    for n in names:
        change(entry.font[n])
    after = {n: _hint_state(entry.font[n]) for n in names}
    changed = [n for n in names if before[n] != after[n]]
    if changed:
        _commit(session, entry, label, changed,
                _put_states(entry, {n: before[n] for n in changed}), _put_states(entry, {n: after[n] for n in changed}))
    font = entry.font
    return {
        "glyphs": len(names),
        "changed": changed,
        "hinted": sum(1 for n in names if font[n].hhints or font[n].vhints),
        "instructed": sum(1 for n in names if font[n].ttinstrs),
        "history": entry.history(),
    }


def _quadratic(entry: OpenFont) -> bool:
    # font.is_quadratic, not font.layers[...]: those layer objects corrupt the font when released (see font.layers)
    return bool(entry.font.is_quadratic)


NAMES = Param(list, False, "glyph names; default every glyph with an outline")


@command(
    "hints.auto", "AutoHint: find PostScript stem hints from the outlines (better with blue zones and stem widths set "
    "in the Private dictionary, see hints.setPrivate)", mutates=True, fontId=Param(str), names=NAMES,
)
def hints_auto(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    targets = _targets(entry, names)
    # Glyphs hinted by hand (Don't autohint) keep their hints, as in FontForge.
    skipped = [n for n in targets if entry.font[n].manualHints]
    result = _apply(session, entry, "AutoHint", [n for n in targets if n not in skipped], lambda g: g.autoHint())
    return {**result, "skipped": skipped}


@command(
    "hints.autoInstruct", "AutoInstr: write TrueType instructions from the hints, for quadratic (TrueType) outlines. "
    "Glyphs without hints are autohinted first", mutates=True, fontId=Param(str), names=NAMES,
)
def hints_auto_instruct(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    if not _quadratic(entry):
        raise EngineError("TrueType instructions need quadratic (TrueType) outlines; this font's outlines are cubic "
                          "(PostScript), which use hints instead", "not_truetype")

    def instruct(g) -> None:
        if not (g.hhints or g.vhints):
            g.autoHint()
        g.autoInstr()

    return _apply(session, entry, "AutoInstr", _targets(entry, names), instruct)


def _all_or(entry: OpenFont, names: list | None) -> list[str]:
    """For clearing: the glyphs named, else every glyph (an empty one may still carry old hints)."""
    return _targets(entry, names) if names is not None else [g.glyphname for g in entry.font.glyphs()]


def _clear_instructions(g) -> None:
    g.ttinstrs = b""


DIRECTIONS = {"h": "horizontal", "v": "vertical", "d": "diagonal"}


@command("hints.clear", "Remove PostScript stem hints: all of them, or only the horizontal (h), vertical (v) or "
         "diagonal (d) ones", mutates=True, fontId=Param(str), names=NAMES,
         directions=Param(list, False, "some of h, v, d; default all three"))
def hints_clear(session: Session, fontId: str, names: list | None = None,
                directions: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    dirs = list(DIRECTIONS) if directions is None else directions
    if not dirs or any(d not in DIRECTIONS for d in dirs):
        raise EngineError("directions are h, v and d", "invalid_params")

    def clear(g) -> None:
        if "h" in dirs:
            g.hhints = ()
        if "v" in dirs:
            g.vhints = ()
        if "d" in dirs:
            g.dhints = ()

    label = "Clear hints" if len(dirs) == 3 else "Clear " + " and ".join(DIRECTIONS[d] for d in dirs) + " hints"
    return _apply(session, entry, label, _all_or(entry, names), clear)


def _stems(value: Any, key: str) -> tuple:
    if not isinstance(value, list) or len(value) > 96:
        raise EngineError(f"{key} is a list of up to 96 [start, width] stems", "invalid_params")
    out = []
    for s in value:
        if (not isinstance(s, (list, tuple)) or len(s) != 2
                or any(isinstance(n, bool) or not isinstance(n, (int, float)) or abs(n) > 100000 for n in s)):
            raise EngineError(f"each {key} stem is [start, width] in font units", "invalid_params")
        start, width = float(s[0]), float(s[1])
        if width == 0:
            raise EngineError("a stem has a width; -20 and -21 mark ghost hints at a top and a bottom edge",
                              "invalid_params")
        if width < 0 and width not in (-20.0, -21.0):  # a stem given from its far edge
            start, width = start + width, -width
        out.append((start, width))
    return tuple(sorted(set(out)))


def _diagonals(value: Any) -> tuple:
    if not isinstance(value, list) or len(value) > 96:
        raise EngineError("d is a list of up to 96 diagonal stems", "invalid_params")
    out = []
    for s in value:
        if (not isinstance(s, (list, tuple)) or len(s) != 6
                or any(isinstance(n, bool) or not isinstance(n, (int, float)) or abs(n) > 100000 for n in s)):
            raise EngineError("each diagonal stem is [lx, ly, rx, ry, ux, uy]: a point on each edge and the "
                              "direction along them", "invalid_params")
        lx, ly, rx, ry, ux, uy = (float(n) for n in s)
        if ux == 0 or uy == 0:
            raise EngineError("a diagonal stem slants: straight ones are h or v stems", "invalid_params")
        if abs((rx - lx) * uy - (ry - ly) * ux) < 1:
            raise EngineError("the two points of a diagonal stem must be on different edges", "invalid_params")
        out.append(((lx, ly), (rx, ry), (ux, uy)))
    return tuple(out)


@command(
    "hints.set",
    "Set one glyph's stem hints by hand: h (horizontal stems) and v (vertical stems) as [start, width] lists, d "
    "(diagonal stems) as [lx, ly, rx, ry, ux, uy] lists. Only the kinds given change. A glyph hinted by hand is "
    "marked Don't autohint unless manual is false. Hint substitution (hint masks) and counter hints are worked out by "
    "FontForge on export. Undoable",
    mutates=True, fontId=Param(str), name=Param(str), h=Param(list, False), v=Param(list, False),
    d=Param(list, False), manual=Param(bool, False, "Don't autohint; default true"),
)
def hints_set(session: Session, fontId: str, name: str, h: list | None = None, v: list | None = None,
              d: list | None = None, manual: bool | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    _glyph(entry, name)
    hh = None if h is None else _stems(h, "h")
    vv = None if v is None else _stems(v, "v")
    dd = None if d is None else _diagonals(d)
    if hh is None and vv is None and dd is None and manual is None:
        raise EngineError("give h, v, d or manual", "invalid_params")

    def change(g) -> None:
        if hh is not None:
            g.hhints = hh
        if vv is not None:
            g.vhints = vv
        if dd is not None:
            g.dhints = dd
        g.manualHints = True if manual is None else bool(manual)

    result = _apply(session, entry, f"Hints of {name}", [name], change)
    return {**result, "hints": hints_of(entry.font[name])}


@command("hints.setManual", "Don't autohint: mark glyphs as hinted by hand, so AutoHint leaves their hints alone "
         "(manual false lets AutoHint work on them again). Undoable", mutates=True, fontId=Param(str),
         names=Param(list), manual=Param(bool))
def hints_set_manual(session: Session, fontId: str, names: list, manual: bool) -> dict[str, Any]:
    entry = session.get(fontId)
    label = "Don't autohint" if manual else "Allow autohint"
    return _apply(session, entry, label, _targets(entry, names), lambda g: setattr(g, "manualHints", bool(manual)))


@command("hints.clearInstructions", "Remove TrueType instructions", mutates=True, fontId=Param(str), names=NAMES)
def hints_clear_instructions(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    return _apply(session, entry, "Clear instructions", _all_or(entry, names), _clear_instructions)


@command("hints.get", "One glyph's stem hints and the size of its TrueType instructions", fontId=Param(str),
         name=Param(str))
def hints_get(session: Session, fontId: str, name: str) -> dict[str, Any]:
    entry = session.get(fontId)
    return {"name": name, **hints_of(_glyph(entry, name)), "quadratic": _quadratic(entry)}


# -- the Private dictionary ------------------------------------------------------------

def _private(font) -> dict[str, Any]:
    pr = font.private
    out: dict[str, Any] = {}
    for k in PRIVATE_ARRAYS:
        out[k] = [_num(v) for v in pr[k]] if k in pr else []
    for k in PRIVATE_NUMBERS:
        out[k] = _num(pr[k], 6) if k in pr else None  # BlueScale is small: 0.039625 by default
    return out


@command("hints.private", "The PostScript Private dictionary: blue zones, stem widths, BlueScale/Shift/Fuzz",
         fontId=Param(str))
def hints_private(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    return {"private": _private(entry.font), "quadratic": _quadratic(entry), "defaults": PRIVATE_NUMBERS}


def _check_private(values: dict) -> dict[str, Any]:
    if not isinstance(values, dict):
        raise EngineError("values must be an object of Private keys", "invalid_params")
    out: dict[str, Any] = {}
    for k, v in values.items():
        if k in PRIVATE_ARRAYS:
            if not isinstance(v, list) or not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in v):
                raise EngineError(f"{k} must be a list of numbers", "invalid_params")
            if k in BLUE_KEYS:
                if len(v) % 2:
                    raise EngineError(f"{k} needs pairs of numbers (bottom and top of each zone)", "invalid_params")
                if any(v[i] > v[i + 1] for i in range(0, len(v), 2)):
                    raise EngineError(f"{k}: each zone's bottom must not be above its top", "invalid_params")
                limit = 14 if k in ("BlueValues", "FamilyBlues") else 10
                if len(v) > limit:
                    raise EngineError(f"{k} holds at most {limit // 2} zones", "invalid_params")
            elif len(v) > 12:
                raise EngineError(f"{k} holds at most 12 widths", "invalid_params")
            elif any(x <= 0 for x in v):
                raise EngineError(f"{k}: stem widths are positive", "invalid_params")
            out[k] = tuple(float(x) for x in v)
        elif k in PRIVATE_NUMBERS:
            if v is None:
                out[k] = PRIVATE_NUMBERS[k]
            elif isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0:
                out[k] = float(v)
            else:
                raise EngineError(f"{k} must be a number of 0 or more", "invalid_params")
        else:
            raise EngineError(f"'{k}' is not a Private key this command sets", "invalid_params",
                              {"keys": list(PRIVATE_ARRAYS) + list(PRIVATE_NUMBERS)})
    return out


@command(
    "hints.setPrivate", "Set Private dictionary keys (BlueValues and the other blue zones as [bottom, top, ...] "
    "pairs, StdHW/StdVW/StemSnapH/StemSnapV as stem widths, BlueScale/BlueShift/BlueFuzz). An empty list clears a "
    "key; null puts a number back to its default", mutates=True,
    fontId=Param(str), values=Param(dict, True, "keys to change"),
)
def hints_set_private(session: Session, fontId: str, values: dict) -> dict[str, Any]:
    entry = session.get(fontId)
    new = _check_private(values)
    pr = entry.font.private
    # A key that was not there comes back on undo as empty (arrays) or the default (numbers): see the module notes.
    before: dict[str, Any] = {}
    for k in new:
        if k in pr:
            before[k] = tuple(pr[k]) if k in PRIVATE_ARRAYS else pr[k]
        else:
            before[k] = PRIVATE_NUMBERS[k] if k in PRIVATE_NUMBERS else ()

    def put(vals: dict[str, Any]):
        def run() -> None:
            p = entry.font.private
            for k, v in vals.items():
                p[k] = v
        return run

    put(new)()
    entry.record(HistoryEntry("Change hinting values", [], put(before), put(new)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, fields=["private"])
    return {"private": _private(entry.font), "history": entry.history()}


@command(
    "hints.guessPrivate", "Guess Private dictionary values (blue zones, stem widths) from the glyphs, without "
    "changing the font: returns values to review and set with hints.setPrivate", fontId=Param(str),
    keys=Param(list, False, "keys to guess, default the blue zones and stem widths"),
)
def hints_guess_private(session: Session, fontId: str, keys: list | None = None) -> dict[str, Any]:
    from .cid_commands import font_copy

    entry = session.get(fontId)
    keys = keys or ["BlueValues", "OtherBlues", "StdHW", "StdVW", "StemSnapH", "StemSnapV"]
    bad = [k for k in keys if k not in PRIVATE_ARRAYS and k not in PRIVATE_NUMBERS]
    if bad:
        raise EngineError(f"cannot guess {', '.join(map(str, bad))}", "invalid_params")
    copy = font_copy(session, entry.font)  # FontForge's guess writes into the font, so it runs on a copy
    try:
        out: dict[str, Any] = {}
        for k in keys:
            copy.private.guess(k)
            if k in PRIVATE_ARRAYS:
                out[k] = [_num(v) for v in copy.private[k]] if k in copy.private else []
            else:
                out[k] = _num(copy.private[k], 6) if k in copy.private else None
    finally:
        session.close_font(copy)  # the copy is the font FontForge opened last: a plain close crashes later
    return {"guess": out}
