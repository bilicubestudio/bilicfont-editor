"""Palettes and colour layers (M16.2): the data a COLR/CPAL colour font is made of.

A palette is a list of colours (#RRGGBBAA); a font may have several palettes (light and dark, say), all the same
length, so a layer names a colour by its index and every palette gives that index a colour. A colour glyph is a stack
of layers drawn bottom to top; each layer is a glyph of its own (A.color0, A.color1, ...) with one colour, so every
vector tool works on it, and the .sfd keeps it whole when opened on its own. The stack and the palettes live in the
BilicFont data block of the font comment, next to the metrics keys. A layer with no colour index takes the text
colour (COLR's foreground).
"""

from __future__ import annotations

import re
from typing import Any

from .glyph_commands import DEFAULT_LAYER, _glyph, _snapshot, _write
from .glyph_manage_commands import NAME, _new_glyph, _rebuild, _record, _whole
from .metrics_keys import read_data, write_data
from .registry import EngineError, Param, command
from .session import Session

_HEX = re.compile(r"^#?([0-9A-Fa-f]{6})([0-9A-Fa-f]{2})?$")
MAX_COLORS = 256  # far below CPAL's limit, far above what a font needs
DEFAULT_COLOR = "#000000FF"


# -- reading and writing -----------------------------------------------------------

def norm_color(value: Any) -> str:
    m = _HEX.match(value) if isinstance(value, str) else None
    if not m:
        raise EngineError(f"'{value}' is not a colour: write #RRGGBB or #RRGGBBAA", "bad_color")
    return f"#{m.group(1).upper()}{(m.group(2) or 'FF').upper()}"


def read_colors(font) -> dict[str, Any]:
    """{"palettes": [[colour, ...], ...], "layers": {base glyph: [{"glyph": name, "color": index or None}, ...]}}."""
    raw = read_data(font).get("colors") or {}
    palettes: list[list[str]] = []
    for p in raw.get("palettes") or []:
        try:
            palettes.append([norm_color(c) for c in p])
        except (EngineError, TypeError):
            continue
    layers: dict[str, list[dict[str, Any]]] = {}
    for base, stack in (raw.get("layers") or {}).items():
        if not isinstance(stack, list):
            continue
        clean = []
        for layer in stack:
            if isinstance(layer, dict) and isinstance(layer.get("glyph"), str):
                color = layer.get("color")
                clean.append({"glyph": layer["glyph"], "color": color if isinstance(color, int) and color >= 0 else None})
        if clean:
            layers[base] = clean
    return {"palettes": palettes, "layers": layers}


def write_colors(font, colors: dict[str, Any]) -> None:
    data = read_data(font)
    layers = {b: s for b, s in colors["layers"].items() if s}
    data["colors"] = {"palettes": colors["palettes"], "layers": layers} if (colors["palettes"] or layers) else None
    write_data(font, data)


def _info(font) -> dict[str, Any]:
    colors = read_colors(font)
    layers = {
        base: [{**layer, "missing": layer["glyph"] not in font} for layer in stack]
        for base, stack in colors["layers"].items()
    }
    return {"palettes": colors["palettes"], "layers": layers,
            "colorGlyphs": sorted(b for b in layers if b in font)}


def _check_index(colors: dict[str, Any], color: int | None) -> int | None:
    if color is None or color < 0:
        return None
    count = len(colors["palettes"][0]) if colors["palettes"] else 0
    if color >= count:
        raise EngineError(f"colour {color} is not in the palette (it has {count} colours)", "bad_color_index")
    return color


def _stack(colors: dict[str, Any], glyph: str, index: int) -> list[dict[str, Any]]:
    stack = colors["layers"].get(glyph) or []
    if not 0 <= index < len(stack):
        raise EngineError(f"glyph '{glyph}' has no colour layer {index}", "no_layer")
    return stack


def _data_step(session: Session, entry, label: str, glyphs: list[str], before: str, reload: bool = False):
    font = entry.font
    after = font.comment or ""

    def undo():
        font.comment = before

    def redo():
        font.comment = after

    if reload:
        _record(session, entry, label, glyphs, undo, redo)
    else:
        from .glyph_commands import _commit

        _commit(session, entry, label, glyphs, undo, redo)


