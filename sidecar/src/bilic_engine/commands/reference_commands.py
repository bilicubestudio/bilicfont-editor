"""References between glyphs (M18.1): paste glyphs as components, make a glyph the same as another (its Unicode value
moves to that glyph), list who depends on a glyph, and build duplicate glyphs (Ω Ohm from Ω Omega, µ micro from μ mu)
as components."""

from __future__ import annotations

import unicodedata
from typing import Any

from .component_commands import _apply as _apply_parts, _state as _parts_state, _uses
from .glyph_commands import DEFAULT_LAYER, _glyph
from .glyph_manage_commands import _new_glyph, _rebuild, _record, _whole
from .glyphinfo_commands import _used_by
from .registry import EngineError, Param, command
from .session import Session

IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def _names(entry, names: Any, what: str) -> list[str]:
    if not isinstance(names, list) or not names or not all(isinstance(n, str) for n in names):
        raise EngineError(f"{what} must be a list of glyph names", "invalid_params")
    out = list(dict.fromkeys(names))
    for n in out:
        _glyph(entry, n)
    return out


def _empty(glyph) -> bool:
    return glyph.layers[DEFAULT_LAYER].isEmpty() and not glyph.references


def _state(glyph) -> dict[str, Any]:
    return {**_parts_state(glyph), "width": glyph.width}


def _putter(session: Session, entry, states: dict[str, dict]):
    def run() -> None:
        for n, st in states.items():
            if n in entry.font:
                _apply_parts(session, entry, n, st)
                entry.font[n].width = st["width"]
    return run


