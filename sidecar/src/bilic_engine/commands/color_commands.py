"""Palettes and colour layers (M16.2): the data a COLR/CPAL colour font is made of.

A palette is a list of colours (#RRGGBBAA); a font may have several palettes (light and dark, say), all the same
length, so a layer names a colour by its index and every palette gives that index a colour. A colour glyph is a stack
of layers drawn bottom to top; each layer is a glyph of its own (A.color0, A.color1, ...) with one colour, so every
vector tool works on it, and the .sfd keeps it whole when opened on its own. The stack and the palettes live in the
BilicFont data block of the font comment, next to the metrics keys. A layer with no colour index takes the text
colour (COLR's foreground).

A layer may be painted with a gradient instead (M16.5, COLR version 1 and SVG): {"type": "linear", "start": [x, y],
"end": [x, y]} or {"type": "radial", "center": [x, y], "radius": r}, in font units, with "stops": [{"offset": 0..1,
"color": index or None}, ...] from start to end (or centre outwards). Its stops name palette colours like a flat
layer's colour does.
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
MAX_STOPS = 16
PAINT_TYPES = ("linear", "radial")
DEFAULT_COLOR = "#000000FF"


# -- reading and writing -----------------------------------------------------------

def norm_color(value: Any) -> str:
    m = _HEX.match(value) if isinstance(value, str) else None
    if not m:
        raise EngineError(f"'{value}' is not a colour: write #RRGGBB or #RRGGBBAA", "bad_color")
    return f"#{m.group(1).upper()}{(m.group(2) or 'FF').upper()}"


def _point(v: Any) -> list[float] | None:
    if isinstance(v, (list, tuple)) and len(v) == 2 and all(isinstance(n, (int, float)) for n in v):
        return [float(v[0]), float(v[1])]
    return None


def clean_paint(paint: Any) -> dict[str, Any] | None:
    """A layer's gradient as stored, or None for a flat colour (an unreadable one reads as flat)."""
    if not isinstance(paint, dict) or paint.get("type") not in PAINT_TYPES:
        return None
    stops = []
    for stop in paint.get("stops") or []:
        if not isinstance(stop, dict) or not isinstance(stop.get("offset"), (int, float)):
            continue
        color = stop.get("color")
        stops.append({"offset": min(1.0, max(0.0, float(stop["offset"]))),
                      "color": color if isinstance(color, int) and color >= 0 else None})
    if len(stops) < 2:
        return None
    stops.sort(key=lambda st: st["offset"])
    if paint["type"] == "linear":
        start, end = _point(paint.get("start")), _point(paint.get("end"))
        if not start or not end or start == end:
            return None
        return {"type": "linear", "start": start, "end": end, "stops": stops[:MAX_STOPS]}
    center, radius = _point(paint.get("center")), paint.get("radius")
    if not center or not isinstance(radius, (int, float)) or radius <= 0:
        return None
    return {"type": "radial", "center": center, "radius": float(radius), "stops": stops[:MAX_STOPS]}


def layer_colors(layer: dict[str, Any]) -> set[int]:
    """The palette colours a layer uses: its colour, or its gradient's stops."""
    paint = layer.get("paint")
    found = [st["color"] for st in paint["stops"]] if paint else [layer["color"]]
    return {c for c in found if c is not None}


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
                item = {"glyph": layer["glyph"], "color": color if isinstance(color, int) and color >= 0 else None}
                paint = clean_paint(layer.get("paint"))
                if paint:
                    item["paint"] = paint
                clean.append(item)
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
    used = {(b, c) for b, s in colors["layers"].items() for layer in s for c in layer_colors(layer)}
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
    users = sorted({b for b, s in colors["layers"].items() for layer in s if index in layer_colors(layer)})
    if users:
        raise EngineError(f"layers of {', '.join(users[:5])} use this colour", "color_in_use", {"glyphs": users})
    before = font.comment or ""
    for p in colors["palettes"]:
        p.pop(index)
    for s in colors["layers"].values():
        for layer in s:
            if layer["color"] is not None and layer["color"] > index:
                layer["color"] -= 1
            for st in (layer.get("paint") or {}).get("stops", []):
                if st["color"] is not None and st["color"] > index:
                    st["color"] -= 1
    write_colors(font, colors)
    _data_step(session, entry, "Remove a palette colour", [], before)
    return {**_info(font), "history": entry.history()}


def _default_paint(font, layer: dict[str, Any], kind: str, colors: dict[str, Any]) -> dict[str, Any]:
    """A gradient across the layer's outline: bottom to top, or from its centre out, from the layer's colour to the
    next palette colour."""
    g = font[layer["glyph"]] if layer["glyph"] in font else None
    box = g.boundingBox() if g is not None else (0, 0, 0, 0)
    if box[2] <= box[0] or box[3] <= box[1]:
        box = (0, 0, g.width if g is not None else font.em, font.ascent)
    x0, y0, x1, y1 = box
    count = len(colors["palettes"][0]) if colors["palettes"] else 0
    first = layer["color"] if layer["color"] is not None else (0 if count else None)
    second = None if first is None or count < 2 else (first + 1) % count
    stops = [{"offset": 0.0, "color": first}, {"offset": 1.0, "color": second}]
    cx = round((x0 + x1) / 2)
    if kind == "linear":
        return {"type": "linear", "start": [cx, round(y0)], "end": [cx, round(y1)], "stops": stops}
    return {"type": "radial", "center": [cx, round((y0 + y1) / 2)], "radius": round(max(x1 - x0, y1 - y0) / 2),
            "stops": stops}


@command(
    "color.setLayerPaint",
    "Paint a colour layer with a gradient (COLR version 1 and SVG), or back with its flat colour (paint null). "
    "paint: {type: linear, start: [x, y], end: [x, y]} or {type: radial, center: [x, y], radius}, in font units, "
    "with stops: [{offset 0..1, color: palette index or null for the text colour}, ...] (2 to 16). Give only "
    "{type} for a gradient across the layer's outline from its colour to the next one",
    mutates=True,
    fontId=Param(str), glyph=Param(str), index=Param(int), paint=Param(dict, False, "null: a flat colour"),
)
def color_set_layer_paint(session: Session, fontId: str, glyph: str, index: int,
                          paint: dict | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    colors = read_colors(font)
    stack = _stack(colors, glyph, index)
    layer = stack[index]
    if paint is None:
        layer.pop("paint", None)
    else:
        kind = paint.get("type")
        if kind not in PAINT_TYPES:
            raise EngineError("a gradient is linear or radial", "bad_paint")
        given = {k: v for k, v in paint.items() if v is not None}
        if set(given) == {"type"} or (set(given) == {"type", "stops"}):
            base = _default_paint(font, layer, kind, colors)
            given = {**base, **given}
        stops = given.get("stops")
        if not isinstance(stops, list) or not 2 <= len(stops) <= MAX_STOPS:
            raise EngineError(f"a gradient needs 2 to {MAX_STOPS} stops", "bad_paint")
        for st in stops:
            if not isinstance(st, dict):
                raise EngineError("a stop is {offset, color}", "bad_paint")
            _check_index(colors, st.get("color"))
        clean = clean_paint(given)
        if clean is None:
            raise EngineError("the gradient needs two different points (linear) or a centre and a radius above 0 "
                              "(radial)", "bad_paint")
        layer["paint"] = clean
    before = font.comment or ""
    write_colors(font, colors)
    _data_step(session, entry, f"Fill of a layer of {glyph}", [glyph, layer["glyph"]], before)
    return {**_info(font), "history": entry.history()}
