"""Glyph Info: the details of one glyph that the Glyph Info dialog shows (M17.9).

glyphInfo.get reads a glyph's extra Unicode values, its GDEF class, its comment, its OpenType substitutions and
positionings, its ligature carets, and which glyphs use it (as a component, as the target of a substitution, or as a
part of a ligature). glyphInfo.set changes any of those in one undo step.

The comment shown here is only what a person wrote: the app keeps glyph guides, the background image and other data in
hidden <bilic-...> blocks in the same comment, and those are kept as they are whatever the new comment says.
Kerning pairs are listed but left alone by glyphInfo.set: they belong to the Kerning panel and its commands.
"""

from __future__ import annotations

import re
from typing import Any

from .glyph_commands import _glyph
from .glyph_manage_commands import _check_unicode, _record
from .registry import EngineError, Param, command
from .session import Session

GLYPH_CLASSES = ("automatic", "noclass", "baseglyph", "baseligature", "mark", "component")

_HIDDEN = re.compile(r"\n?<bilic-([a-z-]+)>.*?</bilic-\1>", re.S)

# Lookup type -> the kind of entry FontForge keeps on a glyph for it.
_KIND = {
    "gsub_single": "single",
    "gsub_alternate": "alternate",
    "gsub_multiple": "multiple",
    "gsub_ligature": "ligature",
    "gpos_single": "position",
    "gpos_pair": "pair",
}
_FF_KIND = {"Substitution": "single", "AltSubs": "alternate", "MultSubs": "multiple", "Ligature": "ligature",
            "Position": "position", "Pair": "pair"}
_GLYPH_LIST_KINDS = ("alternate", "multiple", "ligature")


def visible_comment(glyph) -> str:
    return _HIDDEN.sub("", glyph.comment or "").strip()


def _set_visible_comment(glyph, text: str) -> None:
    hidden = "".join(m.group(0).lstrip("\n") + "\n" for m in _HIDDEN.finditer(glyph.comment or "")).rstrip("\n")
    text = text.strip()
    glyph.comment = f"{text}\n{hidden}" if text and hidden else (text or hidden)


def _subtables(font) -> dict[str, tuple[str, str]]:
    """Every subtable a glyph can hold entries for: name -> (lookup, kind)."""
    out: dict[str, tuple[str, str]] = {}
    for lookup in tuple(font.gsub_lookups) + tuple(font.gpos_lookups):
        kind = _KIND.get(font.getLookupInfo(lookup)[0])
        if kind:
            for sub in font.getLookupSubtables(lookup):
                out[sub] = (lookup, kind)
    return out


def _entry(raw: tuple, subs: dict[str, tuple[str, str]]) -> dict[str, Any] | None:
    sub, ff_kind, *data = raw
    kind = _FF_KIND.get(ff_kind)
    if kind is None:
        return None
    e: dict[str, Any] = {"subtable": sub, "lookup": subs.get(sub, ("", kind))[0], "kind": kind}
    if kind == "single":
        e["glyphs"] = [data[0]]
    elif kind in _GLYPH_LIST_KINDS:
        e["glyphs"] = list(data)
    elif kind == "position":
        e["value"] = [round(v) for v in data[:4]]
    else:  # pair
        e["glyphs"] = [data[0]]
        e["value"] = [round(v) for v in data[1:9]]
    return e


def _pos_subs(glyph, subs) -> list[dict[str, Any]]:
    return [e for e in (_entry(raw, subs) for raw in glyph.getPosSub("*")) if e]


def _used_by(font, name: str) -> list[dict[str, str]]:
    """Glyphs that use this one: as a component, or in a substitution or ligature."""
    out: list[dict[str, str]] = []
    for g in font.glyphs():
        other = g.glyphname
        if other == name:
            continue
        if any(ref[0] == name for ref in g.references):
            out.append({"glyph": other, "how": "component"})
        for raw in g.getPosSub("*"):
            kind, data = _FF_KIND.get(raw[1]), raw[2:]
            if kind == "ligature" and name in data:
                out.append({"glyph": other, "how": "ligature", "subtable": raw[0]})
            elif kind in ("single", "alternate", "multiple") and name in data:
                out.append({"glyph": other, "how": kind, "subtable": raw[0]})
    return out


