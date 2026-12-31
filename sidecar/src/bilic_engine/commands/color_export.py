"""Colour tables in exported fonts: CPAL palettes with COLR layers (M16.4: version 0, flat colours; M16.5: version 1,
with gradients), and SVG-in-OpenType built from the same layers, added with fontTools to the OpenType font FontForge
generated. A colour glyph keeps its own outline as the plain fallback for apps without colour; its layers are
ordinary glyphs, each filled with one palette colour (0xFFFF: the text colour) or a gradient between palette colours."""

from __future__ import annotations

import math
from typing import Any
from xml.sax.saxutils import quoteattr

from ..model import contours_to_svg_path, decomposed_contours
from .color_commands import read_colors

COLOR_FORMATS = {".otf", ".ttf", ".woff", ".woff2"}
COLR_VERSIONS = ("auto", "colr0", "colr1", "none")
FOREGROUND = 0xFFFF


def color_tables(font) -> tuple[list[list[str]], dict[str, list[dict[str, Any]]]]:
    """The palettes (#RRGGBBAA), and each colour glyph's layers bottom to top as {glyph, color, paint?}; layers whose
    glyph is gone are left out, and so are colour glyphs left without any."""
    data = read_colors(font)
    layers: dict[str, list[dict[str, Any]]] = {}
    for base, stack in data["layers"].items():
        if base not in font:
            continue
        kept = [layer for layer in stack if layer["glyph"] in font]
        if kept:
            layers[base] = kept
    return data["palettes"], layers


def _rgba(color: str) -> tuple[float, float, float, float]:
    return tuple(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5, 7))


def _index(color: int | None) -> int:
    return FOREGROUND if color is None else color


def _paint_v1(layer: dict[str, Any]) -> dict[str, Any]:
    from fontTools.ttLib.tables.otTables import PaintFormat

    paint = layer.get("paint")
    if not paint:
        fill: dict[str, Any] = {"Format": PaintFormat.PaintSolid, "PaletteIndex": _index(layer["color"]), "Alpha": 1.0}
    else:
        line = {"Extend": "pad", "ColorStop": [
            {"StopOffset": st["offset"], "PaletteIndex": _index(st["color"]), "Alpha": 1.0} for st in paint["stops"]]}
        if paint["type"] == "linear":
            (x0, y0), (x1, y1) = paint["start"], paint["end"]
            # The third point sets the gradient's angle: at right angles to start-end, so the colour bands are too.
            fill = {"Format": PaintFormat.PaintLinearGradient, "ColorLine": line,
                    "x0": round(x0), "y0": round(y0), "x1": round(x1), "y1": round(y1),
                    "x2": round(x0 - (y1 - y0)), "y2": round(y0 + (x1 - x0))}
        else:
            (cx, cy), r = paint["center"], paint["radius"]
            fill = {"Format": PaintFormat.PaintRadialGradient, "ColorLine": line,
                    "x0": round(cx), "y0": round(cy), "r0": 0, "x1": round(cx), "y1": round(cy), "r1": round(r)}
    return {"Format": PaintFormat.PaintGlyph, "Paint": fill, "Glyph": layer["glyph"]}


def _flat(layer: dict[str, Any]) -> int:
    """The one colour a layer keeps in COLR version 0: its gradient's first stop."""
    paint = layer.get("paint")
    return _index(paint["stops"][0]["color"] if paint else layer["color"])


def _svg_color(color: int | None, palette: list[str]) -> tuple[str, str]:
    if color is None or color >= len(palette):
        return "currentColor", "1"
    c = palette[color]
    return c[:7], f"{int(c[7:9], 16) / 255:.3g}"


