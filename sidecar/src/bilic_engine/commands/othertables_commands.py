"""Element → Other info (M20.4): the MATH table (constants and each glyph's italic correction, top accent, extended
shape, size variants, assembly parts and math kerning), BASE (baseline positions per script) and JSTF (justification:
extender glyphs and the lookups to turn on or off to shrink or stretch a line). Each Save is one undo step; all three
are saved with the font and written into exported OpenType fonts.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from typing import Any

from .. import jstf
from ..model import save_copy
from .glyph_commands import _glyph
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

UNSET = 32767  # FontForge's "no italic correction / top accent"
KERN_CORNERS = ("topRight", "topLeft", "bottomRight", "bottomLeft")
PERCENT = {"ScriptPercentScaleDown", "ScriptScriptPercentScaleDown", "RadicalDegreeBottomRaisePercent"}
BASELINE_TAGS = ("hang", "icfb", "icft", "ideo", "idtp", "math", "romn")


def _constants(font) -> list[str]:
    m = font.math
    return sorted(n for n in dir(m) if not n.startswith("_") and not n.endswith("DeviceTable")
                  and n not in ("clear", "exists") and isinstance(getattr(m, n), int))


def _record(session: Session, entry: OpenFont, label: str, undo, redo, glyphs: list[str] | None = None,
            fields: list[str] | None = None) -> None:
    entry.record(HistoryEntry(label, glyphs or [], undo, redo))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs or [], fields=fields or [])


# -- MATH -----------------------------------------------------------------------------------

def _parts(value) -> list[dict[str, Any]]:
    return [{"glyph": p[0], "extender": bool(p[1]), "start": p[2], "end": p[3], "advance": p[4]} for p in value or ()]


def _variants(value) -> list[str]:
    return value.split() if value else []


def _glyph_math(g) -> dict[str, Any]:
    kern = {c: [list(p) for p in (getattr(g.mathKern, c) or ())] for c in KERN_CORNERS}
    return {
        "name": g.glyphname,
        "italicCorrection": None if g.italicCorrection == UNSET else g.italicCorrection,
        "topAccent": None if g.topaccent == UNSET else g.topaccent,
        "extendedShape": bool(g.isExtendedShape),
        "verticalVariants": _variants(g.verticalVariants),
        "horizontalVariants": _variants(g.horizontalVariants),
        "verticalParts": _parts(g.verticalComponents),
        "horizontalParts": _parts(g.horizontalComponents),
        "verticalPartsItalic": g.verticalComponentItalicCorrection or 0,
        "horizontalPartsItalic": g.horizontalComponentItalicCorrection or 0,
        "kern": {c: v for c, v in kern.items() if v},
    }


def _has_math(info: dict[str, Any]) -> bool:
    return any((info["italicCorrection"] is not None, info["topAccent"] is not None, info["extendedShape"],
                info["verticalVariants"], info["horizontalVariants"], info["verticalParts"],
                info["horizontalParts"], info["kern"]))


def _glyph_state(g) -> tuple:
    return (g.italicCorrection, g.topaccent, bool(g.isExtendedShape), g.verticalVariants, g.horizontalVariants,
            g.verticalComponents, g.horizontalComponents, g.verticalComponentItalicCorrection,
            g.horizontalComponentItalicCorrection, tuple(getattr(g.mathKern, c) for c in KERN_CORNERS))


def _put_glyph_state(g, st: tuple) -> None:
    (g.italicCorrection, g.topaccent, g.isExtendedShape, g.verticalVariants, g.horizontalVariants,
     g.verticalComponents, g.horizontalComponents, g.verticalComponentItalicCorrection,
     g.horizontalComponentItalicCorrection) = st[:9]
    for c, v in zip(KERN_CORNERS, st[9]):
        setattr(g.mathKern, c, v if v else None)


@command("math.get", "The MATH table: whether the font has one, its constants, and every glyph with math data "
         "(italic correction, top accent position, extended shape, size variants, assembly parts, math kerning)",
         fontId=Param(str))
def math_get(session: Session, fontId: str) -> dict[str, Any]:
    font = session.get(fontId).font
    m = font.math
    glyphs = [info for info in (_glyph_math(g) for g in font.glyphs()) if _has_math(info)]
    return {"exists": bool(m.exists()), "constants": {n: getattr(m, n) for n in _constants(font)},
            "percent": sorted(PERCENT), "glyphs": glyphs}


# How each glyph field is called in messages, in the words the dialog uses.
LABELS = {"italicCorrection": "italic correction", "topAccent": "top accent", "verticalVariants": "taller variants",
          "horizontalVariants": "wider variants", "verticalParts": "parts (bottom up)",
          "horizontalParts": "parts (left to right)"}


def _check_parts(name: str, key: str, parts: Any, glyphs: set[str]) -> tuple:
    key = LABELS.get(key, key)
    if not isinstance(parts, list):
        raise EngineError(f"{name}: {key} is a list of parts", "invalid_params")
    out = []
    for p in parts:
        if not isinstance(p, dict) or p.get("glyph") not in glyphs:
            raise EngineError(f"{name}: each of {key} names a glyph of the font", "invalid_params")
        nums = [p.get(k, 0) for k in ("start", "end", "advance")]
        if any(isinstance(v, bool) or not isinstance(v, int) for v in nums):
            raise EngineError(f"{name}: {key} start, end and advance are whole numbers", "invalid_params")
        out.append((p["glyph"], bool(p.get("extender")), *nums))
    return tuple(out)


def _apply_glyph(g, spec: dict[str, Any], glyphs: set[str]) -> None:
    name = g.glyphname
    for key, attr in (("italicCorrection", "italicCorrection"), ("topAccent", "topaccent")):
        if key in spec:
            v = spec[key]
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not -32767 <= v < UNSET):
                raise EngineError(f"{name}: {LABELS[key]} is a whole number or null", "invalid_params")
            setattr(g, attr, UNSET if v is None else v)
    if "extendedShape" in spec:
        g.isExtendedShape = bool(spec["extendedShape"])
    for key, attr in (("verticalVariants", "verticalVariants"), ("horizontalVariants", "horizontalVariants")):
        if key in spec:
            names = spec[key] or []
            unknown = [n for n in names if n not in glyphs]
            if unknown:
                raise EngineError(f"{name}: no glyph named {unknown[0]} among the {LABELS[key]}", "invalid_params")
            setattr(g, attr, " ".join(names) if names else None)
    for key, attr in (("verticalParts", "verticalComponents"), ("horizontalParts", "horizontalComponents")):
        if key in spec:
            parts = _check_parts(name, key, spec[key] or [], glyphs)
            setattr(g, attr, parts if parts else None)
    for key, attr in (("verticalPartsItalic", "verticalComponentItalicCorrection"),
                      ("horizontalPartsItalic", "horizontalComponentItalicCorrection")):
        if key in spec:
            setattr(g, attr, int(spec[key] or 0))
    if "kern" in spec:
        kern = spec["kern"] or {}
        for c in KERN_CORNERS:
            pairs = kern.get(c) or []
            if any(not isinstance(p, list) or len(p) != 2 or any(isinstance(v, bool) or not isinstance(v, int) for v in p)
                   for p in pairs):
                raise EngineError(f"{name}: math kerning at {c} is a list of [kern, height] pairs", "invalid_params")
            setattr(g.mathKern, c, tuple(tuple(p) for p in pairs) if pairs else None)


@command(
    "math.set",
    "Change the MATH table: constants (some of the names math.get lists, whole numbers) and glyphs, each "
    "{name, and any of italicCorrection, topAccent (null removes), extendedShape, verticalVariants, horizontalVariants "
    "(glyph names, smallest first), verticalParts, horizontalParts ([{glyph, extender, start, end, advance}], bottom or "
    "left first), verticalPartsItalic, horizontalPartsItalic, kern {topRight|topLeft|bottomRight|bottomLeft: "
    "[[kern, height], ...]}}. Only what is given changes; one undo step",
    mutates=True, fontId=Param(str), constants=Param(dict, False), glyphs=Param(list, False),
)
def math_set(session: Session, fontId: str, constants: dict | None = None, glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    known = set(_constants(font))
    for k, v in (constants or {}).items():
        if k not in known:
            raise EngineError(f"no MATH constant named {k}", "invalid_params")
        if isinstance(v, bool) or not isinstance(v, int) or not -32768 <= v <= 32767:
            raise EngineError(f"{k} is a whole number from -32768 to 32767", "invalid_params")
    specs = glyphs or []
    if not constants and not specs:
        raise EngineError("give constants or glyphs", "invalid_params")
    names_in_font = {g.glyphname for g in font.glyphs()}
    for spec in specs:
        if not isinstance(spec, dict) or "name" not in spec:
            raise EngineError("each glyph is {name, ...}", "invalid_params")
        _glyph(entry, spec["name"])
    m = font.math
    had = bool(m.exists())
    before_c = {k: getattr(m, k) for k in (constants or {})}
    before_g = {s["name"]: _glyph_state(font[s["name"]]) for s in specs}
    try:
        for k, v in (constants or {}).items():
            setattr(m, k, v)
        for spec in specs:
            _apply_glyph(font[spec["name"]], spec, names_in_font)
    except EngineError:
        for k, v in before_c.items():
            setattr(m, k, v)
        for n, st in before_g.items():
            _put_glyph_state(font[n], st)
        raise
    after_c = {k: getattr(m, k) for k in before_c}
    after_g = {n: _glyph_state(font[n]) for n in before_g}

    def put(cs: dict, gs: dict, exists: bool | None = None):
        def run() -> None:
            for k, v in cs.items():
                setattr(entry.font.math, k, v)
            for n, st in gs.items():
                if n in entry.font:
                    _put_glyph_state(entry.font[n], st)
            if exists is False:
                entry.font.math.clear()
        return run

    if before_c != after_c or before_g != after_g:
        _record(session, entry, "Change MATH info", put(before_c, before_g, None if had else False),
                put(after_c, after_g), list(before_g), ["math"])
    return {**math_get(session, fontId), "history": entry.history()}


# -- BASE -----------------------------------------------------------------------------------

def _base_out(value) -> dict[str, Any] | None:
    if not value:
        return None
    tags, scripts = value
    return {"tags": list(tags), "scripts": [
        {"script": s[0], "default": s[1], "positions": dict(zip(tags, s[2])) if s[2] else {}, "langs": s[3]}
        for s in scripts]}


def _base_in(value: dict[str, Any] | None, which: str) -> tuple | None:
    if value is None:
        return None
    tags = value.get("tags") or []
    if not isinstance(tags, list) or not tags or len(set(tags)) != len(tags) or \
            any(not isinstance(t, str) or len(t) > 4 or not t.isascii() or not t for t in tags):
        raise EngineError(f"{which}: tags are baseline tags such as {', '.join(BASELINE_TAGS)}", "invalid_params")
    scripts = []
    seen = set()
    for s in value.get("scripts") or []:
        script = s.get("script")
        if not isinstance(script, str) or not 1 <= len(script) <= 4 or script in seen:
            raise EngineError(f"{which}: each script has its own tag of 1 to 4 letters", "invalid_params")
        seen.add(script)
        default = s.get("default")
        if default not in tags:
            raise EngineError(f"{which} {script}: the default baseline is one of the tags", "invalid_params")
        pos = s.get("positions") or {}
        values = []
        for t in tags:
            v = pos.get(t, 0)
            if isinstance(v, bool) or not isinstance(v, int):
                raise EngineError(f"{which} {script}: positions are whole numbers", "invalid_params")
            values.append(v)
        langs = s.get("langs") or ()
        scripts.append((script, default, tuple(values), tuple(tuple(x) if isinstance(x, list) else x for x in langs)))
    return (tuple(tags), tuple(scripts)) if scripts else None


@command("base.get", "The BASE table: for horizontal and vertical text, the baseline tags and, per script, the "
         "default baseline and where each baseline sits (font units); null where there is none", fontId=Param(str))
def base_get(session: Session, fontId: str) -> dict[str, Any]:
    font = session.get(fontId).font
    return {"horizontal": _base_out(font.horizontalBaseline), "vertical": _base_out(font.verticalBaseline),
            "knownTags": list(BASELINE_TAGS)}


@command(
    "base.set",
    "Set the BASE table for horizontal and/or vertical text: {tags: [baseline tags], scripts: [{script, default, "
    "positions: {tag: font units}}]}; null removes it. One undo step",
    mutates=True, fontId=Param(str), horizontal=Param(dict, False, "null removes it"),
    vertical=Param(dict, False, "null removes it"), remove=Param(list, False, "some of horizontal, vertical"),
)
def base_set(session: Session, fontId: str, horizontal: dict | None = None, vertical: dict | None = None,
             remove: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    remove = remove or []
    if any(r not in ("horizontal", "vertical") for r in remove):
        raise EngineError("remove is some of horizontal, vertical", "invalid_params")
    change: dict[str, Any] = {}
    if horizontal is not None:
        change["horizontalBaseline"] = _base_in(horizontal, "horizontal")
    if vertical is not None:
        change["verticalBaseline"] = _base_in(vertical, "vertical")
    for r in remove:
        change[f"{r}Baseline"] = None
    if not change:
        raise EngineError("give horizontal, vertical or remove", "invalid_params")
    before = {k: getattr(font, k) for k in change}
    for k, v in change.items():
        setattr(font, k, v)
    after = {k: getattr(font, k) for k in change}

    def put(vals: dict):
        def run() -> None:
            for k, v in vals.items():
                setattr(entry.font, k, v)
        return run

    if before != after:
        _record(session, entry, "Change baselines", put(before), put(after), fields=["base"])
    return {**base_get(session, fontId), "history": entry.history()}


# -- JSTF -----------------------------------------------------------------------------------

def jstf_of(entry: OpenFont) -> dict[str, Any]:
    """The justification settings: the project's once set here, else what the font's own .sfd holds."""
    if "jstf" in entry.project:
        return entry.project["jstf"]
    folder = tempfile.mkdtemp(prefix="bilic-jstf-")
    try:
        path = os.path.join(folder, "font.sfd")
        save_copy(entry.font, path)
        with open(path, encoding="utf-8", errors="replace") as f:
            return jstf.parse(f.read())
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _lookups(font) -> list[str]:
    return list(font.gsub_lookups) + list(font.gpos_lookups)


@command("jstf.get", "The JSTF table (justification): per script, the extender glyphs (such as kashida) and, per "
         "language, priority levels naming the GSUB/GPOS lookups to enable or disable to shrink or extend a line; "
         "also the font's lookups to choose from", fontId=Param(str))
def jstf_get(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    return {**jstf_of(entry), "lookups": _lookups(entry.font)}


@command(
    "jstf.set",
    "Set the JSTF table: scripts [{script, extenders: [glyph names], langs: [{lang (dflt for the default), "
    "priorities: [{enableShrink, disableShrink, maxShrink, enableExtend, disableExtend, maxExtend: [lookup names]}]}]}]"
    "; an empty list removes the table. One undo step",
    mutates=True, fontId=Param(str), scripts=Param(list),
)
def jstf_set(session: Session, fontId: str, scripts: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    try:
        new = jstf.check({"scripts": scripts}, set(_lookups(font)), {g.glyphname for g in font.glyphs()})
    except ValueError as exc:
        raise EngineError(str(exc), "invalid_params") from exc
    had = "jstf" in entry.project
    before = jstf_of(entry)

    def put(value: dict | None):
        def run() -> None:
            if value is None:
                entry.project.pop("jstf", None)
            else:
                entry.project["jstf"] = value
        return run

    if new != before:
        put(new)()
        _record(session, entry, "Change justification", put(before if had else None), put(new), fields=["jstf"])
    return {**jstf_get(session, fontId), "history": entry.history()}