def _state(glyph) -> dict[str, Any]:
    return {
        "altuni": glyph.altuni,
        "glyphclass": glyph.glyphclass,
        "comment": glyph.comment or "",
        "lcarets": tuple(glyph.lcarets or ()),
        "possubs": [raw for raw in glyph.getPosSub("*") if raw[1] != "Pair"],
    }


def _clear_possubs(glyph) -> None:
    for sub in {raw[0] for raw in glyph.getPosSub("*") if raw[1] != "Pair"}:
        glyph.removePosSub(sub)


def _add_raw(glyph, raw: tuple) -> None:
    sub, ff_kind, *data = raw
    if ff_kind in ("AltSubs", "MultSubs", "Ligature"):
        glyph.addPosSub(sub, tuple(data))
    else:
        glyph.addPosSub(sub, *data)


def _put(glyph, st: dict[str, Any]) -> None:
    glyph.altuni = st["altuni"]
    glyph.glyphclass = st["glyphclass"]
    glyph.comment = st["comment"]
    glyph.lcarets = st["lcarets"]
    _clear_possubs(glyph)
    for raw in st["possubs"]:
        _add_raw(glyph, raw)


def _info(font, glyph) -> dict[str, Any]:
    subs = _subtables(font)
    return {
        "name": glyph.glyphname,
        "unicode": None if glyph.unicode < 0 else glyph.unicode,
        "altUnicodes": [{"unicode": u, "variationSelector": None if vs < 0 else vs} for u, vs, _ in (glyph.altuni or ())],
        "glyphClass": glyph.glyphclass,
        "comment": visible_comment(glyph),
        "ligCarets": [round(c) for c in (glyph.lcarets or ())],
        "posSubs": _pos_subs(glyph, subs),
        "usedBy": _used_by(font, glyph.glyphname),
        "subtables": [{"subtable": s, "lookup": lk, "kind": k} for s, (lk, k) in subs.items() if k != "pair"],
        "width": glyph.width,
    }


@command(
    "glyphInfo.get", "A glyph's details: extra Unicode values, GDEF glyph class, comment, OpenType substitutions and "
    "positionings, ligature carets, the glyphs that use it, and the subtables an entry can be added to",
    fontId=Param(str), name=Param(str),
)
def glyph_info_get(session: Session, fontId: str, name: str) -> dict[str, Any]:
    entry = session.get(fontId)
    return _info(entry.font, _glyph(entry, name))


def _check_alt(values: Any, font, primary: int) -> tuple:
    if not isinstance(values, list):
        raise EngineError("altUnicodes must be a list", "invalid_params")
    out = []
    for v in values:
        if isinstance(v, int) and not isinstance(v, bool):
            v = {"unicode": v}
        if not isinstance(v, dict) or not isinstance(v.get("unicode"), int):
            raise EngineError("each extra Unicode needs a unicode number", "invalid_params")
        u = _check_unicode(v["unicode"])
        vs = v.get("variationSelector")
        if vs is not None and not (isinstance(vs, int) and (0xFE00 <= vs <= 0xFE0F or 0xE0100 <= vs <= 0xE01EF)):
            raise EngineError(f"U+{u:04X}: a variation selector is U+FE00–FE0F or U+E0100–E01EF", "invalid_params")
        if u == primary and vs is None:
            raise EngineError(f"U+{u:04X} is already this glyph's main Unicode value", "invalid_params")
        item = (u, -1 if vs is None else vs, 0)
        if item in out:
            raise EngineError(f"U+{u:04X} is listed twice", "invalid_params")
        out.append(item)
    return tuple(out) or None