@command(
    "glyph.pasteReference",
    "Paste glyphs as components (FontForge's Copy reference, then Paste). With one source, every target gets a "
    "component of it; with as many sources as targets, they pair up in order. replace (default true) clears the "
    "targets' outlines and components first and takes the source's width; otherwise the component is added. Refuses "
    "a glyph made part of itself. One undo step",
    mutates=True,
    fontId=Param(str), sources=Param(list, True, "the copied glyphs"), targets=Param(list, True, "glyphs to paste into"),
    replace=Param(bool, False, "default true"),
)
def glyph_paste_reference(session: Session, fontId: str, sources: list, targets: list, replace: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    src = _names(entry, sources, "sources")
    dst = _names(entry, targets, "targets")
    if len(src) != 1 and len(src) != len(dst):
        raise EngineError(f"copied {len(src)} glyphs for {len(dst)} targets: copy one glyph, or as many as you paste into",
                          "count_mismatch")
    pairs = [(t, src[0] if len(src) == 1 else src[i]) for i, t in enumerate(dst)]
    for t, s in pairs:
        if _uses(font, s, t):
            raise EngineError(f"{t} cannot be a component of itself (through {s})", "cyclic_component")
    before = {t: _state(font[t]) for t in dst}
    for t, s in pairs:
        g = font[t]
        if replace:
            g.layers[DEFAULT_LAYER] = _blank(session, bool(g.layers[DEFAULT_LAYER].is_quadratic))
            g.references = ()
            g.width = font[s].width
        g.addReference(s, IDENTITY)
    after = {t: _state(font[t]) for t in dst}
    label = f"Paste {src[0]} as component" if len(src) == 1 else f"Paste {len(src)} components"
    _record(session, entry, label, dst, _putter(session, entry, before), _putter(session, entry, after))
    return {"pasted": [{"glyph": t, "component": s} for t, s in pairs], "history": entry.history()}


def _blank(session: Session, quadratic: bool):
    layer = session.fontforge.layer()
    layer.is_quadratic = quadratic
    return layer


@command(
    "glyph.sameAs",
    "Same glyph as: the targets' Unicode values become extra Unicode values of source, and the targets, which must "
    "be empty (no outline or components), are removed; the source then shows for those characters too. One undo step",
    mutates=True,
    fontId=Param(str), source=Param(str), targets=Param(list, True, "empty glyphs whose characters source takes over"),
)
def glyph_same_as(session: Session, fontId: str, source: str, targets: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _glyph(entry, source)
    dst = [n for n in _names(entry, targets, "targets") if n != source]
    if not dst:
        raise EngineError("pick glyphs other than the copied one", "invalid_params")
    full = [n for n in dst if not _empty(font[n])]
    if full:
        raise EngineError(f"{', '.join(full[:5])} {'has' if len(full) == 1 else 'have'} an outline; only empty glyphs "
                          "can become the same as another", "not_empty", {"glyphs": full})
    users = {n: [u["glyph"] for u in _used_by(font, n)] for n in dst}
    used = {n: u for n, u in users.items() if u}
    if used:
        n, u = next(iter(used.items()))
        raise EngineError(f"{n} is used by {', '.join(u[:5])}", "glyph_in_use", {"usedBy": used})
    codes = [(n, font[n].unicode) for n in dst]
    wholes = [_whole(font, n) for n in dst]
    alt_before = font[source].altuni
    have = {a[0] for a in (alt_before or ())} | {font[source].unicode}
    alt_after = tuple(alt_before or ()) + tuple((u, -1, 0) for _, u in codes if u >= 0 and u not in have)

    def apply() -> None:
        for n in dst:
            if n in font:
                font.removeGlyph(n)
        font[source].altuni = alt_after or None

    def undo() -> None:
        font[source].altuni = alt_before
        for w in wholes:
            if w["name"] not in font:
                _rebuild(session, entry, w)

    apply()
    label = f"Same glyph as {source}"
    _record(session, entry, label, [source, *dst], undo, apply)
    return {"source": source, "removed": dst, "unicodes": [u for _, u in codes if u >= 0], "history": entry.history()}


def _dependents(font, name: str) -> dict[str, list]:
    """Glyphs that use `name` as a component (directly, or through another component), and substitutions naming it."""
    direct: dict[str, set[str]] = {}
    for g in font.glyphs():
        for ref, *_ in g.references:
            direct.setdefault(ref, set()).add(g.glyphname)
    seen: dict[str, str] = {}
    todo = [(u, name) for u in sorted(direct.get(name, ()))]
    while todo:
        user, via = todo.pop(0)
        if user in seen or user == name:
            continue
        seen[user] = via
        todo.extend((u, user) for u in sorted(direct.get(user, ())))
    comps = [{"glyph": u, "via": None if v == name else v} for u, v in seen.items()]
    subs = [u for u in _used_by(font, name) if u["how"] != "component"]
    return {"components": comps, "substitutions": subs}


@command(
    "glyph.dependents",
    "Show dependents: glyphs that use this glyph as a component, directly or through another component (via names "
    "the component in between), and substitutions and ligatures that name it",
    fontId=Param(str), name=Param(str),
)
def glyph_dependents(session: Session, fontId: str, name: str) -> dict[str, Any]:
    entry = session.get(fontId)
    _glyph(entry, name)
    return {"name": name, **_dependents(entry.font, name)}


def duplicate_source(code: int) -> int | None:
    """The character a duplicate stands for: a canonical singleton (Ω Ohm → Ω Omega, K Kelvin → K), or µ micro → μ."""
    try:
        d = unicodedata.decomposition(chr(code))
    except ValueError:
        return None
    if code in EXTRA_DUPLICATES:
        return EXTRA_DUPLICATES[code]
    # Only canonical singletons: compatibility ones (roman numerals, wide spaces, letterlike symbols) are drawn apart.
    parts = d.split()
    if len(parts) != 1 or parts[0].startswith("<"):
        return None
    return int(parts[0], 16)


# The micro sign is a compatibility decomposition, but fonts draw it as the Greek mu.
EXTRA_DUPLICATES = {0x00B5: 0x03BC}


DUPLICATE_RANGES = [(0x00A0, 0x00FF), (0x0340, 0x03FF), (0x1F00, 0x1FFF), (0x2000, 0x218F), (0xF900, 0xFAFF)]


@command(
    "glyph.buildDuplicates",
    "Build duplicate glyphs: characters Unicode defines as the same as another (Ohm sign as Greek Omega, Kelvin sign "
    "as K, Angstrom sign as Aring, micro sign as Greek mu, Greek question mark as semicolon) get a glyph made of one "
    "component of it. names: build these (empty glyphs with a Unicode value); without names, every duplicate the "
    "font lacks whose original it has is added. Glyphs with an outline are skipped. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, False, "glyphs to build"),
)
def glyph_build_duplicates(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    by_code = {g.unicode: g.glyphname for g in font.glyphs() if g.unicode >= 0}
    # Extra Unicode values count as present too (Arial maps U+037E to semicolon that way).
    mapped = set(by_code) | {a[0] for g in font.glyphs() for a in (g.altuni or ())}
    plan: list[tuple[str, int, str, bool]] = []  # (glyph, code, source glyph, created)
    skipped: list[dict[str, str]] = []
    if names:
        for n in _names(entry, names, "names"):
            g = font[n]
            src = duplicate_source(g.unicode) if g.unicode >= 0 else None
            if src is None:
                skipped.append({"glyph": n, "why": "not a duplicate character"})
            elif src not in by_code:
                skipped.append({"glyph": n, "why": f"the font has no U+{src:04X}"})
            elif not _empty(g):
                skipped.append({"glyph": n, "why": "has an outline"})
            else:
                plan.append((n, g.unicode, by_code[src], False))
    else:
        for lo, hi in DUPLICATE_RANGES:
            for code in range(lo, hi + 1):
                src = duplicate_source(code)
                if src is None or code in mapped or src not in by_code:
                    continue
                name = f"uni{code:04X}"
                if name in font:
                    continue
                plan.append((name, code, by_code[src], True))
    if not plan:
        return {"built": [], "skipped": skipped, "history": entry.history()}
    before = {n: _state(font[n]) for n, _, _, created in plan if not created}

    def apply() -> None:
        for n, code, src, created in plan:
            g = _new_glyph(font, n, code, font[src].width) if created else font[n]
            g.references = ()
            g.addReference(src, IDENTITY)
            g.width = font[src].width

    def undo() -> None:
        for n, _, _, created in plan:
            if created and n in font:
                font.removeGlyph(n)
        _putter(session, entry, before)()

    apply()
    label = f"Build duplicate {plan[0][0]}" if len(plan) == 1 else f"Build {len(plan)} duplicates"
    _record(session, entry, label, [p[0] for p in plan], undo, apply)
    return {"built": [{"glyph": n, "unicode": c, "component": s} for n, c, s, _ in plan], "skipped": skipped,
            "history": entry.history()}
