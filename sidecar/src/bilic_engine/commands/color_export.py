"""Colour tables in exported fonts (M16.4): CPAL palettes and COLR version 0 layers, added with fontTools to the
OpenType font FontForge generated. A colour glyph keeps its own outline as the plain fallback for apps without
colour; its layers are ordinary glyphs, each filled with one palette colour (0xFFFF: the text colour)."""

from __future__ import annotations

from typing import Any

from .color_commands import read_colors

COLOR_FORMATS = {".otf", ".ttf", ".woff", ".woff2"}
FOREGROUND = 0xFFFF


def color_tables(font) -> tuple[list[list[tuple[float, float, float, float]]], dict[str, list[tuple[str, int]]]]:
    """The palettes as RGBA fractions, and each colour glyph's layers as (glyph, palette index), bottom to top;
    layers whose glyph is gone are left out, and so are colour glyphs left without any."""
    data = read_colors(font)
    palettes = [[tuple(int(c[i:i + 2], 16) / 255 for i in (1, 3, 5, 7)) for c in p] for p in data["palettes"]]
    layers: dict[str, list[tuple[str, int]]] = {}
    for base, stack in data["layers"].items():
        if base not in font:
            continue
        kept = [(l["glyph"], FOREGROUND if l["color"] is None else l["color"]) for l in stack if l["glyph"] in font]
        if kept:
            layers[base] = kept
    return palettes, layers


def add_color_tables(font, path: str) -> dict[str, Any] | None:
    """Write CPAL and COLR v0 into the font file at `path` for the font's colour glyphs; None when it has none.
    Raises ImportError without fontTools."""
    palettes, layers = color_tables(font)
    if not layers:
        return None
    from fontTools.colorLib.builder import buildCOLR, buildCPAL
    from fontTools.ttLib import TTFont

    tt = TTFont(path)
    names = set(tt.getGlyphOrder())
    layers = {b: [l for l in s if l[0] in names] for b, s in layers.items() if b in names}
    layers = {b: s for b, s in layers.items() if s}
    if not palettes:  # every layer in the text colour: CPAL still needs one palette with a colour in it
        palettes = [[(0.0, 0.0, 0.0, 1.0)]]
    tt["CPAL"] = buildCPAL(palettes)
    tt["COLR"] = buildCOLR(layers, version=0, glyphMap=tt.getReverseGlyphMap())
    tt.save(path)
    return {"colorGlyphs": len(layers), "palettes": len(palettes), "colors": len(palettes[0])}
