"""A starting advance width for a new, empty glyph, so the editor's side guides already suit the letter: W and M
wide, i and l narrow. Rough proportions of a plain sans serif, as parts of the em for a font whose cap height is
0.7 em and x-height 0.5 em; they are scaled to the font's own cap height (capitals, figures and signs) or x-height
(lowercase). Accented letters take their base letter's width. The designer sets the real width while drawing."""

from __future__ import annotations

import unicodedata

_UPPER = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (
    0.67, 0.67, 0.72, 0.72, 0.63, 0.58, 0.76, 0.72, 0.28, 0.50, 0.67, 0.56, 0.83,
    0.72, 0.78, 0.65, 0.78, 0.69, 0.64, 0.61, 0.72, 0.67, 0.94, 0.67, 0.65, 0.61)))
_LOWER = dict(zip("abcdefghijklmnopqrstuvwxyz", (
    0.55, 0.57, 0.50, 0.57, 0.55, 0.30, 0.57, 0.56, 0.23, 0.23, 0.50, 0.23, 0.84,
    0.56, 0.56, 0.57, 0.57, 0.34, 0.50, 0.30, 0.56, 0.50, 0.74, 0.50, 0.50, 0.48)))
_SIGNS = {
    " ": 0.25, "!": 0.28, '"': 0.36, "#": 0.56, "$": 0.56, "%": 0.89, "&": 0.67, "'": 0.19, "(": 0.33, ")": 0.33,
    "*": 0.39, "+": 0.58, ",": 0.28, "-": 0.33, ".": 0.28, "/": 0.28, ":": 0.28, ";": 0.28, "<": 0.58, "=": 0.58,
    ">": 0.58, "?": 0.56, "@": 1.0, "[": 0.28, "\\": 0.28, "]": 0.28, "^": 0.47, "_": 0.56, "`": 0.33, "{": 0.33,
    "|": 0.26, "}": 0.33, "~": 0.58, "\u00a0": 0.25, "\u00a9": 0.74, "\u00ae": 0.74, "\u00b0": 0.40,
    "\u00bc": 0.83, "\u00bd": 0.83, "\u00be": 0.83, "\u00c6": 0.94, "\u0152": 1.0, "\u00df": 0.60,
    "\u2013": 0.56, "\u2014": 1.0, "\u2026": 1.0, "\u2030": 1.0, "\u20ac": 0.56, "\u2122": 1.0,
}
_LOWER_SIGNS = {"\u00e6": 0.86, "\u0153": 0.90, "\u00f8": 0.56, "\u0131": 0.23, "\u0138": 0.50, "\u0111": 0.57,
                "\u0127": 0.56, "\u0142": 0.23, "\u014b": 0.56, "\u00fe": 0.57, "\u00f0": 0.56}
_UPPER_SIGNS = {"\u00d8": 0.78, "\u0110": 0.72, "\u0126": 0.72, "\u0141": 0.56, "\u014a": 0.72, "\u00de": 0.65,
                "\u00d0": 0.72}


def default_width(u: int, em: float, cap: float | None, xheight: float | None) -> int:
    """The starting width of an empty glyph for code point u, in font units."""
    ch = chr(u)
    cat = unicodedata.category(ch)
    if cat == "Mn":
        return 0  # combining marks sit on the letter before them
    cap_scale = (cap / (0.7 * em)) if cap and cap > 0 else 1.0
    x_scale = (xheight / (0.5 * em)) if xheight and xheight > 0 else cap_scale
    base = unicodedata.normalize("NFD", ch)[0]
    if ch in _SIGNS:
        part, scale = _SIGNS[ch], cap_scale
    elif ch in _LOWER_SIGNS:
        part, scale = _LOWER_SIGNS[ch], x_scale
    elif ch in _UPPER_SIGNS:
        part, scale = _UPPER_SIGNS[ch], cap_scale
    elif base in _UPPER:
        part, scale = _UPPER[base], cap_scale
    elif base in _LOWER:
        part, scale = _LOWER[base], x_scale
    elif cat == "Lu" or cat == "Lt":
        part, scale = 0.70, cap_scale
    elif cat == "Ll":
        part, scale = 0.56, x_scale
    elif cat == "Nd":
        part, scale = 0.56, cap_scale
    elif unicodedata.east_asian_width(ch) in ("W", "F"):
        part, scale = 1.0, 1.0  # CJK and other full-width characters fill the em
    else:
        part, scale = 0.5, 1.0  # anything else keeps the old half an em
    return round(em * part * scale)
