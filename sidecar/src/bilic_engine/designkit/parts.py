"""The built-in part library. Each part turns evaluated parameters into a Shape.

Parameters are numbers or expressions over the spec's names (see spec.derived_vars),
except the few marked as choices. Defaults are expressions too, so a recipe only
states what differs from the spec.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Callable

from . import geometry as geo


@dataclass
class P:
    default: Any = None          # None = required
    doc: str = ""
    choices: tuple[str, ...] = ()  # non-empty = a string choice, not an expression
    text: bool = False           # a free string (a glyph name)


@dataclass
class PartDef:
    name: str
    doc: str
    params: dict[str, P]
    build: Callable[["PartContext", dict[str, Any]], geo.Shape]
    uses_booleans: bool = False
    extra: dict[str, Any] = field(default_factory=dict)


class PartContext:
    """What a part can reach while it builds: spec values, booleans, and other glyphs' outlines."""

    def __init__(self, names: dict[str, float], booleans: geo.Booleans, glyph_shape: Callable[[str], geo.Shape]):
        self.names = names
        self.booleans = booleans
        self.glyph_shape = glyph_shape

    @property
    def kappa(self) -> float:
        return self.names.get("curve", 0.5523)


LIBRARY: dict[str, PartDef] = {}


def part(part_name: str, doc: str, /, uses_booleans: bool = False, **params: P):
    def deco(fn):
        LIBRARY[part_name] = PartDef(part_name, doc, params, fn, uses_booleans)
        return fn
    return deco


def _diag_width(thickness: float, dx: float, dy: float) -> float:
    """Horizontal width of a stroke with perpendicular `thickness` running dx across dy."""
    if dy <= 0:
        return thickness
    return thickness / math.cos(math.atan(abs(dx) / dy))


# -- straight parts -------------------------------------------------------------------

@part("stem", "Vertical stem: a rectangle from bottom to top, its left edge at x",
      x=P(0, "left edge"), bottom=P("baseline"), top=P("xheight"), width=P("stem", "stem weight"))
def _stem(ctx, a):
    return [geo.rect(a["x"], a["bottom"], a["x"] + a["width"], a["top"])]


@part("bar", "Horizontal bar from x0 to x1. align says whether y is the bar's center, top or bottom",
      x0=P(0), x1=P(None), y=P(None), thickness=P("stem_h"),
      align=P("center", choices=("center", "top", "bottom")))
def _bar(ctx, a):
    t = a["thickness"]
    y0 = {"center": a["y"] - t / 2, "top": a["y"] - t, "bottom": a["y"]}[a["align"]]
    return [geo.rect(a["x0"], y0, a["x1"], y0 + t)]


@part("box", "Rectangle, mostly used with op subtract or intersect to cut other parts",
      x0=P(None), y0=P(None), x1=P(None), y1=P(None))
def _box(ctx, a):
    return [geo.rect(a["x0"], a["y0"], a["x1"], a["y1"])]


@part("diagonal", "Stroke along a centerline from (x0, y0) to (x1, y1), cut flat at both ends. "
      "thickness is measured across the stroke",
      x0=P(None), y0=P(None), x1=P(None), y1=P(None), thickness=P("stem * 0.92"))
def _diagonal(ctx, a):
    x0, y0, x1, y1 = a["x0"], a["y0"], a["x1"], a["y1"]
    if y1 < y0:
        x0, y0, x1, y1 = x1, y1, x0, y0
    h = _diag_width(a["thickness"], x1 - x0, y1 - y0) / 2
    pts = [(x0 - h, y0), (x1 - h, y1), (x1 + h, y1), (x0 + h, y0)]
    return [geo.polygon(pts)]


@part("chevron", "Two diagonals meeting at an apex: V/v with apex bottom, A/Λ with apex top. "
      "bar adds a crossbar at that height (center), ending inside the diagonals",
      x=P(0), width=P(None), bottom=P("baseline"), top=P("xheight"),
      apex=P("bottom", choices=("bottom", "top")), thickness=P("stem * 0.92"),
      bar=P(-1, "crossbar center height; negative = none"), bar_thickness=P("stem_h"))