def _svg_doc(font, gid: int, stack: list[dict[str, Any]], palette: list[str]) -> str:
    """One glyph's SVG document: its layers in order, in font units with y flipped (SVG's y points down)."""
    defs: list[str] = []
    paths: list[str] = []
    for k, layer in enumerate(stack):
        d = contours_to_svg_path(decomposed_contours(font[layer["glyph"]]))
        if not d:
            continue
        paint = layer.get("paint")
        if not paint:
            fill, opacity = _svg_color(layer["color"], palette)
            paths.append(f'<path d={quoteattr(d)} fill="{fill}" fill-opacity="{opacity}"/>')
            continue
        gid_ = f"g{gid}-{k}"
        stops = "".join(
            f'<stop offset="{st["offset"]:.4g}" stop-color="{c}" stop-opacity="{o}"/>'
            for st in paint["stops"] for c, o in [_svg_color(st["color"], palette)])
        if paint["type"] == "linear":
            (x0, y0), (x1, y1) = paint["start"], paint["end"]
            defs.append(f'<linearGradient id="{gid_}" gradientUnits="userSpaceOnUse" x1="{x0:g}" y1="{y0:g}" '
                        f'x2="{x1:g}" y2="{y1:g}">{stops}</linearGradient>')
        else:
            (cx, cy), r = paint["center"], paint["radius"]
            defs.append(f'<radialGradient id="{gid_}" gradientUnits="userSpaceOnUse" cx="{cx:g}" cy="{cy:g}" '
                        f'r="{r:g}">{stops}</radialGradient>')
        paths.append(f'<path d={quoteattr(d)} fill="url(#{gid_})"/>')
    return ('<svg xmlns="http://www.w3.org/2000/svg">' + (f"<defs>{''.join(defs)}</defs>" if defs else "")
            + f'<g id="glyph{gid}" transform="scale(1,-1)">{"".join(paths)}</g></svg>')


def add_color_tables(font, path: str, version: str = "auto", svg: bool = False) -> dict[str, Any] | None:
    """Write CPAL and COLR (version 0, 1, or auto: 1 only when a layer has a gradient), and with svg an SVG table,
    into the font file at `path` for the font's colour glyphs; None when it has none or version is none and svg is
    off. The result says what went in, warns where the format chosen loses something, and notes where it shows. Raises ImportError without
    fontTools."""
    palettes, layers = color_tables(font)
    if not layers or (version == "none" and not svg):
        return None
    from fontTools.colorLib.builder import buildCOLR, buildCPAL
    from fontTools.ttLib import TTFont, newTable
    from fontTools.ttLib.tables.S_V_G_ import SVGDocument

    tt = TTFont(path)
    order = tt.getGlyphOrder()
    names = set(order)
    layers = {b: [l for l in s if l["glyph"] in names] for b, s in layers.items() if b in names}
    layers = {b: s for b, s in layers.items() if s}
    if not layers:
        return None
    palettes = palettes or [["#000000FF"]]  # every layer in the text colour: CPAL still needs a colour
    graded = sorted(b for b, s in layers.items() if any(l.get("paint") for l in s))
    warnings: list[str] = []
    notes: list[str] = []
    used = None
    if version != "none":
        used = "colr1" if version == "colr1" or (version == "auto" and graded) else "colr0"
        if used == "colr0" and graded:
            warnings.append(f"COLR version 0 has no gradients: {', '.join(graded[:5])}{', …' if len(graded) > 5 else ''}"
                            " shown in each gradient's first colour. Export COLR version 1 to keep them.")
        if used == "colr1":
            glyphs = {b: {"Format": 1, "Layers": [_paint_v1(l) for l in s]} for b, s in layers.items()}
            notes.append("COLR version 1 colour shows in recent browsers and systems; older apps show the plain "
                         "outlines." + ("" if svg else " Add SVG glyphs for apps that read SVG fonts."))
        else:
            glyphs = {b: [(l["glyph"], _flat(l)) for l in s] for b, s in layers.items()}
        tt["CPAL"] = buildCPAL([[_rgba(c) for c in p] for p in palettes])
        tt["COLR"] = buildCOLR(glyphs, version=1 if used == "colr1" else 0, glyphMap=tt.getReverseGlyphMap())
    if svg:
        table = newTable("SVG ")
        gids = sorted(order.index(b) for b in layers)
        table.docList = [SVGDocument(_svg_doc(font, g, layers[order[g]], palettes[0]), g, g) for g in gids]
        tt["SVG "] = table
        if len(palettes) > 1:
            warnings.append("SVG glyphs keep the first palette only.")
    tt.save(path)
    return {"colorGlyphs": len(layers), "palettes": len(palettes), "colors": len(palettes[0]), "format": used,
            "svg": svg, "gradients": len(graded), "warnings": warnings, "notes": notes}
