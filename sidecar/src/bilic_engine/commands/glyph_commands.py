"""Glyph editing commands for M2: read and write outlines per layer, advance width,
adding glyphs, and undo/redo.

Every change goes through `_commit`, which records a history entry (so the UI,
MCP and the AI agent all share one undo stack per font) and emits
`font.changed` with the names of the glyphs that changed.
"""

from __future__ import annotations

from typing import Any, Callable

from ..model import (
    OutlineError,
    contour_to_dict,
    contours_to_layer,
    decomposed_contours,
    glyph_to_dict,
)
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

DEFAULT_LAYER = "Fore"


# -- helpers -------------------------------------------------------------------

def _layer_names(font) -> list[str]:
    return list(font.layers)


def _check_layer(font, layer: str) -> str:
    if layer not in _layer_names(font):
        raise EngineError(f"layer '{layer}' does not exist", "unknown_layer", {"layers": _layer_names(font)})
    return layer


def _glyph(entry: OpenFont, name: str):
    if name not in entry.font:
        raise EngineError(f"glyph '{name}' not found", "unknown_glyph", {"glyph": name})
    return entry.font[name]


def _snapshot(glyph, layer: str) -> dict[str, Any]:
    return {"layer": layer, "contours": [contour_to_dict(c) for c in glyph.layers[layer]], "width": glyph.width}


def _write(session: Session, entry: OpenFont, name: str, layer: str, contours: list) -> None:
    font = entry.font
    # Read the curve type from the glyph's layer copy: font.layers[...] objects are unsafe (see font.layers).
    quadratic = bool(font[name].layers[layer].is_quadratic)
    try:
        new_layer = contours_to_layer(session.fontforge, contours, quadratic)
    except OutlineError as exc:
        raise EngineError(str(exc), "invalid_outline") from exc
    font[name].layers[layer] = new_layer


def _restore(session: Session, entry: OpenFont, name: str, snap: dict[str, Any]) -> None:
    _write(session, entry, name, snap["layer"], snap["contours"])
    entry.font[name].width = snap["width"]


def _commit(session: Session, entry: OpenFont, label: str, glyphs: list[str],
            undo: Callable[[], None], redo: Callable[[], None]) -> None:
    entry.record(HistoryEntry(label, glyphs, undo, redo))
    _changed(session, entry, glyphs)


def _changed(session: Session, entry: OpenFont, glyphs: list[str]) -> None:
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs)


def _component_contours(glyph) -> list[dict[str, Any]]:
    font = glyph.font
    out: list[dict[str, Any]] = []
    for name, matrix, *_ in glyph.references:
        if name in font:
            out.extend(decomposed_contours(font[name], tuple(matrix)))
    return out


def _glyph_payload(entry: OpenFont, name: str, layer: str) -> dict[str, Any]:
    glyph = entry.font[name]
    data = glyph_to_dict(glyph, layer)
    data["layer"] = layer
    data["otherLayers"] = {
        n: [contour_to_dict(c) for c in glyph.layers[n]] for n in _layer_names(entry.font) if n != layer
    }
    data["componentContours"] = _component_contours(glyph)
    data["history"] = entry.history()
    return data


# -- reading -------------------------------------------------------------------

@command("font.layers", "The font's layers (Fore, Back, and any others)", fontId=Param(str))
def font_layers(session: Session, fontId: str) -> list[dict[str, Any]]:
    font = session.get(fontId).font
    quadratic = bool(font.is_quadratic)
    # FontForge's font.layers[name] info objects corrupt the font when released
    # (headless 20251009), so layer flags are derived without touching them.
    return [{"name": n, "background": n == "Back", "quadratic": quadratic} for n in _layer_names(font)]


