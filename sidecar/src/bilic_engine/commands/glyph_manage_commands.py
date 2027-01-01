"""Managing glyphs as a whole: create one with any name, rename, set its Unicode value, duplicate, delete.

FontForge links components, kerning pairs and substitutions to the glyph itself rather than to its name, so a
rename carries them along. Undo is last-in-first-out, so older history steps that name a glyph always run while
the glyph has the name they knew.
"""

from __future__ import annotations

import re
from typing import Any

from ..default_widths import default_width
from ..model import decomposed_contours
from .component_commands import _apply as _apply_parts, _state as _parts_state
from .glyph_commands import DEFAULT_LAYER, _commit, _glyph, _layer_names, _snapshot, _write
from .quality_commands import _replace_features, feature_code
from .metrics_keys import rename_data
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

# PostScript glyph names: letters, digits, period and underscore, not starting with a digit, at most 63 long.
NAME = re.compile(r"^[A-Za-z_.][A-Za-z0-9_.]{0,62}$")


def _check_name(entry: OpenFont, name: str) -> str:
    if not NAME.match(name):
        raise EngineError(
            f"'{name}' is not a valid glyph name: use letters, digits, '.' and '_', not starting with a digit, "
            "at most 63 characters", "invalid_glyph_name", {"name": name})
    if name in entry.font:
        raise EngineError(f"a glyph named '{name}' already exists", "glyph_exists", {"glyph": name})
    return name


def _check_unicode(value: int) -> int:
    if not 0 <= value <= 0x10FFFF:
        raise EngineError("unicode must be between 0 and 0x10FFFF", "invalid_params")
    return value


def _owner(entry: OpenFont, value: int, besides: str | None = None) -> str | None:
    """The glyph that already has this Unicode value, if any."""
    for g in entry.font.glyphs():
        if g.unicode == value and g.glyphname != besides:
            return g.glyphname
    return None


def _refuse_taken(entry: OpenFont, value: int, besides: str | None = None) -> None:
    owner = _owner(entry, value, besides)
    if owner:
        raise EngineError(f"U+{value:04X} already belongs to '{owner}'", "unicode_in_use", {"glyph": owner, "unicode": value})


def _record(session: Session, entry: OpenFont, label: str, glyphs: list[str], undo, redo) -> None:
    """Record one history step and tell the app to reload its grid, since glyphs come and go or change name."""
    entry.record(HistoryEntry(label, glyphs, undo, redo))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs, reload=True)


def _new_glyph(font, name: str, unicode: int | None, width: float):
    if unicode is None and _owner_of_name(font, name):
        # Asked for a glyph named B with no Unicode value, FontForge hands back the glyph that has U+0042 and
        # renames it. Make the glyph under a name of its own, then give it its name, without a Unicode value.
        glyph = font.createChar(-1, "__bilic_new_glyph")
        glyph.glyphname = name
        glyph.unicode = -1
    else:
        glyph = font.createChar(unicode if unicode is not None else -1, name)
    glyph.width = int(round(width))  # FontForge takes whole units only
    return glyph


def _owner_of_name(font, name: str) -> str | None:
    """Another glyph holding the Unicode value FontForge reads from this name (B → U+0042), if any."""
    from ..ffloader import load_fontforge

    value = load_fontforge().unicodeFromName(name)
    if value < 0:
        return None
    return next((g.glyphname for g in font.glyphs() if g.unicode == value and g.glyphname != name), None)


