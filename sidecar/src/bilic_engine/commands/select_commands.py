"""M17.5: Edit > Select in the glyph grid: glyphs by mark colour, by name pattern, and by what they hold.

Selecting changes nothing in the font, so none of this is an undo step; the app turns the names into its grid
selection, and an AI app can use them as the `names` of any other command."""

from __future__ import annotations

import fnmatch
import re
from typing import Any

from ..model import mark_color
from .registry import EngineError, Param, command
from .session import Session

KINDS = {
    "color": "mark colour `value` (#rrggbb), 'none' for no colour or 'any' for any colour",
    "name": "glyph names matching the wildcard `value`: * any run, ? one character, [abc] one of; several patterns "
            "separated by spaces or commas",
    "empty": "no outline and no components",
    "changed": "changed since the font was opened or last saved",
    "components": "only components, no outline of their own",
    "outlines": "only outlines, no components",
    "both": "outlines and components",
    "defined": "anything to draw: an outline or components",
    "unhinted": "outlines without PostScript hints",
}
_HEX = re.compile(r"#[0-9a-fA-F]{6}")


def _color_test(value: str | None):
    v = (value or "").strip().lower()
    if v == "none":
        return lambda g: mark_color(g) is None
    if v == "any":
        return lambda g: mark_color(g) is not None
    if not _HEX.fullmatch(v):
        raise EngineError("color: value is #rrggbb, 'none' or 'any'", "invalid_params")
    return lambda g: mark_color(g) == v


def _name_test(value: str | None):
    patterns = [p for p in re.split(r"[\s,]+", value or "") if p]
    if not patterns:
        raise EngineError("name: give a pattern such as a.* or uni00??", "invalid_params")
    return lambda g: any(fnmatch.fnmatchcase(g.glyphname, p) for p in patterns)


def _has_outline(g) -> bool:
    return any(len(c) for c in g.foreground)


def _tests(kind: str, value: str | None):
    if kind == "color":
        return _color_test(value)
    if kind == "name":
        return _name_test(value)
    if kind == "empty":
        return lambda g: not _has_outline(g) and not g.references
    if kind == "changed":
        return lambda g: bool(g.changed)
    if kind == "components":
        return lambda g: bool(g.references) and not _has_outline(g)
    if kind == "outlines":
        return lambda g: _has_outline(g) and not g.references
    if kind == "both":
        return lambda g: _has_outline(g) and bool(g.references)
    if kind == "defined":
        return lambda g: _has_outline(g) or bool(g.references)
    if kind == "unhinted":
        return lambda g: _has_outline(g) and not g.hhints and not g.vhints and not g.dhints
    raise EngineError(f"kind is one of: {', '.join(KINDS)}", "invalid_params")


@command(
    "glyph.select",
    "Select glyphs: the names of the glyphs that match, in font order. Kinds: "
    + "; ".join(f"{k}: {d}" for k, d in KINDS.items()),
    fontId=Param(str),
    kind=Param(str, True, "what to select by (see the description)"),
    value=Param(str, False, "the colour or name pattern for kinds color and name"),
    within=Param(list, False, "only look among these glyphs (names that are gone are skipped)"),
)
def glyph_select(session: Session, fontId: str, kind: str, value: str | None = None,
                 within: list | None = None) -> dict[str, Any]:
    font = session.get(fontId).font
    test = _tests(kind, value)
    if within is not None and not all(isinstance(n, str) for n in within):
        raise EngineError("within must be glyph names", "invalid_params")
    among = None if within is None else set(within)
    names = [g.glyphname for g in font.glyphs() if (among is None or g.glyphname in among) and test(g)]
    return {"glyphs": names}