@command(
    "glyph.get", "Full glyph data: contours of one layer (others for reference), components, anchors, metrics",
    fontId=Param(str), name=Param(str), layer=Param(str, False, "layer to edit, default Fore"),
)
def glyph_get(session: Session, fontId: str, name: str, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    _glyph(entry, name)
    return _glyph_payload(entry, name, _check_layer(entry.font, layer or DEFAULT_LAYER))


@command("font.history", "Undo/redo availability and labels", fontId=Param(str))
def font_history(session: Session, fontId: str) -> dict[str, Any]:
    return session.get(fontId).history()


# -- editing -------------------------------------------------------------------

@command(
    "glyph.setOutline",
    "Replace the contours of one glyph layer (JSON outline format, see glyph.get). Cubic contours "
    "are converted for quadratic layers. Optionally sets the advance width in the same undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), contours=Param(list, True, "contours as returned by glyph.get"),
    layer=Param(str, False, "default Fore"), width=Param(float, False, "advance width"),
    label=Param(str, False, "name of the change in the undo history"),
)
def glyph_set_outline(session: Session, fontId: str, name: str, contours: list, layer: str | None = None,
                      width: float | None = None, label: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    before = _snapshot(glyph, layer)
    _write(session, entry, name, layer, contours)  # raises before anything is recorded
    if width is not None:
        entry.font[name].width = round(width)
    after = _snapshot(entry.font[name], layer)
    _commit(session, entry, label or f"Edit {name}", [name],
            lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    return _glyph_payload(entry, name, layer)


@command(
    "glyph.setWidth", "Set a glyph's advance width", mutates=True,
    fontId=Param(str), name=Param(str), width=Param(float),
)
def glyph_set_width(session: Session, fontId: str, name: str, width: float) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    if not 0 <= width <= 100000:
        raise EngineError("width must be between 0 and 100000", "invalid_params")
    old, new = glyph.width, round(width)
    glyph.width = new

    def set_width(value: int) -> Callable[[], None]:
        return lambda: setattr(entry.font[name], "width", value)

    _commit(session, entry, f"Width of {name}", [name], set_width(old), set_width(new))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


@command(
    "font.addGlyphs", "Add empty glyphs for Unicode code points; existing ones are skipped", mutates=True,
    fontId=Param(str), unicodes=Param(list, True, "code points as integers"),
)
def font_add_glyphs(session: Session, fontId: str, unicodes: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font, ff = entry.font, session.fontforge
    if not all(isinstance(u, int) and not isinstance(u, bool) and 0 <= u <= 0x10FFFF for u in unicodes):
        raise EngineError("unicodes must be integers between 0 and 0x10FFFF", "invalid_params")
    existing = {g.unicode for g in font.glyphs() if g.unicode >= 0}
    specs = []
    for u in dict.fromkeys(unicodes):
        if u in existing:
            continue
        name = ff.nameFromUnicode(u)
        if name in font:
            continue
        width = round(font.em * (0.25 if u == 0x20 else 0.5))
        specs.append((u, name, width))

    def create() -> None:
        for u, name, width in specs:
            font.createChar(u, name).width = width

    def remove() -> None:
        for _, name, _ in specs:
            if name in font:
                font.removeGlyph(name)

    create()
    names = [name for _, name, _ in specs]
    if names:
        _commit(session, entry, f"Add {len(names)} glyph{'s' if len(names) != 1 else ''}", names, remove, create)
    return {"added": names, "history": entry.history()}


# -- history -------------------------------------------------------------------

def _step(session: Session, fontId: str, forward: bool) -> dict[str, Any]:
    entry = session.get(fontId)
    source, target = (entry.redo_stack, entry.undo_stack) if forward else (entry.undo_stack, entry.redo_stack)
    if not source:
        raise EngineError(f"nothing to {'redo' if forward else 'undo'}", "nothing_to_redo" if forward else "nothing_to_undo")
    item = source.pop()
    (item.redo if forward else item.undo)()
    target.append(item)
    _changed(session, entry, item.glyphs)
    return {"label": item.label, "glyphs": item.glyphs, "history": entry.history()}


@command("font.undo", "Undo the last change to this font", mutates=True, fontId=Param(str))
def font_undo(session: Session, fontId: str) -> dict[str, Any]:
    return _step(session, fontId, forward=False)


@command("font.redo", "Redo the last undone change", mutates=True, fontId=Param(str))
def font_redo(session: Session, fontId: str) -> dict[str, Any]:
    return _step(session, fontId, forward=True)
