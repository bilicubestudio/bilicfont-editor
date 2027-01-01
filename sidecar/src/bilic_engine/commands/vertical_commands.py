"""Metrics → Vertical metrics (M20.5): advances for vertical text and vertical kerning.

Vertical metrics are the vhea and vmtx tables: each glyph's vertical advance (the distance to the next glyph down a
column) and the line gap between columns. They are written only when the font has vertical metrics switched on, so
setting advances here switches them on.

Vertical kerning lives in GPOS pair lookups with the 'vkrn' feature, apart from the horizontal 'kern' lookups the
Kerning panel edits. It can be set pair by pair, by classes (a table of left and right glyph classes), or copied
from the horizontal kerning. FontForge's VKern from HKern copies it between the glyphs' vertical variants (their
'vert' or 'vrt2' substitutes); fonts without such variants can copy it between the same glyphs instead.

Every change is one undo step and is saved with the font and exported.
"""

from __future__ import annotations

from typing import Any, Callable

from .glyph_commands import _glyph
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session
from .spacing_commands import _kern_subtables

VKERN_LOOKUP = "vkern"
VKERN_FEATURE = (("vkrn", (("DFLT", ("dflt",)), ("kana", ("dflt",)), ("hani", ("dflt",)), ("latn", ("dflt",)))),)


def _record(session: Session, entry: OpenFont, label: str, glyphs: list[str], undo: Callable[[], None],
            redo: Callable[[], None]) -> None:
    entry.record(HistoryEntry(label, glyphs, undo, redo))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs, fields=["vertical"])


# -- vertical advances ----------------------------------------------------------------------

def _summary(font) -> dict[str, Any]:
    widths: dict[int, int] = {}
    for g in font.glyphs():
        widths[g.vwidth] = widths.get(g.vwidth, 0) + 1
    common = max(widths.items(), key=lambda kv: kv[1])[0] if widths else font.em
    return {"enabled": bool(font.hasvmetrics), "lineGap": font.vhea_linegap, "unitsPerEm": font.em,
            "commonAdvance": common, "distinctAdvances": len(widths)}


@command("vmetrics.get", "Vertical metrics: whether the font has them (vhea/vmtx), the line gap between columns, "
         "the most common vertical advance, and optionally the vertical advance of some glyphs",
         fontId=Param(str), names=Param(list, False, "glyphs whose vertical advance to return"))
