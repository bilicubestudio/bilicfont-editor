"""M17.6: renaming many glyphs at once, and taking Unicode values off glyphs. Each change is one undo step.

- glyph.massRename: add a prefix or suffix, or replace text, in the names of the given glyphs (a → a.sc).
- glyph.applyNamelist: name glyphs by their Unicode value, with standard (AGL) names or uniXXXX names.
- glyph.detachUnicode: the glyphs keep their outlines and names but lose their Unicode values.

Renaming goes through FontForge's glyph names, so components, kerning pairs and OpenType substitutions that use a
glyph follow it, as with glyph.rename."""

from __future__ import annotations

from typing import Any

from ..glyphnames import NAMES
from .glyph_manage_commands import NAME, _record
from .metrics_keys import rename_data
from .registry import EngineError, Param, command
from .session import OpenFont, Session

NAMELISTS = ("agl", "uni")


def _names(entry: OpenFont, names: Any) -> list[str]:
    if not isinstance(names, list) or not names or not all(isinstance(n, str) for n in names):
        raise EngineError("names: give a list of glyph names", "invalid_params")
    for n in names:
        if n not in entry.font:
            raise EngineError(f"glyph '{n}' not found", "unknown_glyph", {"glyph": n})
    return list(dict.fromkeys(names))


def _uni_name(u: int) -> str:
    return f"uni{u:04X}" if u <= 0xFFFF else f"u{u:05X}"


def _check_plan(entry: OpenFont, plan: dict[str, str]) -> None:
    """Every new name valid, none used twice, none taken by a glyph that keeps its name."""
    seen: dict[str, str] = {}
    for old, new in plan.items():
        if not NAME.match(new):
            raise EngineError(f"'{new}' (for {old}) is not a valid glyph name: letters, digits, '.' and '_', not "
                              "starting with a digit, at most 63 characters", "invalid_glyph_name", {"glyph": old, "name": new})
        if new in seen:
            raise EngineError(f"{seen[new]} and {old} would both be named '{new}'", "glyph_exists", {"glyph": old, "name": new})
        seen[new] = old
        if new in entry.font and new not in plan:
            raise EngineError(f"{old} cannot be named '{new}': a glyph has that name", "glyph_exists", {"glyph": old, "name": new})


def _rename(font, plan: dict[str, str]) -> None:
    """Rename in two passes through free names, so swaps and chains (a → b, b → c) work."""
    temps: list[tuple[str, str]] = []
    for k, (old, new) in enumerate(plan.items()):
        tmp = f"__bilic_rename_{k}"
        while tmp in font:
            tmp += "_"
        font[old].glyphname = tmp
        temps.append((tmp, new))
    for tmp, new in temps:
        font[tmp].glyphname = new
    rename_data(font, plan)


def _apply(session: Session, entry: OpenFont, plan: dict[str, str], label: str) -> dict[str, Any]:
    plan = {o: n for o, n in plan.items() if o != n}
    if plan:
        _check_plan(entry, plan)
        back = {n: o for o, n in plan.items()}
        _rename(entry.font, plan)
        _record(session, entry, label, [*plan, *plan.values()],
                lambda: _rename(entry.font, back), lambda: _rename(entry.font, plan))
    return {"renamed": [{"from": o, "to": n} for o, n in plan.items()], "history": entry.history()}