def _free_layer_name(font, base: str, taken: set[str]) -> str:
    n = 0
    while f"{base}.color{n}" in font or f"{base}.color{n}" in taken:
        n += 1
    name = f"{base}.color{n}"
    if not NAME.match(name):
        raise EngineError(f"'{name}' is too long for a glyph name", "bad_name")
    return name


# -- commands ----------------------------------------------------------------------

@command(
    "color.info",
    "Palettes and colour layers of the font: palettes (lists of #RRGGBBAA, all the same length), and for each colour "
    "glyph its layers bottom to top, each a glyph of its own with a palette colour index (null: the text colour)",
    fontId=Param(str),
)
def color_info(session: Session, fontId: str) -> dict[str, Any]:
    return _info(session.get(fontId).font)


@command(
    "color.setPalettes",
    "Replace the font's palettes: a list of palettes, each a list of colours (#RRGGBB or #RRGGBBAA), all the same "
    "length. A colour a layer uses cannot be left out",
    mutates=True,
    fontId=Param(str), palettes=Param(list),
)
def color_set_palettes(session: Session, fontId: str, palettes: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not all(isinstance(p, list) for p in palettes):
        raise EngineError("palettes must be lists of colours", "invalid_params")
    clean = [[norm_color(c) for c in p] for p in palettes]
    sizes = {len(p) for p in clean}
    if len(sizes) > 1:
        raise EngineError("every palette needs the same number of colours", "palette_sizes")
    count = sizes.pop() if sizes else 0
    if clean and count == 0:
        raise EngineError("a palette needs at least one colour", "palette_empty")
    if count > MAX_COLORS:
        raise EngineError(f"a palette can hold at most {MAX_COLORS} colours", "palette_size")
    colors = read_colors(font)
    used = {(b, layer["color"]) for b, s in colors["layers"].items() for layer in s if layer["color"] is not None}
    over = sorted({b for b, c in used if c >= count})
    if over:
        raise EngineError(f"layers of {', '.join(over[:5])} use a colour that would be left out", "color_in_use",
                          {"glyphs": over})
    before = font.comment or ""
    colors["palettes"] = clean
    write_colors(font, colors)
    _data_step(session, entry, "Palettes", [], before)
    return {**_info(font), "history": entry.history()}


@command(
    "color.addLayer",
    "Add a colour layer on top of a glyph's stack: a new glyph (A.color0, A.color1, ...) as wide as the glyph, "
    "empty or with a copy of the glyph's outline, painted with a palette colour (null: the text colour). "
    "The first layer of a font with no palette starts one with black",
    mutates=True,
    fontId=Param(str), glyph=Param(str), color=Param(int, False, "palette colour index"),
    copyOutline=Param(bool, False, "start the layer with the glyph's own outline"),
)
def color_add_layer(session: Session, fontId: str, glyph: str, color: int | None = None,
                    copyOutline: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    base = _glyph(entry, glyph)
    colors = read_colors(font)
    if glyph in {layer["glyph"] for s in colors["layers"].values() for layer in s}:
        raise EngineError(f"'{glyph}' is itself a colour layer", "layer_of_layer")
    if not colors["palettes"]:
        colors["palettes"] = [[DEFAULT_COLOR]]
    if color is None and not colors["layers"].get(glyph):
        color = 0
    color = _check_index(colors, color)
    name = _free_layer_name(font, glyph, {layer["glyph"] for s in colors["layers"].values() for layer in s})
    contours = _snapshot(base, DEFAULT_LAYER)["contours"] if copyOutline else []
    width = base.width
    before = font.comment or ""
    colors["layers"].setdefault(glyph, []).append({"glyph": name, "color": color})
    write_colors(font, colors)
    after = font.comment or ""

    def create():
        _new_glyph(font, name, None, width)
        if contours:
            _write(session, entry, name, DEFAULT_LAYER, contours)
        font.comment = after

    def remove():
        if name in font:
            font.removeGlyph(name)
        font.comment = before

    font.comment = before
    create()
    _record(session, entry, f"Colour layer of {glyph}", [glyph, name], remove, create)
    return {"layer": name, **_info(font), "history": entry.history()}


@command(
    "color.removeLayer",
    "Take a colour layer off a glyph's stack and delete its layer glyph, unless keepGlyph is true or another glyph "
    "uses it as a component",
    mutates=True,
    fontId=Param(str), glyph=Param(str), index=Param(int), keepGlyph=Param(bool, False),
)
def color_remove_layer(session: Session, fontId: str, glyph: str, index: int, keepGlyph: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    colors = read_colors(font)
    stack = _stack(colors, glyph, index)
    name = stack[index]["glyph"]
    stack.pop(index)
    still_layer = any(layer["glyph"] == name for s in colors["layers"].values() for layer in s)
    used = any(ref == name for g in font.glyphs() for ref, *_ in g.references)
    drop = name in font and not (keepGlyph or still_layer or used)
    whole = _whole(font, name) if drop else None
    before = font.comment or ""
    write_colors(font, colors)
    after = font.comment or ""

    def remove():
        if whole and name in font:
            font.removeGlyph(name)
        font.comment = after

    def restore():
        if whole and name not in font:
            _rebuild(session, entry, whole)
        font.comment = before

    remove()
    _record(session, entry, f"Remove colour layer of {glyph}", [glyph, name], restore, remove)
    return {"deleted": name if drop else None, **_info(font), "history": entry.history()}


@command(
    "color.moveLayer", "Move a colour layer within a glyph's stack (0 is the bottom)", mutates=True,
    fontId=Param(str), glyph=Param(str), index=Param(int), to=Param(int),
)
def color_move_layer(session: Session, fontId: str, glyph: str, index: int, to: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    colors = read_colors(font)
    stack = _stack(colors, glyph, index)
    to = max(0, min(len(stack) - 1, to))
    before = font.comment or ""
    stack.insert(to, stack.pop(index))
    write_colors(font, colors)
    _data_step(session, entry, f"Reorder colour layers of {glyph}", [glyph], before)
    return {**_info(font), "history": entry.history()}


@command(
    "color.setLayerColor", "Paint a colour layer with another palette colour (null: the text colour)", mutates=True,
    fontId=Param(str), glyph=Param(str), index=Param(int), color=Param(int, False, "palette colour index"),
)
def color_set_layer_color(session: Session, fontId: str, glyph: str, index: int, color: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    colors = read_colors(font)
    stack = _stack(colors, glyph, index)
    before = font.comment or ""
    stack[index]["color"] = _check_index(colors, color)
    write_colors(font, colors)
    _data_step(session, entry, f"Colour of a layer of {glyph}", [glyph, stack[index]["glyph"]], before)
    return {**_info(font), "history": entry.history()}


@command(
    "color.removeColor",
    "Take a colour out of every palette. Layers painted with a later colour keep their colour (their index moves "
    "down by one); a colour a layer uses is refused",
    mutates=True,
    fontId=Param(str), index=Param(int),
)
def color_remove_color(session: Session, fontId: str, index: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    colors = read_colors(font)
    count = len(colors["palettes"][0]) if colors["palettes"] else 0
    if not 0 <= index < count:
        raise EngineError(f"the palette has no colour {index}", "bad_color_index")
    if count == 1:
        raise EngineError("a palette needs at least one colour", "palette_empty")
    users = sorted({b for b, s in colors["layers"].items() for layer in s if layer["color"] == index})
    if users:
        raise EngineError(f"layers of {', '.join(users[:5])} use this colour", "color_in_use", {"glyphs": users})
    before = font.comment or ""
    for p in colors["palettes"]:
        p.pop(index)
    for s in colors["layers"].values():
        for layer in s:
            if layer["color"] is not None and layer["color"] > index:
                layer["color"] -= 1
    write_colors(font, colors)
    _data_step(session, entry, "Remove a palette colour", [], before)
    return {**_info(font), "history": entry.history()}
