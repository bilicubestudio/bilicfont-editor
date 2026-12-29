"""Starter recipes: a small sans serif built entirely from the spec.

They show the construction graph the AI and the user extend: n -> m, h, u, r;
o -> c, e, and with a stem b d p q; H -> I L E F T; O -> C; V -> A.
"""

from __future__ import annotations

from typing import Any


def _stem(**kw: Any) -> dict[str, Any]:
    return {"part": "stem", **kw}


def _bar(**kw: Any) -> dict[str, Any]:
    return {"part": "bar", **kw}


def _opening(width: str, height: str) -> dict[str, Any]:
    """Cut on the right side of a bowl, sized by the aperture."""
    return {"part": "box", "op": "subtract",
            "x0": f"{width} * 0.55", "x1": f"{width} + 50",
            "y0": f"{height} * (0.38 - 0.25 * aperture)", "y1": f"{height} * (0.62 + 0.25 * aperture)"}


STARTER: dict[str, dict[str, Any]] = {
    # -- uppercase ---------------------------------------------------------------
    "H": {"unicode": 0x48, "class": "upper", "shape": "straight", "parts": [
        _stem(top="cap"),
        _stem(x="stem + counter_H", top="cap"),
        _bar(x1="H_width", y="cap * 0.5"),
    ]},
    "I": {"unicode": 0x49, "class": "upper", "shape": "straight", "parts": [_stem(top="cap")]},
    "L": {"unicode": 0x4C, "class": "upper", "shape": "straight",
          "vars": {"w": "cap * 0.44 * width + stem * 0.5"},
          "parts": [_stem(top="cap"), _bar(x1="w", y=0, align="bottom")],
          "spacing": {"right": "sb_straight * 0.4"}},
    "E": {"unicode": 0x45, "class": "upper", "shape": "straight",
          "vars": {"w": "cap * 0.46 * width + stem * 0.5"},
          "parts": [
              _stem(top="cap"),
              _bar(x1="w", y=0, align="bottom"),
              _bar(x1="w * 0.9", y="cap * 0.5"),
              _bar(x1="w * 0.97", y="cap", align="top"),
          ],
          "spacing": {"right": "sb_straight * 0.5"}},
    "F": {"unicode": 0x46, "class": "upper", "shape": "straight",
          "vars": {"w": "cap * 0.44 * width + stem * 0.5"},
          "parts": [_stem(top="cap"), _bar(x1="w * 0.9", y="cap * 0.47"), _bar(x1="w", y="cap", align="top")],
          "spacing": {"right": "sb_straight * 0.4"}},
    "T": {"unicode": 0x54, "class": "upper", "shape": "straight",
          "vars": {"w": "cap * 0.56 * width + stem"},
          "parts": [_stem(x="(w - stem) / 2", top="cap"), _bar(x1="w", y="cap", align="top")],
          "spacing": {"left": "sb_diagonal", "right": "sb_diagonal"}},
    "O": {"unicode": 0x4F, "class": "upper", "shape": "round", "parts": [
        {"part": "bowl", "top": "cap", "width": "O_width"},
    ]},
    "C": {"unicode": 0x43, "class": "upper", "shape": "round", "parts": [
        {"part": "bowl", "top": "cap", "width": "O_width"},
        _opening("O_width", "cap"),
    ], "spacing": {"right": "sb_diagonal * 2"}},
    "V": {"unicode": 0x56, "class": "upper", "shape": "diagonal", "parts": [
        {"part": "chevron", "width": "cap * 0.66 * width + stem", "top": "cap"},
    ]},
    "A": {"unicode": 0x41, "class": "upper", "shape": "diagonal", "parts": [
        {"part": "chevron", "width": "cap * 0.66 * width + stem", "top": "cap", "apex": "top", "bar": "cap * 0.3"},
    ]},
    # -- lowercase ---------------------------------------------------------------
    "n": {"unicode": 0x6E, "class": "lower", "shape": "straight", "parts": [
        _stem(top="xheight"),
        {"part": "arch", "width": "n_width"},
    ]},
    "h": {"unicode": 0x68, "class": "lower", "shape": "straight", "parts": [
        _stem(top="ascender"),
        {"part": "arch", "width": "n_width"},
    ]},
    "m": {"unicode": 0x6D, "class": "lower", "shape": "straight",
          "vars": {"aw": "stem * 2 + counter_n * 0.82"},
          "parts": [
              _stem(top="xheight"),
              {"part": "arch", "width": "aw"},
              {"part": "arch", "x": "aw - stem", "width": "aw"},
          ]},
    "u": {"unicode": 0x75, "class": "lower", "shape": "straight", "parts": [
        {"part": "glyph", "name": "n", "transform": "rotate180"},
    ]},
    "r": {"unicode": 0x72, "class": "lower", "shape": "straight", "parts": [
        _stem(top="xheight"),
        {"part": "arch", "width": "n_width * 0.78", "bottom": "xheight * 0.55"},
    ], "spacing": {"right": "sb_diagonal"}},
    "o": {"unicode": 0x6F, "class": "lower", "shape": "round", "parts": [{"part": "bowl"}]},
    "c": {"unicode": 0x63, "class": "lower", "shape": "round", "parts": [
        {"part": "bowl"},
        _opening("o_width", "xheight"),
    ], "spacing": {"right": "sb_diagonal * 2"}},
    "e": {"unicode": 0x65, "class": "lower", "shape": "round",
          "vars": {"bar_y": "xheight * 0.52"},
          "parts": [
              {"part": "bowl"},
              {"part": "box", "op": "subtract", "x0": "o_width * (0.5 + 0.35 * (1 - aperture))", "x1": "o_width + 50",
               "y0": "-overshoot - 50", "y1": "bar_y - thin / 2"},
              _bar(x0="stem * 0.5", x1="o_width - stem * 0.5", y="bar_y", thickness="thin"),
          ], "spacing": {"right": "sb_round * 0.8"}},
    "b": {"unicode": 0x62, "class": "lower", "shape": "mixed", "parts": [
        _stem(top="ascender"),
        {"part": "bowl", "x": "stem - stem_round"},
    ]},
    "d": {"unicode": 0x64, "class": "lower", "shape": "mixed", "parts": [
        {"part": "glyph", "name": "b", "transform": "mirror"},
    ], "spacing": {"left": "round", "right": "straight"}},
    "p": {"unicode": 0x70, "class": "lower", "shape": "mixed", "parts": [
        _stem(bottom="descender", top="xheight"),
        {"part": "bowl", "x": "stem - stem_round"},
    ]},
    "q": {"unicode": 0x71, "class": "lower", "shape": "mixed", "parts": [
        {"part": "glyph", "name": "p", "transform": "mirror"},
    ], "spacing": {"left": "round", "right": "straight"}},
    "l": {"unicode": 0x6C, "class": "lower", "shape": "straight", "parts": [_stem(top="ascender")]},
    "i": {"unicode": 0x69, "class": "lower", "shape": "straight", "parts": [
        _stem(top="xheight"),
        {"part": "dot", "cx": "stem / 2", "cy": "max(xheight + stem * 1.3, (xheight + ascender) / 2 + stem * 0.3)"},
    ]},
    "v": {"unicode": 0x76, "class": "lower", "shape": "diagonal", "parts": [
        {"part": "chevron", "width": "xheight * 0.95 * width + stem * 0.5"},
    ]},
    "w": {"unicode": 0x77, "class": "lower", "shape": "diagonal",
          "vars": {"vw": "xheight * 0.72 * width + stem * 0.5"},
          "parts": [
              {"part": "chevron", "width": "vw", "thickness": "stem * 0.85"},
              {"part": "chevron", "x": "vw - stem", "width": "vw", "thickness": "stem * 0.85"},
          ]},
    "x": {"unicode": 0x78, "class": "lower", "shape": "diagonal",
          "vars": {"xw": "xheight * 0.85 * width + stem * 0.5"},
          "parts": [
              {"part": "diagonal", "x0": "stem * 0.5", "y0": 0, "x1": "xw - stem * 0.5", "y1": "xheight"},
              {"part": "diagonal", "x0": "xw - stem * 0.5", "y0": 0, "x1": "stem * 0.5", "y1": "xheight"},
          ]},
    "z": {"unicode": 0x7A, "class": "lower", "shape": "diagonal",
          "vars": {"zw": "xheight * 0.8 * width"},
          "parts": [
              _bar(x1="zw", y=0, align="bottom"),
              _bar(x0="zw * 0.04", x1="zw * 0.96", y="xheight", align="top"),
              {"part": "diagonal", "x0": "stem * 0.55", "y0": "stem_h * 0.5",
               "x1": "zw - stem * 0.55", "y1": "xheight - stem_h * 0.5"},
          ],
          "spacing": {"left": "sb_diagonal * 1.5", "right": "sb_diagonal * 1.5"}},
    "space": {"unicode": 0x20, "class": "space", "shape": "none", "parts": [], "width": "xheight * 0.48"},
}