@command(
    "glyph.massRename",
    "Rename many glyphs at once: each new name is prefix + the name (with `find` replaced by `replace`) + suffix, "
    "e.g. suffix '.sc' makes a → a.sc. With detach the renamed glyphs also lose their Unicode values. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, True, "the glyphs to rename"),
    prefix=Param(str, False, "text put before each name"), suffix=Param(str, False, "text put after each name"),
    find=Param(str, False, "text to replace in each name"), replace=Param(str, False, "what replaces `find`"),
    detach=Param(bool, False, "also take the Unicode values off the renamed glyphs"),
)
def glyph_mass_rename(session: Session, fontId: str, names: list, prefix: str = "", suffix: str = "",
                      find: str = "", replace: str = "", detach: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    todo = _names(entry, names)
    if not (prefix or suffix or find):
        raise EngineError("give a prefix, a suffix or text to find", "invalid_params")
    plan = {n: prefix + (n.replace(find, replace) if find else n) + suffix for n in todo}
    if not detach:
        return _apply(session, entry, plan, f"Rename {len(todo)} glyphs" if len(todo) > 1 else f"Rename {todo[0]}")
    # Renaming and detaching are one step: undo puts the names and the values back together.
    font = entry.font
    changed = {o: n for o, n in plan.items() if o != n}
    _check_plan(entry, changed)
    values = {plan[n]: (font[n].unicode, font[n].altuni) for n in todo}
    back = {n: o for o, n in changed.items()}

    def redo() -> None:
        _rename(font, changed)
        for n in values:
            font[n].unicode = -1
            font[n].altuni = None

    def undo() -> None:
        for n, (u, alt) in values.items():
            font[n].unicode = u
            if alt:
                font[n].altuni = alt
        _rename(font, back)

    redo()
    _record(session, entry, f"Rename {len(todo)} glyphs", [*changed, *values], undo, redo)
    return {"renamed": [{"from": o, "to": n} for o, n in changed.items()], "detached": list(values), "history": entry.history()}


def _namelist_plan(font, names: list[str] | None, namelist: str) -> dict[str, str]:
    """New names for the glyphs with a Unicode value, then for glyphs named after them (a.sc, f_i) that follow."""
    pick = (lambda u: NAMES.get(u) or _uni_name(u)) if namelist == "agl" else _uni_name
    among = None if names is None else set(names)
    plan: dict[str, str] = {}
    for g in font.glyphs():
        if (among is None or g.glyphname in among) and g.unicode >= 0:
            plan[g.glyphname] = pick(g.unicode)
    renamed = {o: n for o, n in plan.items() if o != n}
    if not renamed:
        return plan
    # An unencoded glyph whose name is built from renamed names (a.sc, f_f_i, a.sc.ss01) keeps up with them.
    for g in font.glyphs():
        name = g.glyphname
        if name in plan or g.unicode >= 0 or (among is not None and name not in among):
            continue
        base, dot, rest = name.partition(".")
        parts = base.split("_")
        if any(p in renamed for p in parts):
            plan[name] = "_".join(renamed.get(p, p) for p in parts) + dot + rest
    return plan


@command(
    "glyph.applyNamelist",
    "Name glyphs by their Unicode values: namelist 'agl' gives the standard Adobe Glyph List names (Aacute, "
    "uni0259 where there is none), 'uni' gives uniXXXX names everywhere. Unencoded glyphs named after renamed "
    "ones (a.sc, f_i) follow. Without names, every glyph. One undo step",
    mutates=True,
    fontId=Param(str), namelist=Param(str, True, "'agl' or 'uni'"),
    names=Param(list, False, "only these glyphs (default: every glyph)"),
)
def glyph_apply_namelist(session: Session, fontId: str, namelist: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    if namelist not in NAMELISTS:
        raise EngineError(f"namelist is one of: {', '.join(NAMELISTS)}", "invalid_params")
    todo = None if names is None else _names(entry, names)
    plan = _namelist_plan(entry.font, todo, namelist)
    return _apply(session, entry, plan, "Standard glyph names" if namelist == "agl" else "uniXXXX glyph names")


@command(
    "glyph.detachUnicode",
    "Take the Unicode values (and any extra ones) off glyphs; they keep their names and outlines. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, True, "the glyphs"),
)
def glyph_detach_unicode(session: Session, fontId: str, names: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    todo = [n for n in _names(entry, names) if font[n].unicode >= 0 or font[n].altuni]
    values = {n: (font[n].unicode, font[n].altuni) for n in todo}

    def redo() -> None:
        for n in values:
            font[n].unicode = -1
            font[n].altuni = None

    def undo() -> None:
        for n, (u, alt) in values.items():
            font[n].unicode = u
            if alt:
                font[n].altuni = alt

    if values:
        redo()
        _record(session, entry, f"Detach Unicode ({len(todo)} glyphs)" if len(todo) > 1 else f"Detach Unicode ({todo[0]})",
                todo, undo, redo)
    return {"detached": todo, "history": entry.history()}
