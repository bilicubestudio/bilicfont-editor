"""Transform many glyphs (M17.12): a list of steps (move, scale, rotate, skew, flip, 3D rotation) applied in order
around each glyph's origin, its centre or a point, with options to transform the width, the kerning and the
background too and to round the result. One undo step for all the glyphs."""

from __future__ import annotations

import builtins
import math
from typing import Any

from .component_commands import _apply as _apply_outline, _state as _outline_state
from .glyph_commands import _commit, _glyph, _restore, _snapshot
from .registry import EngineError, Param, command
from .session import OpenFont, Session

OPS = ("move", "scale", "rotate", "skew", "flip", "rotate3d")
ORIGINS = ("origin", "center")
IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def compose(m1: tuple, m2: tuple) -> tuple:
    """m1 then m2, as FontForge matrices (xx, xy, yx, yy, dx, dy): x' = xx·x + yx·y + dx, y' = xy·x + yy·y + dy."""
    a1, b1, c1, d1, e1, f1 = m1
    a2, b2, c2, d2, e2, f2 = m2
    return (a1 * a2 + b1 * c2, a1 * b2 + b1 * d2, c1 * a2 + d1 * c2, c1 * b2 + d1 * d2,
            e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2)


def _num(step: dict, key: str, default: float) -> float:
    v = step.get(key, default)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise EngineError(f"{step.get('op')}: {key} must be a number", "invalid_params")
    return float(v)


def step_matrix(step: Any) -> tuple:
    """One step as a matrix around (0, 0). move: dx, dy. scale: x, y in percent. rotate: angle (degrees,
    counter-clockwise). skew: x, y in degrees. flip: axis horizontal (mirror left-right) or vertical. rotate3d: x, y in
    degrees, turning the glyph about the horizontal and vertical axes and looking at it straight on."""
    if not isinstance(step, dict) or step.get("op") not in OPS:
        raise EngineError(f"each step is {{op: {', '.join(OPS)}, ...}}", "invalid_params")
    op = step["op"]
    if op == "move":
        return (1.0, 0.0, 0.0, 1.0, _num(step, "dx", 0), _num(step, "dy", 0))
    if op == "scale":
        x = _num(step, "x", 100) / 100
        y = _num(step, "y", x * 100) / 100
        if x == 0 or y == 0:
            raise EngineError("scale: 0% would flatten the glyphs", "invalid_params")
        return (x, 0.0, 0.0, y, 0.0, 0.0)
    if op == "rotate":
        r = math.radians(_num(step, "angle", 0))
        return (math.cos(r), math.sin(r), -math.sin(r), math.cos(r), 0.0, 0.0)
    if op == "skew":
        return (1.0, math.tan(math.radians(_num(step, "y", 0))), math.tan(math.radians(_num(step, "x", 0))), 1.0, 0.0, 0.0)
    if op == "flip":
        axis = step.get("axis", "horizontal")
        if axis not in ("horizontal", "vertical"):
            raise EngineError("flip: axis is horizontal or vertical", "invalid_params")
        return (-1.0, 0.0, 0.0, 1.0, 0.0, 0.0) if axis == "horizontal" else (1.0, 0.0, 0.0, -1.0, 0.0, 0.0)
    # rotate3d: about the x axis by x°, then about the y axis by y°, projected straight onto the page.
    ax, ay = math.radians(_num(step, "x", 0)), math.radians(_num(step, "y", 0))
    if abs(math.cos(ax)) < 1e-6 or abs(math.cos(ay)) < 1e-6:
        raise EngineError("rotate3d: 90° would turn the glyphs edge-on", "invalid_params")
    return (math.cos(ay), 0.0, math.sin(ax) * math.sin(ay), math.cos(ax), 0.0, 0.0)


def steps_matrix(steps: Any) -> tuple:
    if not isinstance(steps, list) or not steps:
        raise EngineError("steps must be a list of at least one step", "invalid_params")
    m = IDENTITY
    for s in steps:
        m = compose(m, step_matrix(s))
    return m


def inverse(m: tuple) -> tuple:
    a, b, c, d, e, f = m
    det = a * d - b * c
    ia, ib, ic, id_ = d / det, -b / det, -c / det, a / det
    return (ia, ib, ic, id_, -(e * ia + f * ic), -(e * ib + f * id_))


def around(m: tuple, ox: float, oy: float) -> tuple:
    return compose(compose((1.0, 0.0, 0.0, 1.0, -ox, -oy), m), (1.0, 0.0, 0.0, 1.0, ox, oy))


def _pairs(glyph) -> list[tuple]:
    return [p for p in glyph.getPosSub("*") if p[1] == "Pair"]


def _set_pairs(glyph, pairs: list[tuple]) -> None:
    for sub in {p[0] for p in _pairs(glyph)} | {p[0] for p in pairs}:
        glyph.removePosSub(sub)
    for p in pairs:
        glyph.addPosSub(p[0], *p[2:])


def _state(glyph) -> dict[str, Any]:
    return {**_outline_state(glyph), "background": _snapshot(glyph, "Back"), "width": glyph.width, "pairs": _pairs(glyph)}


def _put(session: Session, entry: OpenFont, name: str, st: dict[str, Any]) -> None:
    _apply_outline(session, entry, name, st)
    _restore(session, entry, name, st["background"])
    g = entry.font[name]
    g.width = st["width"]
    _set_pairs(g, st["pairs"])