@command(
    "glyph.create", "Create an empty glyph with any valid name (a.alt, f_i, uni0259), optionally with a Unicode value",
    mutates=True,
    fontId=Param(str), name=Param(str), unicode=Param(int, False, "code point, e.g. 64257 for U+FB01"),
    width=Param(float, False, "advance width; default suits the Unicode letter (W wide, i narrow), else half the em"),
)
def glyph_create(session: Session, fontId: str, name: str, unicode: int | None = None,
                 width: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _check_name(entry, name)
    if unicode is not None:
        _refuse_taken(entry, _check_unicode(unicode))
    if width is not None:
        w = width
    elif unicode is not None:
        w = default_width(unicode, font.em, font.os2_capheight, font.os2_xheight)  # suits the letter: W wide, i narrow
    else:
        w = round(font.em * 0.5)

    def create() -> None:
        _new_glyph(font, name, unicode, w)

    def remove() -> None:
        if name in font:
            font.removeGlyph(name)

    create()
    _record(session, entry, f"New glyph {name}", [name], remove, create)
    return {"name": name, "history": entry.history()}


@command(
    "glyph.rename", "Rename a glyph. Components that use it, kerning pairs and OpenType substitutions follow it; "
    "its Unicode value stays", mutates=True,
    fontId=Param(str), name=Param(str), newName=Param(str),
)
def glyph_rename(session: Session, fontId: str, name: str, newName: str) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _glyph(entry, name)
    if newName == name:
        return {"name": name, "changed": False, "history": entry.history()}
    _check_name(entry, newName)

    def to(src: str, dst: str):
        def run() -> None:
            font[src].glyphname = dst
            rename_data(font, {src: dst})  # colour layers and metrics keys name glyphs too
        return run

    to(name, newName)()
    _record(session, entry, f"Rename {name} to {newName}", [name, newName], to(newName, name), to(name, newName))
    return {"name": newName, "changed": True, "history": entry.history()}


@command(
    "glyph.setUnicode", "Set or clear (leave unicode out) a glyph's Unicode value. A value another glyph has is "
    "refused unless takeOver is true, which moves it here", mutates=True,
    fontId=Param(str), name=Param(str), unicode=Param(int, False, "code point; leave out to clear"),
    takeOver=Param(bool, False, "take the value from the glyph that has it"),
)
def glyph_set_unicode(session: Session, fontId: str, name: str, unicode: int | None = None,
                      takeOver: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    glyph = _glyph(entry, name)
    new = -1 if unicode is None else _check_unicode(unicode)
    old = glyph.unicode
    if new == old:
        return {"name": name, "unicode": None if new < 0 else new, "changed": False, "history": entry.history()}
    owner = _owner(entry, new, name) if new >= 0 else None
    if owner and not takeOver:
        _refuse_taken(entry, new, name)

    def apply(mine: int, theirs: int):
        def run() -> None:
            if owner:
                font[owner].unicode = -1
            font[name].unicode = mine
            if owner:
                font[owner].unicode = theirs
        return run

    apply(new, -1)()
    touched = [name] + ([owner] if owner else [])
    label = f"Unicode of {name}" if new < 0 else f"U+{new:04X} for {name}"
    _record(session, entry, label, touched, apply(old, new), apply(new, -1))
    return {"name": name, "unicode": None if new < 0 else new, "changed": True, "history": entry.history()}


def _free_copy_name(font, name: str, taken: set[str] = frozenset()) -> str:
    for i in range(1, 1000):
        candidate = f"{name}.{i:03d}"
        if candidate not in font and candidate not in taken:
            return candidate
    raise EngineError(f"too many copies of '{name}'", "invalid_params")


@command(
    "glyph.duplicate", "Copy glyphs (outlines in every layer, components, anchors, width) under new names, "
    "without a Unicode value, in one history step. Default names: name.001, name.002, ...", mutates=True,
    fontId=Param(str), name=Param(str, False, "the glyph to copy"), names=Param(list, False, "several glyphs to copy"),
    newName=Param(str, False, "name for the copy (one glyph only)"),
)
def glyph_duplicate(session: Session, fontId: str, name: str | None = None, names: list | None = None,
                    newName: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    sources = _names_arg(entry, name, names)
    if newName and len(sources) > 1:
        raise EngineError("newName works with one glyph only", "invalid_params")
    copies: list[tuple[str, dict[str, Any]]] = []
    for src in sources:
        target = _check_name(entry, newName) if newName else _free_copy_name(font, src, {t for t, _ in copies})
        copies.append((target, {**_whole(font, src), "name": target, "unicode": -1, "altuni": None}))

    def create() -> None:
        for _, whole in copies:
            _rebuild(session, entry, whole)

    def remove() -> None:
        for target, _ in copies:
            if target in font:
                font.removeGlyph(target)

    create()
    targets = [t for t, _ in copies]
    label = f"Duplicate {sources[0]}" if len(sources) == 1 else f"Duplicate {len(sources)} glyphs"
    _record(session, entry, label, targets, remove, create)
    return {"name": targets[0], "names": targets, "history": entry.history()}


def _names_arg(entry: OpenFont, name: str | None, names: list | None) -> list[str]:
    picked = list(names or []) + ([name] if name else [])
    if not picked:
        raise EngineError("name or names is required", "invalid_params")
    seen: list[str] = []
    for n in picked:
        if not isinstance(n, str):
            raise EngineError("names must be glyph names", "invalid_params")
        _glyph(entry, n)
        if n not in seen:
            seen.append(n)
    return seen


# -- mark colours ------------------------------------------------------------------

HEX = re.compile(r"^#([0-9A-Fa-f]{6})$")


@command(
    "glyph.setColor", "Give glyphs a mark colour (shown in the glyph grid, saved in the .sfd), or clear it",
    mutates=True,
    fontId=Param(str), names=Param(list, True, "glyph names"),
    color=Param(str, False, "#rrggbb; leave out to clear"),
)
def glyph_set_color(session: Session, fontId: str, names: list, color: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    targets = _names_arg(entry, None, names)
    if color is not None and not HEX.match(color):
        raise EngineError("color must look like #e05050", "invalid_params")
    value = int(color[1:], 16) if color else -2
    before = {n: entry.font[n].color for n in targets}

    def put(values: dict[str, int]):
        def run() -> None:
            for n, v in values.items():
                entry.font[n].color = v
        return run

    after = {n: value for n in targets}
    put(after)()
    label = f"Color {targets[0]}" if len(targets) == 1 else f"Color {len(targets)} glyphs"
    _commit(session, entry, label, targets, put(before), put(after))
    return {"changed": targets, "color": color.lower() if color else None, "history": entry.history()}


# -- paste an outline into several glyphs -------------------------------------------

@command(
    "glyph.pasteOutline", "Put the same contours into several glyphs in one history step. With replace (the "
    "default) they replace each glyph's outline and components; otherwise they are added", mutates=True,
    fontId=Param(str), names=Param(list, True, "glyph names"), contours=Param(list, True, "contours as glyph.get gives them"),
    replace=Param(bool, False, "replace outlines and components, default true"),
)
def glyph_paste_outline(session: Session, fontId: str, names: list, contours: list, replace: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    targets = _names_arg(entry, None, names)
    before = {n: _parts_state(entry.font[n]) for n in targets}
    try:
        for n in targets:
            kept = [] if replace else before[n]["outline"]["contours"]
            _write(session, entry, n, DEFAULT_LAYER, kept + list(contours))
            if replace:
                entry.font[n].references = ()
    except EngineError:
        for n in targets:
            _apply_parts(session, entry, n, before[n])
        raise
    after = {n: _parts_state(entry.font[n]) for n in targets}

    def put(states: dict[str, dict[str, Any]]):
        def run() -> None:
            for n, st in states.items():
                _apply_parts(session, entry, n, st)
        return run

    label = f"Paste into {targets[0]}" if len(targets) == 1 else f"Paste into {len(targets)} glyphs"
    _commit(session, entry, label, targets, put(before), put(after))
    return {"names": targets, "history": entry.history()}


# -- delete ------------------------------------------------------------------------

def _whole(font, name: str) -> dict[str, Any]:
    """Everything needed to bring a deleted glyph back (kerning and substitutions are kept with the features)."""
    g = font[name]
    return {
        "name": name,
        "unicode": g.unicode,
        "altuni": g.altuni,
        "width": g.width,
        "vwidth": g.vwidth,
        "layers": [_snapshot(g, layer) for layer in _layer_names(font)],
        "refs": [(n, tuple(m)) for n, m, *_ in g.references],
        "anchors": [tuple(a) for a in g.anchorPoints],
        "comment": g.comment,
        "color": g.color,
        "glyphclass": g.glyphclass,
    }


def _rebuild(session: Session, entry: OpenFont, w: dict[str, Any]) -> None:
    font = entry.font
    glyph = _new_glyph(font, w["name"], w["unicode"] if w["unicode"] >= 0 else None, w["width"])
    if w["altuni"]:
        glyph.altuni = w["altuni"]
    for snap in w["layers"]:
        if snap["contours"]:
            _write(session, entry, w["name"], snap["layer"], snap["contours"])
    glyph = font[w["name"]]
    glyph.width = w["width"]
    glyph.vwidth = w["vwidth"]
    glyph.references = tuple(reversed(w["refs"]))  # FontForge reverses what it is given
    glyph.anchorPoints = tuple(w["anchors"])
    if w["comment"]:
        glyph.comment = w["comment"]
    glyph.color = w["color"]
    glyph.glyphclass = w["glyphclass"]


def _mentions(code: str, names: list[str]) -> bool:
    return any(re.search(rf"(?<![\w.\\]){re.escape(n)}(?![\w.])|\\{re.escape(n)}(?![\w.])", code) for n in names)


@command(
    "glyph.delete", "Delete glyphs. A glyph another glyph uses as a component is refused (glyph_in_use lists who "
    "uses it) unless it is deleted too or decompose is true, which turns those components into outlines first. "
    "One undo step brings everything back, kerning included", mutates=True,
    fontId=Param(str), names=Param(list, True, "glyph names"),
    decompose=Param(bool, False, "decompose components that use the deleted glyphs"),
)
def glyph_delete(session: Session, fontId: str, names: list, decompose: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    doomed = list(dict.fromkeys(names))
    for n in doomed:
        if not isinstance(n, str):
            raise EngineError("names must be glyph names", "invalid_params")
        _glyph(entry, n)
    gone = set(doomed)
    used_by: dict[str, list[str]] = {}
    for g in font.glyphs():
        if g.glyphname in gone:
            continue
        for ref, *_ in g.references:
            if ref in gone:
                used_by.setdefault(ref, [])
                if g.glyphname not in used_by[ref]:
                    used_by[ref].append(g.glyphname)
    if used_by and not decompose:
        who = "; ".join(f"{k} is used by {', '.join(v)}" for k, v in used_by.items())
        raise EngineError(f"cannot delete: {who}", "glyph_in_use", {"usedBy": used_by})

    users = sorted({u for v in used_by.values() for u in v})
    wholes = [_whole(font, n) for n in doomed]
    users_before = {u: _parts_state(font[u]) for u in users}
    code = feature_code(font)
    features_before = code if _mentions(code, doomed) else None

    def flatten(user: str) -> None:
        glyph = font[user]
        own = [c for c in _snapshot(glyph, DEFAULT_LAYER)["contours"]]
        keep, add = [], []
        for ref, matrix, *_ in glyph.references:
            if ref in gone:
                add.extend(decomposed_contours(font[ref], tuple(matrix)))
            else:
                keep.append((ref, tuple(matrix)))
        _write(session, entry, user, DEFAULT_LAYER, own + add)
        font[user].references = tuple(reversed(keep))

    def remove() -> None:
        for u in users:
            flatten(u)
        for n in doomed:
            if n in font:
                font.removeGlyph(n)

    def restore() -> None:
        for w in wholes:
            if w["name"] not in font:
                _rebuild(session, entry, w)
        for u, state in users_before.items():
            _apply_parts(session, entry, u, state)
        if features_before is not None:
            _replace_features(font, features_before)

    remove()
    label = f"Delete {doomed[0]}" if len(doomed) == 1 else f"Delete {len(doomed)} glyphs"
    _record(session, entry, label, doomed + users, restore, remove)
    return {"deleted": doomed, "decomposed": users, "history": entry.history()}