def vmetrics_get(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    out = _summary(entry.font)
    if names:
        out["advances"] = {n: entry.font[n].vwidth for n in names if n in entry.font}
    return out


@command(
    "vmetrics.set",
    "Switch vertical metrics on or off and set the line gap between columns (vhea lineGap). One undo step",
    mutates=True, fontId=Param(str), enabled=Param(bool, False), lineGap=Param(int, False),
)
def vmetrics_set(session: Session, fontId: str, enabled: bool | None = None, lineGap: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if enabled is None and lineGap is None:
        raise EngineError("give enabled or lineGap", "invalid_params")
    if lineGap is not None and not 0 <= lineGap <= 10 * font.em:
        raise EngineError("lineGap is from 0 to ten times the em", "invalid_params")
    before = (bool(font.hasvmetrics), font.vhea_linegap)
    after = (before[0] if enabled is None else bool(enabled), before[1] if lineGap is None else lineGap)

    def put(state: tuple[bool, int]) -> Callable[[], None]:
        def run() -> None:
            entry.font.hasvmetrics, entry.font.vhea_linegap = state
        return run

    if after != before:
        put(after)()
        _record(session, entry, "Change vertical metrics", [], put(before), put(after))
    return {**_summary(font), "history": entry.history()}


@command(
    "vmetrics.setAdvance",
    "Set the vertical advance of glyphs (default every glyph): mode set (to value), add (value to each) or scale "
    "(each times value percent). Switches vertical metrics on; lineGap sets the vhea line gap in the same step. One "
    "undo step",
    mutates=True, fontId=Param(str), value=Param(float), mode=Param(str, False, "set, add or scale; default set"),
    names=Param(list, False, "glyph names; default every glyph"), lineGap=Param(int, False),
)
def vmetrics_set_advance(session: Session, fontId: str, value: float, mode: str = "set",
                         names: list | None = None, lineGap: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if mode not in ("set", "add", "scale"):
        raise EngineError("mode is set, add or scale", "invalid_params")
    if lineGap is not None and not 0 <= lineGap <= 10 * font.em:
        raise EngineError("lineGap is from 0 to ten times the em", "invalid_params")
    targets = [g.glyphname for g in font.glyphs()] if not names else [_glyph(entry, n).glyphname for n in names]
    before = {n: font[n].vwidth for n in targets}
    after = {}
    for n, w in before.items():
        new = value if mode == "set" else w + value if mode == "add" else w * value / 100
        new = int(round(new))
        if not 0 <= new <= 10 * font.em:
            raise EngineError(f"{n}: a vertical advance of {new} is out of range (0 to ten times the em)", "invalid_params")
        after[n] = new
    had = bool(font.hasvmetrics)
    gap_before = font.vhea_linegap
    gap_after = gap_before if lineGap is None else lineGap

    def put(widths: dict[str, int], on: bool, gap: int) -> Callable[[], None]:
        def run() -> None:
            for n, w in widths.items():
                if n in entry.font:
                    entry.font[n].vwidth = w
            entry.font.hasvmetrics = on
            entry.font.vhea_linegap = gap
        return run

    if after != before or not had or gap_after != gap_before:
        put(after, True, gap_after)()
        changed = [n for n in targets if after[n] != before[n]]
        label = f"Vertical advance of {targets[0]}" if len(targets) == 1 else f"Vertical advance of {len(targets)} glyphs"
        _record(session, entry, label, changed, put(before, had, gap_before), put(after, True, gap_after))
    return {**_summary(font), "changed": sum(1 for n in targets if after[n] != before[n]), "history": entry.history()}


# -- vertical kerning -----------------------------------------------------------------------

def _vlookups(font) -> list[str]:
    return [lk for lk in font.gpos_lookups
            if font.getLookupInfo(lk)[0] == "gpos_pair" and any(tag == "vkrn" for tag, _ in font.getLookupInfo(lk)[2])]


def _vsubtables(font) -> list[tuple[str, str, bool]]:
    """(lookup, subtable, is_class) of every vertical kerning subtable, in lookup order."""
    return [(lk, sub, bool(font.isKerningClass(sub))) for lk in _vlookups(font) for sub in font.getLookupSubtables(lk)]


def _vpairs(glyph, sub: str) -> dict[str, int]:
    return {e[2]: int(e[6]) for e in glyph.getPosSub(sub) if e[1] == "Pair"}


def _vstate(font) -> dict[str, Any]:
    """Every vertical kerning lookup with what it holds, and whether vertical metrics are on, to put back on undo."""
    state = []
    for lk in _vlookups(font):
        _kind, flags, features = font.getLookupInfo(lk)
        subs = []
        for sub in font.getLookupSubtables(lk):
            if font.isKerningClass(sub):
                subs.append({"name": sub, "classes": font.getKerningClass(sub)})
            else:
                pairs = {g.glyphname: p for g in font.glyphs() if (p := _vpairs(g, sub))}
                subs.append({"name": sub, "pairs": pairs})
        state.append({"name": lk, "flags": flags, "features": features, "subtables": subs})
    return {"on": bool(font.hasvmetrics), "lookups": state}


def _vrestore(font, state: dict[str, Any]) -> None:
    font.hasvmetrics = state["on"]
    for lk in _vlookups(font):
        font.removeLookup(lk)
    for look in state["lookups"]:
        _add_lookup(font, look["name"], look["flags"], look["features"])
        previous = None
        for sub in look["subtables"]:
            if "classes" in sub:
                firsts, seconds, offsets = sub["classes"]
                if previous:
                    font.addKerningClass(look["name"], sub["name"], firsts, seconds, offsets, previous)
                else:
                    font.addKerningClass(look["name"], sub["name"], firsts, seconds, offsets)
            else:
                if previous:
                    font.addLookupSubtable(look["name"], sub["name"], previous)
                else:
                    font.addLookupSubtable(look["name"], sub["name"])
                for left, pairs in sub["pairs"].items():
                    if left in font:
                        for right, v in pairs.items():
                            font[left].addPosSub(sub["name"], right, 0, 0, 0, v, 0, 0, 0, 0)
            previous = sub["name"]


def _add_lookup(font, name: str, flags=(), features=VKERN_FEATURE) -> None:
    gpos = list(font.gpos_lookups)
    if gpos:
        font.addLookup(name, "gpos_pair", flags, features, gpos[-1])
    else:
        font.addLookup(name, "gpos_pair", flags, features)


def _unique(font, base: str) -> str:
    taken = set(font.gpos_lookups) | set(font.gsub_lookups)
    taken |= {s for lk in list(font.gpos_lookups) + list(font.gsub_lookups) for s in font.getLookupSubtables(lk)}
    name, n = base, 1
    while name in taken:
        n += 1
        name = f"{base}-{n}"
    return name


def _pair_subtable(font) -> str:
    """The vertical pair subtable edits go to; made, with its lookup, when there is none."""
    for _lk, sub, is_class in _vsubtables(font):
        if not is_class:
            return sub
    lookups = _vlookups(font)
    lookup = lookups[0] if lookups else _unique(font, VKERN_LOOKUP)
    if not lookups:
        _add_lookup(font, lookup)
    sub = _unique(font, f"{lookup}-pairs")
    font.addLookupSubtable(lookup, sub)  # first in its lookup, so pairs win over class kerning
    return sub


def _vkern_listing(font, limit: int = 5000) -> dict[str, Any]:
    pairs, total = [], 0
    classes = []
    for _lk, sub, is_class in _vsubtables(font):
        if is_class:
            firsts, seconds, offsets = font.getKerningClass(sub)
            classes.append({"subtable": sub, "left": [list(c) if c else [] for c in firsts],
                            "right": [list(c) if c else [] for c in seconds], "offsets": list(offsets)})
            continue
        for g in font.glyphs():
            for right, v in _vpairs(g, sub).items():
                total += 1
                if len(pairs) < limit:
                    pairs.append({"top": g.glyphname, "bottom": right, "value": v, "subtable": sub})
    return {"pairs": pairs, "total": total, "truncated": total > len(pairs), "classes": classes,
            "lookups": _vlookups(font), "enabled": bool(font.hasvmetrics)}


@command("vkern.get", "Vertical kerning ('vkrn' lookups): pairs (top glyph, the glyph below it, value in font units; "
         "negative brings them closer) and class kerning tables", fontId=Param(str),
         limit=Param(int, False, "maximum pairs to return, default 5000"))
def vkern_get(session: Session, fontId: str, limit: int | None = None) -> dict[str, Any]:
    return _vkern_listing(session.get(fontId).font, limit or 5000)


def _change(session: Session, entry: OpenFont, label: str, glyphs: list[str], apply: Callable[[], None]) -> None:
    """Run apply as one undo step that puts every vertical kerning lookup back as it was."""
    font = entry.font
    before = _vstate(font)
    try:
        apply()
    except Exception:
        _vrestore(font, before)
        raise
    after = _vstate(font)
    if after != before:
        _record(session, entry, label, glyphs, lambda: _vrestore(entry.font, before), lambda: _vrestore(entry.font, after))


@command(
    "vkern.set", "Set the vertical kerning between a glyph and the one below it (0 removes the pair). One undo step",
    mutates=True, fontId=Param(str), top=Param(str), bottom=Param(str), value=Param(int),
)
def vkern_set(session: Session, fontId: str, top: str, bottom: str, value: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _glyph(entry, top)
    _glyph(entry, bottom)
    if abs(value) > 10 * font.em:
        raise EngineError("kerning value is out of range", "invalid_params")

    def apply() -> None:
        sub = next((s for _lk, s, c in _vsubtables(font) if not c and bottom in _vpairs(font[top], s)), None)
        if sub is None:
            if not value:
                return
            sub = _pair_subtable(font)
        pairs = _vpairs(font[top], sub)
        if value:
            pairs[bottom] = value
        else:
            pairs.pop(bottom, None)
        font[top].removePosSub(sub)
        for right, v in pairs.items():
            font[top].addPosSub(sub, right, 0, 0, 0, v, 0, 0, 0, 0)

    _change(session, entry, f"Vertical kern {top} {bottom}", [top], apply)
    return {**_vkern_listing(font), "history": entry.history()}


def _check_classes(entry: OpenFont, left: Any, right: Any, offsets: Any) -> tuple[tuple, tuple, tuple]:
    def classes(value: Any, side: str) -> list[list[str]]:
        if not isinstance(value, list) or not value or any(not isinstance(c, list) or not c for c in value):
            raise EngineError(f"{side} classes are a list of glyph-name lists, none empty", "invalid_params")
        seen: set[str] = set()
        for c in value:
            for n in c:
                _glyph(entry, n)
                if n in seen:
                    raise EngineError(f"{n} is in two {side} classes", "invalid_params")
                seen.add(n)
        return value

    lc, rc = classes(left, "top"), classes(right, "bottom")
    if not isinstance(offsets, list) or len(offsets) != len(lc) or any(not isinstance(r, list) or len(r) != len(rc) for r in offsets):
        raise EngineError(f"offsets are {len(lc)} rows of {len(rc)} values, one per top class and bottom class", "invalid_params")
    if any(isinstance(v, bool) or not isinstance(v, int) for r in offsets for v in r):
        raise EngineError("offsets are whole numbers", "invalid_params")
    # FontForge's class 0 holds every glyph in no class; its row and column stay 0.
    firsts = (None, *[tuple(c) for c in lc])
    seconds = (None, *[tuple(c) for c in rc])
    flat = [0] * (len(rc) + 1) + [v for r in offsets for v in (0, *r)]
    return firsts, seconds, tuple(flat)


@command(
    "vkern.setClasses",
    "Vertical kerning by classes: top classes and bottom classes (lists of glyph names) and offsets, one row per "
    "top class with one value per bottom class. Replaces the class table named subtable, or adds one. One undo step",
    mutates=True, fontId=Param(str), top=Param(list), bottom=Param(list), offsets=Param(list),
    subtable=Param(str, False, "the class table to replace; default a new one"),
)
def vkern_set_classes(session: Session, fontId: str, top: list, bottom: list, offsets: list,
                      subtable: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    firsts, seconds, flat = _check_classes(entry, top, bottom, offsets)
    existing = {s: lk for lk, s, c in _vsubtables(font) if c}
    if subtable is not None and subtable not in existing:
        raise EngineError(f"no vertical class kerning named {subtable}", "invalid_params")

    def apply() -> None:
        if subtable is not None:
            lookup = existing[subtable]
            subs = list(font.getLookupSubtables(lookup))
            at = subs.index(subtable)
            font.removeLookupSubtable(subtable)
            if at > 0:
                font.addKerningClass(lookup, subtable, firsts, seconds, flat, subs[at - 1])
            else:
                font.addKerningClass(lookup, subtable, firsts, seconds, flat)
            return
        lookups = _vlookups(font)
        lookup = lookups[0] if lookups else _unique(font, VKERN_LOOKUP)
        if not lookups:
            _add_lookup(font, lookup)
        subs = list(font.getLookupSubtables(lookup))
        name = _unique(font, f"{lookup}-classes")
        # After the pair subtables, so pairs stay exceptions to the classes.
        if subs:
            font.addKerningClass(lookup, name, firsts, seconds, flat, subs[-1])
        else:
            font.addKerningClass(lookup, name, firsts, seconds, flat)

    _change(session, entry, "Vertical kerning by classes", [], apply)
    return {**_vkern_listing(font), "history": entry.history()}


def _vert_variants(font) -> dict[str, str]:
    """glyph → its vertical variant, from single substitutions in 'vert' or 'vrt2' lookups."""
    out: dict[str, str] = {}
    for lk in font.gsub_lookups:
        kind, _flags, features = font.getLookupInfo(lk)
        if kind != "gsub_single" or not any(tag in ("vert", "vrt2") for tag, _ in features):
            continue
        for sub in font.getLookupSubtables(lk):
            for g in font.glyphs():
                if g.glyphname in out:
                    continue
                for e in g.getPosSub(sub):
                    if e[1] == "Substitution" and e[2] in font:
                        out[g.glyphname] = e[2]
    return out


@command(
    "vkern.fromHKern",
    "Replace the vertical kerning with a copy of the horizontal kerning (pairs and classes): between the glyphs' "
    "vertical variants ('vert'/'vrt2' substitutes, as FontForge does), or with same between the same glyphs. "
    "Switches vertical metrics on. One undo step",
    mutates=True, fontId=Param(str), mode=Param(str, False, "variants (default) or same"),
)
def vkern_from_hkern(session: Session, fontId: str, mode: str = "variants") -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if mode not in ("variants", "same"):
        raise EngineError("mode is variants or same", "invalid_params")
    variants = _vert_variants(font) if mode == "variants" else {g.glyphname: g.glyphname for g in font.glyphs()}
    if not variants:
        raise EngineError("no glyph has a vertical variant ('vert' or 'vrt2' substitution); copy between the same "
                          "glyphs instead", "no_variants")
    copied = {"pairs": 0, "classes": 0}

    def apply() -> None:
        for lk in _vlookups(font):
            font.removeLookup(lk)
        lookup = _unique(font, VKERN_LOOKUP)
        _add_lookup(font, lookup)
        pair_sub = _unique(font, f"{lookup}-pairs")
        font.addLookupSubtable(lookup, pair_sub)
        previous = pair_sub
        for sub, is_class in _kern_subtables(font):
            if is_class:
                firsts, seconds, offsets = font.getKerningClass(sub)
                ncols = len(seconds)
                keep_f = [i for i, c in enumerate(firsts) if i == 0 or any(n in variants for n in (c or ()))]
                keep_s = [j for j, c in enumerate(seconds) if j == 0 or any(n in variants for n in (c or ()))]
                if len(keep_f) < 2 or len(keep_s) < 2:
                    continue
                nf = tuple(None if i == 0 else tuple(variants[n] for n in firsts[i] if n in variants) for i in keep_f)
                ns = tuple(None if j == 0 else tuple(variants[n] for n in seconds[j] if n in variants) for j in keep_s)
                flat = tuple(0 if i == 0 or j == 0 else offsets[i * ncols + j] for i in keep_f for j in keep_s)
                name = _unique(font, f"{lookup}-classes")
                font.addKerningClass(lookup, name, nf, ns, flat, previous)
                previous = name
                copied["classes"] += 1
            else:
                for g in font.glyphs():
                    top = variants.get(g.glyphname)
                    if top is None:
                        continue
                    for e in g.getPosSub(sub):
                        if e[1] == "Pair" and e[2] in variants and int(e[5]):
                            font[top].addPosSub(pair_sub, variants[e[2]], 0, 0, 0, int(e[5]), 0, 0, 0, 0)
                            copied["pairs"] += 1
        font.hasvmetrics = True

    _change(session, entry, "Vertical kerning from horizontal", [], apply)
    return {**_vkern_listing(font), "copied": copied, "history": entry.history()}


@command("vkern.removeAll", "Remove all vertical kerning (every 'vkrn' lookup). One undo step",
         mutates=True, fontId=Param(str))
def vkern_remove_all(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font

    def apply() -> None:
        for lk in _vlookups(font):
            font.removeLookup(lk)

    _change(session, entry, "Remove vertical kerning", [], apply)
    return {**_vkern_listing(font), "history": entry.history()}
