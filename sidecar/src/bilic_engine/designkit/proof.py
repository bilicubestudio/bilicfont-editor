"""Proof sheets: the font rendered to PNG so a designer (or a vision model) can judge it.

Sections, top to bottom:
  control  - the control glyphs large, on metric lines (baseline, x-height, cap,
             ascender, descender, and overshoot lines in a lighter grey)
  strings  - spacing strings such as HOHOH nonon at a medium size
  text     - a paragraph at text size, for the colour (evenness) of the type
  glyphs   - every glyph of the set in a grid
Missing characters show as light boxes.
"""

from __future__ import annotations

from typing import Any, Callable

from . import geometry as geo
from .raster import Canvas, flatten_contour

WIDTH = 1600
MARGIN = 40
CONTROL = "HOnovaesg"
STRINGS = ["HOHOH nonon", "HHOHHVHHAHH", "nnonnbnndnnpnnqnn", "minimum hovel ozone"]
PARAGRAPH = ("The visual rhythm of a typeface comes from its stems, counters and spacing. "
             "When the shapes agree with each other the text reads as an even grey.")


def glyph_shape(font, name: str, depth: int = 0) -> geo.Shape:
    g = font[name]
    shape = geo.from_layer(g.foreground)
    if depth < 6:
        for ref, matrix, *_ in g.references:
            if ref in font:
                shape += geo.transform(glyph_shape(font, ref, depth + 1), tuple(matrix))
    return shape


def _every_glyph(font):
    """The font's glyphs; for a CID-keyed font those of every subfont, not only the one shown."""
    if not getattr(font, "is_cid", False) or font.cidsubfontcnt < 2:
        return list(font.glyphs())
    current = font.cidsubfont
    out = []
    try:
        for i in range(font.cidsubfontcnt):
            font.cidsubfont = i
            out.extend(font.glyphs())
    finally:
        font.cidsubfont = current
    return out


class _Layout:
    def __init__(self, font, kern: Callable[[str, str], int]):
        self.font = font
        self.kern = kern
        self.cmap = {g.unicode: g.glyphname for g in _every_glyph(font) if g.unicode >= 0}
        self.shapes: dict[str, geo.Shape] = {}
        self.missing: set[str] = set()

    def shape(self, name: str) -> geo.Shape:
        if name not in self.shapes:
            self.shapes[name] = glyph_shape(self.font, name)
        return self.shapes[name]

    def line(self, text: str) -> list[tuple[str | None, float, float]]:
        """(glyph or None for missing, x, advance) in font units."""
        out = []
        x = 0.0
        prev = None
        for ch in text:
            name = self.cmap.get(ord(ch))
            if name is None:
                adv = self.font.em * 0.5
                if not ch.isspace():
                    self.missing.add(ch)
                    out.append((None, x, adv))
                x += adv
                prev = None
                continue
            if prev:
                x += self.kern(prev, name)
            adv = self.font[name].width
            out.append((name, x, adv))
            x += adv
            prev = name
        return out


def render(font, kern: Callable[[str, str], int], metrics: dict[str, float] | None = None,
           names: list[str] | None = None, strings: list[str] | None = None, paragraph: str | None = None,
           width: int = WIDTH) -> dict[str, Any]:
    lay = _Layout(font, kern)
    em = font.em
    asc = metrics["ascender"] if metrics else font.ascent
    desc = metrics["descender"] if metrics else -font.descent
    span = asc - desc
    inner = width - 2 * MARGIN

    jobs: list[tuple[str, Any]] = []  # deferred drawing, once the height is known
    sections = []
    y = MARGIN

    def place(items, k: float, x0: float, baseline: float, gray: int = 0) -> None:
        jobs.append(("glyphs", (items, k, x0, baseline, gray)))

    # control glyphs
    control = "".join(c for c in CONTROL if ord(c) in lay.cmap) or "".join(
        chr(u) for u in sorted(lay.cmap)[:9] if chr(u).strip())
    items = lay.line(control)
    total = (items[-1][1] + items[-1][2]) if items else em
    k = min(300 / span, inner / max(total, 1))
    baseline = y + asc * k
    lines = []
    if metrics:
        os_ = metrics.get("overshoot", 0)
        for v, gray in ((asc, 190), (metrics["cap"], 190), (metrics["xheight"], 190), (0, 150), (desc, 190),
                        (metrics["cap"] + os_, 225), (metrics["xheight"] + os_, 225), (-os_, 225)):
            lines.append((baseline - v * k, gray))
    jobs.append(("lines", (lines, MARGIN, MARGIN + total * k)))
    place(items, k, MARGIN, baseline)
    sections.append({"name": "control", "text": control, "y0": y, "y1": round(y + span * k)})
    y += span * k + 30

    # spacing strings
    k = 100 / span
    for s in strings if strings is not None else STRINGS:
        items = lay.line(s)
        place(items, k, MARGIN, y + asc * k)
        sections.append({"name": "string", "text": s, "y0": round(y), "y1": round(y + span * k)})
        y += span * k + 8
    y += 20

    # paragraph, wrapped
    k = 24 / em
    lh = span * k * 1.15
    text = paragraph if paragraph is not None else PARAGRAPH
    words = text.split()
    y_text = y
    line = ""
    for word in words + [None]:
        trial = word if not line else f"{line} {word}" if word else line
        items = lay.line(trial) if word else []
        too_wide = word and items and (items[-1][1] + items[-1][2]) * k > inner
        if word is None or too_wide:
            if line:
                place(lay.line(line), k, MARGIN, y + asc * k)
                y += lh
            line = word or ""
        else:
            line = trial
    sections.append({"name": "text", "text": text, "y0": round(y_text), "y1": round(y)})
    y += 30

    # glyph set
    glyph_names = names if names is not None else [g.glyphname for g in font.glyphs() if g.foreground or g.references]
    k = 64 / em
    x = MARGIN
    y_set = y
    row_h = span * k + 14
    for name in glyph_names:
        if name not in font:
            continue
        adv = max(font[name].width, em * 0.2) * k
        if x + adv > width - MARGIN:
            x = MARGIN
            y += row_h
        place([(name, 0.0, font[name].width)], k, x, y + asc * k)
        x += adv + 10
    y += row_h
    sections.append({"name": "glyphs", "text": " ".join(glyph_names[:200]), "y0": round(y_set), "y1": round(y)})

    canvas = Canvas(width, int(y + MARGIN))
    for kind, data in jobs:
        if kind == "lines":
            lines, x0, x1 = data
            for ly, gray in lines:
                canvas.hline(ly, x0 - 10, x1 + 10, gray)
        else:
            items, k, x0, base, gray = data
            polys = []
            for name, gx, adv in items:
                if name is None:
                    canvas.rect_outline(x0 + gx * k + 2, base - span * 0.55 * k, x0 + (gx + adv) * k - 2, base, 200)
                    continue
                for contour in lay.shape(name):
                    polys.append([(x0 + (gx + px) * k, base - py * k) for px, py in flatten_contour(contour)])
            canvas.fill(polys, gray)
    return {"png": canvas.png(), "width": canvas.w, "height": canvas.h, "sections": sections,
            "missing": sorted(lay.missing)}
