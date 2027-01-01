"""Order and direction of contours (M18.3): bring contours to the front or back of the list, turn them clockwise or
counter-clockwise, and the canonical forms FontForge gives: every closed contour starts at its leftmost point (the
lowest of those, on a tie), and the contours go from left to right. The glyph editor applies the same rules."""

from __future__ import annotations

from typing import Any

from ..model import contour_to_dict, contours_to_layer
from .glyph_commands import (
    DEFAULT_LAYER,
    _check_layer,
    _commit,
    _glyph,
    _glyph_payload,
    _restore,
    _snapshot,
    _write,
)
from .registry import EngineError, Param, command
from .session import Session

ORDERS = ("first", "earlier", "later", "last")


def _on(p: dict) -> bool:
    return p.get("type") in ("move", "line", "curve", "qcurve")


def reorder(n: int, picked: set[int], to: str) -> list[int]:
    """The new order of n contours (old indices) when the picked ones move to the front or back, or one step."""
    order = list(range(n))
    if to == "first":
        return [i for i in order if i in picked] + [i for i in order if i not in picked]
    if to == "last":
        return [i for i in order if i not in picked] + [i for i in order if i in picked]
    step = -1 if to == "earlier" else 1
    seq = order if step < 0 else order[::-1]
    for k in range(1, n):  # walk toward the move so a run of picked contours keeps its order
        i = k
        a, b = seq[i - 1], seq[i]
        if b in picked and a not in picked:
            seq[i - 1], seq[i] = b, a
    return seq if step < 0 else seq[::-1]


def leftmost(points: list[dict]) -> int:
    """Index of the leftmost on-curve point (the lowest one on a tie), or -1."""
    best = -1
    for i, p in enumerate(points):
        if _on(p) and (best < 0 or (p["x"], p["y"]) < (points[best]["x"], points[best]["y"])):
            best = i
    return best


def canonical_start(c: dict) -> dict:
    if not c.get("closed"):
        return c
    at = leftmost(c["points"])
    if at <= 0:
        return c
    return {**c, "points": c["points"][at:] + c["points"][:at]}


def _key(c: dict) -> tuple[float, float]:
    at = leftmost(c["points"])
    return (c["points"][at]["x"], c["points"][at]["y"]) if at >= 0 else (float("inf"), float("inf"))


def canonical_contours(contours: list[dict]) -> list[dict]:
    return sorted(contours, key=_key)  # sorted is stable: contours that tie keep their order


def _indices(contours: list | None, n: int) -> list[int]:
    if contours is None:
        return list(range(n))
    if not all(isinstance(i, int) and 0 <= i < n for i in contours):
        raise EngineError("contour index out of range", "invalid_params", {"contours": n})
    return sorted(set(contours))


def _apply(session: Session, entry, name: str, layer: str, contours: list[dict], label: str) -> bool:
    glyph = entry.font[name]
    before = _snapshot(glyph, layer)
    if contours == before["contours"]:
        return False
    _write(session, entry, name, layer, contours)
    after = _snapshot(entry.font[name], layer)
    _commit(session, entry, label, [name], lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    return True


@command(
    "glyph.orderContours",
    "Change the order of contours in a glyph (FontForge's Element → Order): to first, earlier (one step toward the "
    "start), later or last. The order decides which contour is drawn on top and which comes first in the font "
    "file. Returns the glyph and where the picked contours are now",
    mutates=True,
    fontId=Param(str), name=Param(str), contours=Param(list, True, "contour indices"), to=Param(str, True, "first, earlier, later or last"),
    layer=Param(str, False, "default Fore"),
)
def glyph_order_contours(session: Session, fontId: str, name: str, contours: list, to: str,
                         layer: str | None = None) -> dict[str, Any]:
    if to not in ORDERS:
        raise EngineError(f"to must be one of {', '.join(ORDERS)}", "invalid_params")
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    current = [contour_to_dict(c) for c in _glyph(entry, name).layers[layer]]
    picked = set(_indices(contours, len(current)))
    order = reorder(len(current), picked, to)
    _apply(session, entry, name, layer, [current[i] for i in order], f"Move contours {to} in {name}")
    payload = _glyph_payload(entry, name, layer)
    payload["picked"] = [k for k, i in enumerate(order) if i in picked]
    return payload


@command(
    "glyph.setDirection",
    "Turn contours clockwise or counter-clockwise (outer contours of a PostScript font run counter-clockwise, "
    "TrueType clockwise; Correct direction picks for you). contours: indices, default every closed contour",
    mutates=True,
    fontId=Param(str), name=Param(str), clockwise=Param(bool, True), contours=Param(list, False),
    layer=Param(str, False, "default Fore"),
)
def glyph_set_direction(session: Session, fontId: str, name: str, clockwise: bool, contours: list | None = None,
                        layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    picked = set(_indices(contours, len(current)))
    work = contours_to_layer(session.fontforge, current, bool(glyph.layers[layer].is_quadratic))
    out = []
    for i, c in enumerate(work):
        if i in picked and c.closed and len(c) > 2 and bool(c.isClockwise() == 1) != clockwise:
            c.reverseDirection()
        out.append(contour_to_dict(c))
    # Names of points and contours survive a reverse in FontForge, but keep the contour names from the original.
    for i, c in enumerate(current):
        if c.get("name"):
            out[i]["name"] = c["name"]
    _apply(session, entry, name, layer, out, f"{'Clockwise' if clockwise else 'Counter-clockwise'} in {name}")
    return _glyph_payload(entry, name, layer)


@command(
    "glyphs.canonical",
    "Canonical start point and canonical contours for many glyphs: every closed contour starts at its leftmost "
    "point (the lowest one on a tie) and the contours go from left to right. Makes outlines compare and "
    "interpolate predictably. glyphs: default every glyph. One undo step",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, False), start=Param(bool, False, "default true"),
    order=Param(bool, False, "default true"), layer=Param(str, False, "default Fore"),
)
def glyphs_canonical(session: Session, fontId: str, glyphs: list | None = None, start: bool = True,
                     order: bool = True, layer: str | None = None) -> dict[str, Any]:
    if not start and not order:
        raise EngineError("pick start, order or both", "invalid_params")
    entry = session.get(fontId)
    font = entry.font
    layer = _check_layer(font, layer or DEFAULT_LAYER)
    names = list(dict.fromkeys(glyphs)) if glyphs else [g.glyphname for g in font.glyphs()]
    for n in names:
        _glyph(entry, n)
    befores: dict[str, dict] = {}
    for n in names:
        snap = _snapshot(font[n], layer)
        new = snap["contours"]
        if start:
            new = [canonical_start(c) for c in new]
        if order:
            new = canonical_contours(new)
        if new != snap["contours"]:
            befores[n] = snap
            _write(session, entry, n, layer, new)
    if befores:
        afters = {n: _snapshot(font[n], layer) for n in befores}
        label = "Canonical start point" if not order else "Canonical contours" if not start else "Canonical start and contours"
        changed = list(befores)

        def put(states: dict[str, dict]):
            return lambda: [_restore(session, entry, n, s) for n, s in states.items() if n in font]

        _commit(session, entry, label if len(changed) > 1 else f"{label} in {changed[0]}", changed, put(befores), put(afters))
    return {"changed": list(befores), "history": entry.history()}