def _kern_classes(font) -> dict[str, tuple]:
    out = {}
    for lookup in font.gpos_lookups:
        for sub in font.getLookupSubtables(lookup):
            if font.isKerningClass(sub):
                out[sub] = font.getKerningClass(sub)
    return out


def _put_classes(font, classes: dict[str, tuple]) -> None:
    for sub, (first, second, offsets) in classes.items():
        font.alterKerningClass(sub, first, second, offsets)


def _scale_pair(p: tuple, k: float) -> tuple:
    sub, kind, other, x1, y1, xa1, ya1, x2, y2, xa2, ya2 = p
    return (sub, kind, other, round(x1 * k), y1, round(xa1 * k), ya1, round(x2 * k), y2, round(xa2 * k), ya2)


@command(
    "glyphs.transform",
    "Transform whole glyphs (outline, components, anchors) by a list of steps applied in order, one undo step. "
    "Steps: {op: move, dx, dy}, {op: scale, x, y} (percent), {op: rotate, angle} (degrees, counter-clockwise), "
    "{op: skew, x, y} (degrees), {op: flip, axis: horizontal|vertical}, {op: rotate3d, x, y} (degrees about the "
    "horizontal and vertical axes, seen straight on). origin: origin (each glyph's 0,0, default), center (each "
    "glyph's outline centre) or [x, y]. width: transform the advance width too (default true). kerning: scale the "
    "glyphs' kerning pairs by the horizontal scale, and kerning classes too when every glyph is transformed. "
    "background: transform the background layer too. round: whole units (default true)",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, True, "glyph names"), steps=Param(list),
    origin=Param(object, False, "origin, center or [x, y]"),
    width=Param(bool, False, "default true"), kerning=Param(bool, False, "default false"),
    background=Param(bool, False, "default false"), round=Param(bool, False, "default true"),
)
def glyphs_transform(session: Session, fontId: str, glyphs: list, steps: list, origin: Any = "origin",
                     width: bool = True, kerning: bool = False, background: bool = False,
                     round: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    names = list(dict.fromkeys(n for n in glyphs if isinstance(n, str)))
    if not names:
        raise EngineError("glyphs must name at least one glyph", "invalid_params")
    for n in names:
        _glyph(entry, n)
    if isinstance(origin, list):
        if len(origin) != 2 or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in origin):
            raise EngineError("origin [x, y] must be two numbers", "invalid_params")
    elif origin not in ORIGINS:
        raise EngineError("origin is origin, center or [x, y]", "invalid_params")
    m = steps_matrix(steps)
    if all(abs(a - b) < 1e-12 for a, b in zip(m, IDENTITY)):
        raise EngineError("these steps leave the glyphs as they are", "nothing_to_do")
    mirror = m[0] * m[3] - m[1] * m[2] < 0
    all_glyphs = set(names) >= {g.glyphname for g in font.glyphs()}
    classes_before = _kern_classes(font) if kerning and all_glyphs else {}

    before = {n: _state(font[n]) for n in names}
    # Each glyph's matrix around its own origin, worked out before any glyph changes (a centre counts components).
    mats: dict[str, tuple] = {}
    for n in names:
        if origin == "center":
            x0, y0, x1, y1 = font[n].boundingBox()
            mats[n] = around(m, (x0 + x1) / 2, (y0 + y1) / 2)
        elif isinstance(origin, list):
            mats[n] = around(m, float(origin[0]), float(origin[1]))
        else:
            mats[n] = m
    for n in names:
        g = font[n]
        mm = mats[n]
        w = g.width
        kept_bg = g.background.dup()
        g.transform(mm)  # outline, components and anchors (FontForge moves the width and the background too)
        g.background = kept_bg
        # A component whose glyph is transformed as well already changes with it: undo that glyph's own matrix
        # in the component, so the component is transformed once.
        if any(ref in mats for ref, _ in before[n]["refs"]):
            g.references = tuple(reversed([
                (ref, compose(compose(inverse(mats[ref]), tuple(old)), mm) if ref in mats else compose(tuple(old), mm))
                for ref, old in before[n]["refs"]]))
        if mirror:
            layer = g.foreground
            for c in layer:
                c.reverseDirection()
            g.foreground = layer
        if background and not g.background.isEmpty():
            bg = g.background
            bg.transform(mm)
            if mirror:
                for c in bg:
                    c.reverseDirection()
            if round:
                bg.round()
            g.background = bg
        if round:
            g.round()
        g.width = int(builtins.round(mm[0] * w + mm[4])) if width else w
        if kerning:
            _set_pairs(g, [_scale_pair(p, m[0]) for p in before[n]["pairs"]])
    classes_after = {}
    if classes_before:
        classes_after = {sub: (first, second, tuple(int(builtins.round(o * m[0])) for o in offsets))
                         for sub, (first, second, offsets) in classes_before.items()}
        _put_classes(font, classes_after)
    after = {n: _state(font[n]) for n in names}

    def undo() -> None:
        for n, st in before.items():
            if n in entry.font:
                _put(session, entry, n, st)
        _put_classes(entry.font, classes_before)

    def redo() -> None:
        for n, st in after.items():
            if n in entry.font:
                _put(session, entry, n, st)
        _put_classes(entry.font, classes_after)

    label = f"Transform {names[0]}" if len(names) == 1 else f"Transform {len(names)} glyphs"
    _commit(session, entry, label, names, undo, redo)
    return {"glyphs": names, "matrix": list(m), "kerningClasses": sorted(classes_after), "history": entry.history()}
