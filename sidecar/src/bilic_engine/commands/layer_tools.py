"""Layer tools (M18.6): copy one layer to another, clear a layer (Clear background) and compare two layers, for many
glyphs at once. FontForge's Edit → Copy layer to layer, Edit → Clear background and Element → Compare layers."""

from __future__ import annotations

import math
from typing import Any

from .glyph_commands import _check_layer, _commit, _glyph, _restore, _snapshot, _write
from .registry import EngineError, Param, command
from .session import Session


def _names(entry, glyphs: list | None) -> list[str]:
    names = list(dict.fromkeys(glyphs)) if glyphs else [g.glyphname for g in entry.font.glyphs()]
    for n in names:
        _glyph(entry, n)
    return names


def _change(session: Session, entry, layer: str, names: list[str], make, label: str) -> list[str]:
    """Give each glyph's layer the contours make(name, current) returns; one undo step for all that change."""
    font = entry.font
    befores: dict[str, dict] = {}
    for n in names:
        snap = _snapshot(font[n], layer)
        new = make(n, snap["contours"])
        if new != snap["contours"]:
            befores[n] = snap
            _write(session, entry, n, layer, new)
    if befores:
        afters = {n: _snapshot(font[n], layer) for n in befores}
        changed = list(befores)

        def put(states: dict[str, dict]):
            return lambda: [_restore(session, entry, n, s) for n, s in states.items() if n in font]

        _commit(session, entry, label + (f" in {changed[0]}" if len(changed) == 1 else f" in {len(changed)} glyphs"),
                changed, put(befores), put(afters))
    return list(befores)


@command(
    "glyphs.copyLayer",
    "Copy the outline of one layer to another (FontForge's Copy layer to layer), e.g. Fore to Back to keep the "
    "drawing before changing it. mode: replace (default) or add (keep what the target layer has and add to it). "
    "Cubic outlines become quadratic on a quadratic layer and the other way round. glyphs: default every glyph "
    "that has an outline in the source layer. One undo step",
    mutates=True,
    fontId=Param(str), source=Param(str), target=Param(str), glyphs=Param(list, False),
    mode=Param(str, False, "replace or add"),
)
def glyphs_copy_layer(session: Session, fontId: str, source: str, target: str, glyphs: list | None = None,
                      mode: str = "replace") -> dict[str, Any]:
    if mode not in ("replace", "add"):
        raise EngineError("mode must be replace or add", "invalid_params")
    entry = session.get(fontId)
    font = entry.font
    source = _check_layer(font, source)
    target = _check_layer(font, target)
    if source == target:
        raise EngineError("pick two different layers", "invalid_params")
    names = _names(entry, glyphs)
    if not glyphs:  # all glyphs: only those with something to copy
        names = [n for n in names if len(font[n].layers[source])]
    src = {n: _snapshot(font[n], source)["contours"] for n in names}
    changed = _change(session, entry, target, names,
                      lambda n, cur: src[n] if mode == "replace" else cur + src[n], f"Copy {source} to {target}")
    return {"changed": changed, "history": entry.history()}


@command(
    "glyphs.clearLayer",
    "Remove the outline from one layer of many glyphs (FontForge's Clear background when the layer is Back). "
    "glyphs: default every glyph. One undo step",
    mutates=True,
    fontId=Param(str), layer=Param(str, False, "default Back"), glyphs=Param(list, False),
)
def glyphs_clear_layer(session: Session, fontId: str, layer: str | None = None,
                       glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or "Back")
    names = _names(entry, glyphs)
    changed = _change(session, entry, layer, names, lambda n, cur: [], f"Clear {layer}")
    return {"changed": changed, "history": entry.history()}


def _points(contours: list[dict]) -> list[list[tuple[float, float, bool]]]:
    return [[(p["x"], p["y"], "type" in p) for p in c["points"]] for c in contours]


def compare(a: list[dict], b: list[dict], tolerance: float) -> str | None:
    """None when the two outlines match within tolerance; otherwise how they differ, in words."""
    if len(a) != len(b):
        return f"{len(a)} contours against {len(b)}"
    pa, pb = _points(a), _points(b)
    worst = 0.0
    for i, (ca, cb) in enumerate(zip(pa, pb)):
        if len(ca) != len(cb) or [p[2] for p in ca] != [p[2] for p in cb]:
            return f"contour {i + 1} has other points ({len(ca)} against {len(cb)})"
        if a[i].get("closed") != b[i].get("closed"):
            return f"contour {i + 1} is open in one layer only"
        worst = max([worst] + [math.hypot(p[0] - q[0], p[1] - q[1]) for p, q in zip(ca, cb)])
    if worst > tolerance:
        return f"points moved up to {round(worst, 2):g} units"
    return None


@command(
    "glyphs.compareLayers",
    "Compare the outlines of two layers (FontForge's Compare layers): which glyphs differ and how (number of "
    "contours, points, or how far points moved, beyond tolerance font units). Glyphs empty in both are left out. "
    "glyphs: default every glyph. Changes nothing",
    fontId=Param(str), a=Param(str), b=Param(str), glyphs=Param(list, False),
    tolerance=Param((int, float), False, "font units, default 0"),
)
def glyphs_compare_layers(session: Session, fontId: str, a: str, b: str, glyphs: list | None = None,
                          tolerance: float = 0) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    a = _check_layer(font, a)
    b = _check_layer(font, b)
    if a == b:
        raise EngineError("pick two different layers", "invalid_params")
    if tolerance < 0:
        raise EngineError("tolerance must be 0 or more", "invalid_params")
    differ, same, compared = [], 0, 0
    for n in _names(entry, glyphs):
        ca, cb = _snapshot(font[n], a)["contours"], _snapshot(font[n], b)["contours"]
        if not ca and not cb:
            continue
        compared += 1
        why = "empty in " + b if not cb else "empty in " + a if not ca else compare(ca, cb, tolerance)
        if why:
            differ.append({"glyph": n, "why": why})
        else:
            same += 1
    return {"differ": differ, "same": same, "compared": compared}
