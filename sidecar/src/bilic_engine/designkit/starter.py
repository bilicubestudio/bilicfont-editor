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


def _arc(**kw: Any) -> dict[str, Any]:
    return {"part": "arc", **kw}


def _diag(x0: Any, y0: Any, x1: Any, y1: Any, **kw: Any) -> dict[str, Any]:
    return {"part": "diagonal", "x0": x0, "y0": y0, "x1": x1, "y1": y1, **kw}


def _clip(x1: str, top: str, bottom: Any = 0) -> dict[str, Any]:
    """Cut away whatever pokes out of the glyph's box (the flat ends of diagonals)."""
    return {"part": "box", "op": "intersect", "x0": 0, "y0": bottom, "x1": x1, "y1": top}


def _half_bowl(name: str, bottom: str, top: str) -> dict[str, Any]:
    """Right half of a ring joined to bars at its top and bottom (B D P R). Uses the vars
    <name>_c (where the curve starts) and <name>_r (its horizontal radius)."""
    return _arc(x=f"{name}_c - {name}_r", width=f"{name}_r * 2", bottom=bottom, top=top,
                side="stem * 0.96", thin="stem_h", overshoot=0, start=270, end=450)


def _s_curve(w: str, height: str, side: str) -> list[dict[str, Any]]:
    """Two stacked arcs sharing a horizontal spine (s, S). The upper bowl is a little narrower.
    The arcs butt at the middle of the spine; a short block 1.5 units fuller than the spine covers the
    join, so the overlap removal never meets coincident or tangent edges."""
    o, t = "overshoot", "spine"
    mid = f"{height} * 0.52"
    upper_bottom = f"{mid} + {o} - {t} / 2"
    lower_top = f"{mid} - {o} + {t} / 2"
    return [
        _arc(x=f"{w} * 0.045", width=f"{w} * 0.91", bottom=upper_bottom, top=height, side=side, thin=t,
             start="12 + 42 * aperture", end=270),
        _arc(x=0, width=w, bottom=0, top=lower_top, side=side, thin=t,
             start="192 + 42 * aperture", end=450),
        {"part": "box", "x0": f"{w} / 2 - {t} * 0.75", "x1": f"{w} / 2 + {t} * 0.75",
         "y0": f"{mid} - {t} / 2 - 1.5", "y1": f"{mid} + {t} / 2 + 1.5"},
    ]