def _check_entries(values: Any, font, name: str) -> list[tuple]:
    if not isinstance(values, list):
        raise EngineError("posSubs must be a list", "invalid_params")
    subs = _subtables(font)
    out: list[tuple] = []
    for e in values:
        if not isinstance(e, dict) or not isinstance(e.get("subtable"), str):
            raise EngineError("each entry needs a subtable", "invalid_params")
        sub = e["subtable"]
        if sub not in subs:
            raise EngineError(f"there is no subtable '{sub}'", "invalid_params")
        kind = subs[sub][1]
        if kind == "pair":
            raise EngineError("kerning pairs are changed in the Kerning panel", "invalid_params")
        if kind == "position":
            value = e.get("value")
            if not (isinstance(value, list) and len(value) == 4 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value)):
                raise EngineError(f"'{sub}': a positioning needs four numbers (x, y, advance x, advance y)", "invalid_params")
            out.append((sub, "Position", *[round(v) for v in value]))
            continue
        glyphs = e.get("glyphs")
        if not (isinstance(glyphs, list) and glyphs and all(isinstance(g, str) for g in glyphs)):
            raise EngineError(f"'{sub}': list the glyphs", "invalid_params")
        missing = [g for g in glyphs if g not in font]
        if missing:
            raise EngineError(f"'{sub}': no glyph named {', '.join(missing)}", "unknown_glyph", {"glyph": missing[0]})
        if kind == "single":
            if len(glyphs) != 1:
                raise EngineError(f"'{sub}': a single substitution names one glyph", "invalid_params")
            out.append((sub, "Substitution", glyphs[0]))
        elif kind == "ligature":
            if len(glyphs) < 2:
                raise EngineError(f"'{sub}': a ligature is made of two glyphs or more", "invalid_params")
            out.append((sub, "Ligature", *glyphs))
        else:
            out.append((sub, "AltSubs" if kind == "alternate" else "MultSubs", *glyphs))
    if len({r[0] for r in out}) != len(out):
        raise EngineError("a glyph holds one entry per subtable", "invalid_params")
    return out


@command(
    "glyphInfo.set", "Change a glyph's extra Unicode values, GDEF class, comment, substitutions/positionings or "
    "ligature carets in one undo step. Leave out what stays. posSubs replaces every substitution and positioning of "
    "the glyph (kerning pairs are kept); each entry is {subtable, glyphs} or, for a positioning, {subtable, value: "
    "[x, y, advanceX, advanceY]}. The comment keeps the app's hidden guide and image data", mutates=True,
    fontId=Param(str), name=Param(str),
    altUnicodes=Param(list, False, "extra Unicode values: numbers or {unicode, variationSelector}"),
    glyphClass=Param(str, False, "automatic, noclass, baseglyph, baseligature, mark or component"),
    comment=Param(str, False, "the comment a person reads"),
    posSubs=Param(list, False, "every substitution and positioning of this glyph"),
    ligCarets=Param(list, False, "caret positions between the parts of a ligature, in font units"),
)
def glyph_info_set(session: Session, fontId: str, name: str, altUnicodes: list | None = None,
                   glyphClass: str | None = None, comment: str | None = None, posSubs: list | None = None,
                   ligCarets: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    glyph = _glyph(entry, name)
    if glyphClass is not None and glyphClass not in GLYPH_CLASSES:
        raise EngineError(f"glyphClass must be one of {', '.join(GLYPH_CLASSES)}", "invalid_params")
    alt = _check_alt(altUnicodes, font, glyph.unicode) if altUnicodes is not None else None
    entries = _check_entries(posSubs, font, name) if posSubs is not None else None
    if ligCarets is not None and not all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in ligCarets):
        raise EngineError("ligCarets must be numbers", "invalid_params")

    before = _state(glyph)
    if altUnicodes is not None:
        glyph.altuni = alt
    if glyphClass is not None:
        glyph.glyphclass = glyphClass
    if comment is not None:
        _set_visible_comment(glyph, comment)
    if ligCarets is not None:
        glyph.lcarets = tuple(sorted(round(c) for c in ligCarets))
    if entries is not None:
        _clear_possubs(glyph)
        for raw in entries:
            _add_raw(glyph, raw)
    after = _state(glyph)
    keys = ("altuni", "glyphclass", "comment", "lcarets", "possubs")
    changed = any(before[k] != after[k] for k in keys)
    if changed:
        _record(session, entry, f"Glyph info of {name}", [name],
                lambda: _put(font[name], before), lambda: _put(font[name], after))
        if before["possubs"] != after["possubs"]:
            session.emit("font.changed", fontId=entry.id, dirty=True, fields=["features"])
    return {**_info(font, glyph), "changed": changed, "history": entry.history()}
