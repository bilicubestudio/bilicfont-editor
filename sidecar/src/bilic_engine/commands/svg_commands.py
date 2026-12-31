"""SVG to contours, for pasting artwork from Illustrator, VectorCraft or our own clipboard."""

from __future__ import annotations

import os
import re
import tempfile
from typing import Any

from ..model import contour_to_dict
from .registry import EngineError, Param, command
from .session import Session

_EM = 1000
_ASCENT = 800
_ROOT = re.compile(r"<svg\b[^>]*>", re.S)
_SIZE_ATTRS = re.compile(r"""\s(width|height|viewBox)\s*=\s*("[^"]*"|'[^']*')""")


def _one_to_one(svg: str) -> str:
    """Make one SVG user unit one font unit: FontForge scales the viewBox to the em, so pin it to the em."""
    def root(m: re.Match[str]) -> str:
        tag = _SIZE_ATTRS.sub("", m.group(0))
        closing = "/>" if tag.endswith("/>") else ">"
        return tag[: -len(closing)].rstrip() + f' viewBox="0 0 {_EM} {_EM}"' + closing
    return _ROOT.sub(root, svg, count=1)


_SCRATCH: dict[int, Any] = {}


def _scratch(ff):
    """A private font to import SVG into, opened once and kept: closing a FontForge font corrupts memory that
    crashes the engine later, at random. Its one glyph is removed after each import."""
    font = _SCRATCH.get(id(ff))
    if font is None:
        font = ff.font()
        font.em = _EM
        font.ascent, font.descent = _ASCENT, _EM - _ASCENT
        _SCRATCH[id(ff)] = font
    return font


@command(
    "svg.toContours",
    "Convert SVG markup to contours in font units (1 SVG unit = 1 unit, y up: an SVG y of 0 is the baseline). "
    "Paths, shapes, groups and transforms are read; strokes are not outlined",
    svg=Param(str), quadratic=Param(bool, False, "return TrueType quadratic curves"),
)
def svg_to_contours(session: Session, svg: str, quadratic: bool = False) -> dict[str, Any]:
    if not _ROOT.search(svg):
        raise EngineError("Not SVG: no <svg> element found")
    font = _scratch(session.fontforge)
    fd, path = tempfile.mkstemp(suffix=".svg")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(_one_to_one(svg))
        glyph = font.createChar(-1, "pasted")
        try:
            glyph.importOutlines(path)
        except Exception as err:  # FontForge raises a bare error on markup it cannot read
            raise EngineError(f"Could not read the SVG: {err}") from err
        layer = glyph.foreground
        if quadratic:
            layer.is_quadratic = True
        contours = []
        for c in layer:
            d = contour_to_dict(c)
            for p in d["points"]:
                p["x"] = round(p["x"])
                p["y"] = round(p["y"] - _ASCENT)
            contours.append(d)
        return {"contours": contours}
    finally:
        if "pasted" in font:
            font.removeGlyph("pasted")
        os.remove(path)


_IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
                ".webp": "image/webp", ".bmp": "image/bmp", ".svg": "image/svg+xml"}
_IMAGE_LIMIT = 25 * 1024 * 1024


@command(
    "image.read",
    "Read an image file (PNG, JPEG, GIF, WebP, BMP or SVG, up to 25 MB) as a data URL, for placing it behind a glyph "
    "to trace",
    path=Param(str),
)
def image_read(session: Session, path: str) -> dict[str, Any]:
    import base64

    kind = _IMAGE_TYPES.get(os.path.splitext(path)[1].lower())
    if not kind:
        raise EngineError("not an image file: use PNG, JPEG, GIF, WebP, BMP or SVG", "invalid_params")
    if not os.path.isfile(path):
        raise EngineError(f"file not found: {path}", "not_found")
    if os.path.getsize(path) > _IMAGE_LIMIT:
        raise EngineError("the image is larger than 25 MB", "invalid_params")
    with open(path, "rb") as f:
        data = base64.b64encode(f.read()).decode("ascii")
    return {"dataUrl": f"data:{kind};base64,{data}", "name": os.path.basename(path)}