STARTER.update({
    # -- lowercase ---------------------------------------------------------------
    "a": {"unicode": 0x61, "class": "lower", "shape": "mixed",
          "vars": {"aw": "o_width * 0.95"},
          "parts": [{"part": "bowl", "width": "aw"}, _stem(x="aw - stem", top="xheight")],
          "spacing": {"left": "round", "right": "straight"}},
    "g": {"unicode": 0x67, "class": "lower", "shape": "mixed",
          "vars": {"aw": "o_width * 0.95"},
          "parts": [
              {"part": "bowl", "width": "aw"},
              _stem(x="aw - stem", bottom="descender * 0.5 - 2", top="xheight"),
              _arc(x=0, width="aw", bottom="descender", top=0, side="stem", start=200, end=360),
          ],
          "spacing": {"left": "round", "right": "straight"}},
    "j": {"unicode": 0x6A, "class": "lower", "shape": "straight",
          "vars": {"jw": "stem * 3.4"},
          "parts": [
              _stem(x="jw - stem", bottom="descender * 0.5 - 2", top="xheight"),
              _arc(x=0, width="jw", bottom="descender", top=0, side="stem", start=205, end=360),
              {"part": "dot", "cx": "jw - stem / 2",
               "cy": "max(xheight + stem * 1.3, (xheight + ascender) / 2 + stem * 0.3)"},
          ],
          "spacing": {"left": "sb_diagonal", "right": "straight"}},
    "f": {"unicode": 0x66, "class": "lower", "shape": "straight",
          "vars": {"fw": "stem * 3.6", "fh": "stem * 3.6"},
          "parts": [
              _stem(top="ascender - fh / 2 + 2"),
              _arc(x=0, width="fw", bottom="ascender - fh", top="ascender", side="stem", start=40, end=180),
              _bar(x0="-stem * 0.9", x1="stem * 2.1", y="xheight", align="top"),
          ],
          "spacing": {"left": "sb_diagonal", "right": "sb_diagonal"}},
    "t": {"unicode": 0x74, "class": "lower", "shape": "straight",
          "parts": [
              _stem(top="xheight + (ascender - xheight) * 0.62"),
              _bar(x0="-stem * 0.9", x1="stem * 1.95", y="xheight", align="top"),
          ],
          "spacing": {"left": "sb_diagonal", "right": "sb_diagonal"}},
    "k": {"unicode": 0x6B, "class": "lower", "shape": "diagonal",
          "vars": {"kw": "xheight * 0.78 * width + stem * 0.6"},
          "parts": [
              _diag("stem * 0.5", "xheight * 0.22", "kw - stem * 0.55", "xheight", thickness="stem * 0.9"),
              _diag("stem * 0.5 + 0.38 * (kw - stem * 1.05)", "xheight * 0.516", "kw - stem * 0.5", 0, thickness="stem * 0.92"),
              _clip("kw", "xheight"),
              _stem(top="ascender"),
          ],
          "spacing": {"left": "straight", "right": "diagonal"}},
    "s": {"unicode": 0x73, "class": "lower", "shape": "round",
          "vars": {"sw": "o_width * 0.76", "spine": "max(thin, stem_h * 0.96)"},
          "parts": _s_curve("sw", "xheight", "stem_round * 0.9"),
          "spacing": {"left": "sb_round * 0.9", "right": "sb_round * 0.9"}},
    "y": {"unicode": 0x79, "class": "lower", "shape": "diagonal",
          "vars": {"yw": "xheight * 0.95 * width + stem * 0.5", "tail": "(yw / 2 - stem * 0.5) * -descender / xheight"},
          "parts": [
              _diag("stem * 0.5", "xheight", "yw / 2", 0),
              _diag("yw - stem * 0.5", "xheight", "yw / 2 - tail", "descender"),
          ]},
    # -- uppercase ---------------------------------------------------------------
    "B": {"unicode": 0x42, "class": "upper", "shape": "mixed",
          "vars": {"mid": "cap * 0.54", "up_r": "cap * 0.25 * width", "up_c": "stem + cap * 0.17 * width",
                   "lo_r": "cap * 0.28 * width", "lo_c": "stem + cap * 0.19 * width"},
          "parts": [
              _stem(top="cap"),
              _bar(x1="up_c + 2", y="cap", align="top"),
              _bar(x1="max(up_c, lo_c) + 2", y="mid"),
              _bar(x1="lo_c + 2", y=0, align="bottom"),
              _half_bowl("up", "mid - stem_h / 2", "cap"),
              _half_bowl("lo", 0, "mid + stem_h / 2"),
          ]},
    "D": {"unicode": 0x44, "class": "upper", "shape": "mixed",
          "vars": {"d_r": "cap * 0.4 * width", "d_c": "stem + cap * 0.22 * width"},
          "parts": [
              _stem(top="cap"),
              _bar(x1="d_c + 2", y="cap", align="top"),
              _bar(x1="d_c + 2", y=0, align="bottom"),
              _half_bowl("d", 0, "cap"),
          ]},
    "P": {"unicode": 0x50, "class": "upper", "shape": "mixed",
          "vars": {"low": "cap * 0.4", "p_r": "cap * 0.29 * width", "p_c": "stem + cap * 0.17 * width"},
          "parts": [
              _stem(top="cap"),
              _bar(x1="p_c + 2", y="cap", align="top"),
              _bar(x1="p_c + 2", y="low", align="bottom"),
              _half_bowl("p", "low", "cap"),
          ]},
    "R": {"unicode": 0x52, "class": "upper", "shape": "mixed",
          "vars": {"low": "cap * 0.42", "p_r": "cap * 0.28 * width", "p_c": "stem + cap * 0.17 * width",
                   "rw": "p_c + p_r + stem * 0.1"},
          "parts": [
              _diag("p_c + p_r * 0.2", "low + stem_h * 0.5", "rw - stem * 0.5", 0, thickness="stem * 0.95"),
              _clip("rw", "cap"),
              _stem(top="cap"),
              _bar(x1="p_c + 2", y="cap", align="top"),
              _bar(x1="p_c + 2", y="low", align="bottom"),
              _half_bowl("p", "low", "cap"),
          ],
          "spacing": {"left": "straight", "right": "diagonal"}},
    "G": {"unicode": 0x47, "class": "upper", "shape": "round",
          "vars": {"gw": "O_width", "bar_y": "cap * 0.46"},
          "parts": [
              {"part": "bowl", "top": "cap", "width": "gw"},
              {"part": "box", "op": "subtract", "x0": "gw * 0.55", "x1": "gw + 50",
               "y0": "bar_y", "y1": "cap * (0.64 + 0.22 * aperture)"},
              _bar(x0="gw * 0.54", x1="gw", y="bar_y", align="top"),
              _stem(x="gw - stem_round", bottom="cap * 0.12", top="bar_y"),
          ],
          "spacing": {"left": "round", "right": "sb_round * 1.1"}},
    "J": {"unicode": 0x4A, "class": "upper", "shape": "straight",
          "vars": {"jw": "cap * 0.5 * width + stem * 0.5", "jy": "cap * 0.3"},
          "parts": [
              _stem(x="jw - stem", bottom="jy - 2", top="cap"),
              _arc(x=0, width="jw", bottom=0, top="jy * 2", side="stem", start=195, end=360),
          ],
          "spacing": {"left": "sb_round * 0.8", "right": "straight"}},
    "U": {"unicode": 0x55, "class": "upper", "shape": "straight",
          "vars": {"uw": "H_width * 0.98", "uy": "cap * 0.36"},
          "parts": [
              _stem(bottom="uy - 2", top="cap"),
              _stem(x="uw - stem", bottom="uy - 2", top="cap"),
              _arc(x=0, width="uw", bottom=0, top="uy * 2", side="stem", start=180, end=360),
          ]},
    "S": {"unicode": 0x53, "class": "upper", "shape": "round",
          "vars": {"sw": "O_width * 0.7", "spine": "max(thin, stem_h * 0.98)"},
          "parts": _s_curve("sw", "cap", "stem_round * 0.92"),
          "spacing": {"left": "sb_round * 0.9", "right": "sb_round * 0.9"}},
    "K": {"unicode": 0x4B, "class": "upper", "shape": "diagonal",
          "vars": {"kw": "cap * 0.62 * width + stem"},
          "parts": [
              _diag("stem * 0.6", "cap * 0.26", "kw - stem * 0.5", "cap", thickness="stem * 0.92"),
              _diag("stem * 0.6 + 0.36 * (kw - stem * 1.1)", "cap * 0.526", "kw - stem * 0.45", 0, thickness="stem * 0.95"),
              _clip("kw", "cap"),
              _stem(top="cap"),
          ],
          "spacing": {"left": "straight", "right": "diagonal"}},
    "M": {"unicode": 0x4D, "class": "upper", "shape": "diagonal", "spacing": {"left": "straight", "right": "straight"},
          "vars": {"mw": "cap * 0.74 * width + stem * 2"},
          "parts": [
              _diag("stem * 0.55", "cap", "mw / 2", 0, thickness="stem * 0.86"),
              _diag("mw - stem * 0.55", "cap", "mw / 2", 0, thickness="stem * 0.86"),
              _clip("mw", "cap"),
              _stem(top="cap"),
              _stem(x="mw - stem", top="cap"),
          ]},
    "N": {"unicode": 0x4E, "class": "upper", "shape": "diagonal", "spacing": {"left": "straight", "right": "straight"},
          "vars": {"nw": "H_width"},
          "parts": [
              _diag("stem * 0.55", "cap", "nw - stem * 0.55", 0, thickness="stem * 0.9"),
              _clip("nw", "cap"),
              _stem(top="cap"),
              _stem(x="nw - stem", top="cap"),
          ]},
    "W": {"unicode": 0x57, "class": "upper", "shape": "diagonal",
          "vars": {"vw": "cap * 0.5 * width + stem * 0.6"},
          "parts": [
              {"part": "chevron", "width": "vw", "top": "cap", "thickness": "stem * 0.85"},
              {"part": "chevron", "x": "vw - stem", "width": "vw", "top": "cap", "thickness": "stem * 0.85"},
          ]},
    "X": {"unicode": 0x58, "class": "upper", "shape": "diagonal",
          "vars": {"xw": "cap * 0.66 * width + stem * 0.5"},
          "parts": [
              _diag("stem * 0.5", 0, "xw - stem * 0.5", "cap"),
              _diag("xw - stem * 0.5", 0, "stem * 0.5", "cap"),
          ]},
    "Y": {"unicode": 0x59, "class": "upper", "shape": "diagonal",
          "vars": {"yw": "cap * 0.66 * width + stem * 0.5", "ym": "cap * 0.44"},
          "parts": [
              _diag("stem * 0.5", "cap", "yw / 2", "ym"),
              _diag("yw - stem * 0.5", "cap", "yw / 2", "ym"),
              _stem(x="(yw - stem) / 2", top="ym + stem * 0.35"),
          ]},
    "Z": {"unicode": 0x5A, "class": "upper", "shape": "diagonal",
          "vars": {"zw": "cap * 0.6 * width + stem * 0.3"},
          "parts": [
              _bar(x1="zw", y=0, align="bottom"),
              _bar(x0="zw * 0.03", x1="zw * 0.97", y="cap", align="top"),
              _diag("stem * 0.55", "stem_h * 0.5", "zw - stem * 0.55", "cap - stem_h * 0.5"),
              _clip("zw", "cap"),
          ],
          "spacing": {"left": "sb_diagonal * 1.5", "right": "sb_diagonal * 1.5"}},
    "Q": {"unicode": 0x51, "class": "upper", "shape": "round",
          "parts": [
              {"part": "bowl", "top": "cap", "width": "O_width"},
              _diag("O_width * 0.56", "cap * 0.22", "O_width * 0.9", "-cap * 0.06", thickness="stem * 0.9"),
          ]},
})
