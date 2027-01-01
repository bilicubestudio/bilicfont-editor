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
    """A glyph's hints for the editor: stems as [start, width], and whether it has TrueType instructions."""
    return {
        "h": [[_num(a), _num(b)] for a, b in glyph.hhints],
        "v": [[_num(a), _num(b)] for a, b in glyph.vhints],
        "instructions": len(glyph.ttinstrs or b""),
    }


def _hint_state(glyph) -> tuple:
    return (tuple(glyph.hhints), tuple(glyph.vhints), bytes(glyph.ttinstrs or b""))


def _put_states(entry: OpenFont, states: dict[str, tuple]):
    def run() -> None:
        for n, (h, v, instr) in states.items():
            if n in entry.font:
                g = entry.font[n]
                g.hhints = h
                g.vhints = v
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
    return _apply(session, entry, "AutoHint", _targets(entry, names), lambda g: g.autoHint())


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


def _clear_hints(g) -> None:
    g.hhints = ()
    g.vhints = ()


def _clear_instructions(g) -> None:
    g.ttinstrs = b""


@command("hints.clear", "Remove PostScript stem hints", mutates=True, fontId=Param(str), names=NAMES)
def hints_clear(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    return _apply(session, entry, "Clear hints", _all_or(entry, names), _clear_hints)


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