def _chevron(ctx, a):
    x, w, b, t = a["x"], a["width"], a["bottom"], a["top"]
    hw = a["thickness"]
    for _ in range(4):
        hw = _diag_width(a["thickness"], w / 2 - hw / 2, t - b)
    cx = x + w / 2
    wide, tip = (t, b) if a["apex"] == "bottom" else (b, t)
    left = [(x, wide), (x + hw, wide), (cx + hw / 2, tip), (cx - hw / 2, tip)]
    right = [(x + w - hw, wide), (x + w, wide), (cx + hw / 2, tip), (cx - hw / 2, tip)]
    shape = [geo.polygon(_cw(left)), geo.polygon(_cw(right))]
    if a["bar"] >= 0:
        y = a["bar"]
        frac = (y - wide) / (tip - wide) if tip != wide else 0
        xl = (x + hw / 2) + (cx - x - hw / 2) * frac
        xr = 2 * cx - xl
        bt = a["bar_thickness"]
        shape.append(geo.rect(xl, y - bt / 2, xr, y + bt / 2))
    return shape


def _cw(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
    return pts if area < 0 else pts[::-1]  # negative signed area = clockwise (y up)


@part("polygon", "Closed polygon through points [[x, y], ...]", points=P(None, "list of [x, y] pairs"))
def _polygon(ctx, a):
    return [geo.polygon(_cw([tuple(p) for p in a["points"]]))]


# -- round parts ------------------------------------------------------------------------

@part("bowl", "Round bowl (o, O, the bowls of b d p q): an elliptical ring. side is the thickness at the "
      "left and right, thin at the top and bottom; overshoot extends it past bottom and top",
      x=P(0, "left edge"), bottom=P("baseline"), top=P("xheight"), width=P("o_width"),
      side=P("stem_round"), thin=P("thin"), overshoot=P("overshoot"), stress=P("stress", "counter tilt, degrees"))
def _bowl(ctx, a):
    cx, cy = a["x"] + a["width"] / 2, (a["bottom"] + a["top"]) / 2
    rx, ry = a["width"] / 2, (a["top"] - a["bottom"]) / 2 + a["overshoot"]
    irx, iry = rx - a["side"], ry - a["thin"]
    outer = geo.ellipse(cx, cy, rx, ry, ctx.kappa, clockwise=True)
    if irx <= 1 or iry <= 1:
        return [outer]
    inner = geo.ellipse(cx, cy, irx, iry, ctx.kappa, clockwise=False)
    if a["stress"]:
        inner = geo.transform([inner], geo.rotate_about(cx, cy, -a["stress"]))[0]
    return [outer, inner]


@part("arc", "Part of an elliptical ring (hooks of f j g J, the curves of s S U and the bowls of B D P R). "
      "The ellipse is placed like a bowl (x, bottom, top, width); start and end are angles in degrees, "
      "counter-clockwise from 3 o'clock (90 top, 180 left, 270 bottom, 360 right again), and the stroke runs "
      "counter-clockwise from start to end. side is the thickness at the left and right, thin at the top and "
      "bottom. cut shapes both ends: radial (towards the centre), horizontal or vertical",
      uses_booleans=True,
      x=P(0, "left edge of the full ellipse"), bottom=P("baseline"), top=P("xheight"), width=P("o_width"),
      side=P("stem_round"), thin=P("thin"), overshoot=P("overshoot"),
      start=P(0, "degrees"), end=P(180, "degrees"),
      cut=P("radial", choices=("radial", "horizontal", "vertical")))
def _arc(ctx, a):
    cx, cy = a["x"] + a["width"] / 2, (a["bottom"] + a["top"]) / 2
    rx, ry = a["width"] / 2, (a["top"] - a["bottom"]) / 2 + a["overshoot"]
    irx, iry = rx - a["side"], ry - a["thin"]
    ring = [geo.ellipse(cx, cy, rx, ry, ctx.kappa, clockwise=True)]
    if irx > 1 and iry > 1:
        ring.append(geo.ellipse(cx, cy, irx, iry, ctx.kappa, clockwise=False))
    start, end = a["start"], a["end"]
    while end <= start:
        end += 360
    if end - start >= 359.5:
        return ring
    far = 4 * max(rx, ry) + 100

    def at(deg: float, r: float) -> tuple[float, float]:
        t = math.radians(deg)
        return cx + r * math.cos(t), cy + r * math.sin(t)

    def end_cut(deg: float) -> list[tuple[float, float]]:
        """Points from the counter to far outside along the cut at one end (inner point first)."""
        if a["cut"] == "radial":
            return [at(deg, far)]
        t = math.radians(deg)
        c, s = math.cos(t), math.sin(t)
        # The cut passes through the middle of the stroke at this angle.
        mx, my = cx + (rx - a["side"] / 2) * c, cy + (ry - a["thin"] / 2) * s
        if a["cut"] == "horizontal":
            sign = 1 if c >= 0 else -1
            k = (my - cy) / iry if iry > 1 else 1
            inner_x = cx + sign * irx * math.sqrt(max(0.0, 1 - k * k)) if abs(k) < 1 else cx
            return [(inner_x, my), (cx + sign * far, my)]
        sign = 1 if s >= 0 else -1
        k = (mx - cx) / irx if irx > 1 else 1
        inner_y = cy + sign * iry * math.sqrt(max(0.0, 1 - k * k)) if abs(k) < 1 else cy
        return [(mx, inner_y), (mx, cy + sign * far)]

    steps = max(2, math.ceil((end - start) / 20))
    sweep = [at(start + (end - start) * i / steps, far) for i in range(steps + 1)]
    wedge: list[tuple[float, float]] = []
    for p in [(cx, cy)] + end_cut(start) + sweep + end_cut(end)[::-1]:
        if not wedge or math.dist(p, wedge[-1]) > 0.01:
            wedge.append(p)
    return ctx.booleans.intersect(ring, [geo.polygon(_cw(wedge))])


@part("ellipse", "Solid ellipse", cx=P(None), cy=P(None), rx=P(None), ry=P(None))
def _ellipse(ctx, a):
    return [geo.ellipse(a["cx"], a["cy"], a["rx"], a["ry"], ctx.kappa)]


@part("arch", "Shoulder and right leg of n h m: the upper half of a ring springing from the left stem at "
      "join * top, then a stem down to bottom. width is outer, from the left stem's left edge",
      uses_booleans=True,
      x=P(0), width=P("n_width"), top=P("xheight"), bottom=P("baseline"), join=P(0.55, "spring height as a fraction of top"),
      stem=P("stem"), thin=P("thin"), overshoot=P("overshoot"))
def _arch(ctx, a):
    x, w, top = a["x"], a["width"], a["top"]
    ys = top * a["join"]
    cx, rx = x + w / 2, w / 2
    ry = top + a["overshoot"] - ys
    ring = [geo.ellipse(cx, ys, rx, ry, ctx.kappa, True)]
    if rx - a["stem"] > 1 and ry - a["thin"] > 1:
        ring.append(geo.ellipse(cx, ys, rx - a["stem"], ry - a["thin"], ctx.kappa, False))
    upper = ctx.booleans.intersect(ring, [geo.rect(x - 1, ys, x + w + 1, top + a["overshoot"] + 1)])
    leg = [geo.rect(x + w - a["stem"], a["bottom"], x + w, ys + 1)]
    return upper + leg


@part("dot", "Dot of i and j, centered at (cx, cy)", cx=P(None), cy=P(None), size=P("stem * 1.15"),
      shape=P("round", choices=("round", "square")))
def _dot(ctx, a):
    r = a["size"] / 2
    if a["shape"] == "square":
        return [geo.rect(a["cx"] - r, a["cy"] - r, a["cx"] + r, a["cy"] + r)]
    return [geo.ellipse(a["cx"], a["cy"], r, r, 0.5523)]


# -- references -----------------------------------------------------------------------

@part("glyph", "Another glyph's built outline (it is built first), optionally mirrored, rotated 180 degrees "
      "or flipped, then moved by dx/dy. Mirroring and rotation keep the outline in place",
      name=P(None, "glyph name", text=True),
      transform=P("none", choices=("none", "mirror", "rotate180", "flip")), dx=P(0), dy=P(0))
def _glyph_ref(ctx, a):
    shape = ctx.glyph_shape(a["name"])
    box = geo.bounds(shape)
    if box is None:
        return []
    x0, y0, x1, y1 = box
    m = {
        "none": (1, 0, 0, 1, 0, 0),
        "mirror": (-1, 0, 0, 1, x0 + x1, 0),
        "flip": (1, 0, 0, -1, 0, y0 + y1),
        "rotate180": (-1, 0, 0, -1, x0 + x1, y0 + y1),
    }[a["transform"]]
    xx, xy, yx, yy, dx, dy = m
    return geo.transform(shape, (xx, xy, yx, yy, dx + a["dx"], dy + a["dy"]))


def describe() -> list[dict[str, Any]]:
    out = []
    for p in LIBRARY.values():
        out.append({
            "name": p.name, "doc": p.doc, "builtin": True,
            "params": {
                k: {"default": v.default, "required": v.default is None, "doc": v.doc,
                    **({"choices": list(v.choices)} if v.choices else {}), **({"text": True} if v.text else {})}
                for k, v in p.params.items()
            },
        })
    return out
