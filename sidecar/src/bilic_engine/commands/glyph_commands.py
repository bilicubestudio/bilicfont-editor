"""Glyph editing commands for M2: read and write outlines per layer, advance width,
adding glyphs, and undo/redo.

Every change goes through `_commit`, which records a history entry (so the UI,
MCP and the AI agent all share one undo stack per font) and emits
`font.changed` with the names of the glyphs that changed.
"""

from __future__ import annotations

import json
import math
import unicodedata

from ..default_widths import default_width
from .. import model
from ..ffloader import load_fontforge
from ..nesting import object_flips, ring_inside
import os
import re
from typing import Any, Callable

from ..model import (
    OutlineError,
    contour_to_dict,
    contours_to_layer,
    decomposed_contours,
    glyph_to_dict,
    has_strokes,
)
from ..glyphnames import glyph_name
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

DEFAULT_LAYER = "Fore"


# -- helpers -------------------------------------------------------------------

def _layer_names(font) -> list[str]:
    return list(font.layers)


def _check_layer(font, layer: str) -> str:
    if layer not in _layer_names(font):
        raise EngineError(f"layer '{layer}' does not exist", "unknown_layer", {"layers": _layer_names(font)})
    return layer


def _glyph(entry: OpenFont, name: str):
    if name not in entry.font:
        raise EngineError(f"glyph '{name}' not found", "unknown_glyph", {"glyph": name})
    return entry.font[name]


def _snapshot(glyph, layer: str) -> dict[str, Any]:
    return {"layer": layer, "contours": [contour_to_dict(c) for c in glyph.layers[layer]], "width": glyph.width}


def _write(session: Session, entry: OpenFont, name: str, layer: str, contours: list) -> None:
    font = entry.font
    # Read the curve type from the glyph's layer copy: font.layers[...] objects are unsafe (see font.layers).
    quadratic = bool(font[name].layers[layer].is_quadratic)
    try:
        new_layer = contours_to_layer(session.fontforge, contours, quadratic)
    except OutlineError as exc:
        raise EngineError(str(exc), "invalid_outline") from exc
    font[name].layers[layer] = new_layer


def _restore(session: Session, entry: OpenFont, name: str, snap: dict[str, Any]) -> None:
    _write(session, entry, name, snap["layer"], snap["contours"])
    entry.font[name].width = snap["width"]


def _commit(session: Session, entry: OpenFont, label: str, glyphs: list[str],
            undo: Callable[[], None], redo: Callable[[], None]) -> None:
    entry.record(HistoryEntry(label, glyphs, undo, redo))
    _changed(session, entry, glyphs)


def _changed(session: Session, entry: OpenFont, glyphs: list[str]) -> None:
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs)


def _component_contours(glyph) -> list[dict[str, Any]]:
    font = glyph.font
    out: list[dict[str, Any]] = []
    for name, matrix, *_ in glyph.references:
        if name in font:
            out.extend(decomposed_contours(font[name], tuple(matrix)))
    return out


def _glyph_payload(entry: OpenFont, name: str, layer: str) -> dict[str, Any]:
    glyph = entry.font[name]
    data = glyph_to_dict(glyph, layer)
    data["layer"] = layer
    data["otherLayers"] = {
        n: [contour_to_dict(c) for c in glyph.layers[n]] for n in _layer_names(entry.font) if n != layer
    }
    data["componentContours"] = _component_contours(glyph)
    font = entry.font
    data["componentParts"] = [decomposed_contours(font[n], tuple(m)) if n in font else [] for n, m, *_ in glyph.references]
    data["guides"] = {"glyph": _glyph_guides(glyph), "font": _font_guides(entry.font)}
    data["background"] = _background_info(entry, glyph)
    from .hint_commands import hints_of  # here, not at the top: hint_commands imports this module
    data["hints"] = hints_of(glyph)
    data["history"] = entry.history()
    return data


# -- guides ------------------------------------------------------------------------
# A guide is an endless line: a point on it and its angle in degrees (0 = horizontal, 90 = vertical).
# Font guides live in FontForge's Guide layer as two-point lines, so they are saved and exported to UFO.
# Glyph guides are JSON between markers in the glyph comment (saved in .sfd and .ufo files): the glyph's
# persistent data would be simpler, but pickling it crashes the headless FontForge build on save.

_GUIDES = re.compile(r"<bilic-guides>(.*?)</bilic-guides>", re.S)


def _clean(v: float) -> float | int:
    v = round(v, 3) + 0.0  # + 0.0 turns -0.0 into 0.0
    return int(v) if v == int(v) else v


def _glyph_guides(glyph) -> list[dict[str, Any]]:
    m = _GUIDES.search(glyph.comment or "")
    try:
        guides = json.loads(m.group(1)) if m else []
        return _check_guides(guides)
    except (ValueError, EngineError):
        return []


def _line_guide(contour) -> dict[str, Any] | None:
    pts = list(contour)
    if contour.closed or len(pts) != 2 or not all(p.on_curve for p in pts):
        return None
    (x0, y0), (x1, y1) = (pts[0].x, pts[0].y), (pts[1].x, pts[1].y)
    if math.hypot(x1 - x0, y1 - y0) < 1e-9:
        return None
    angle = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 180
    angle = round(angle, 4) % 180
    ux, uy = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    # The point of the line closest to the origin, so the same line always reads the same.
    along = x0 * ux + y0 * uy
    return {"x": _clean(x0 - ux * along), "y": _clean(y0 - uy * along), "angle": _clean(angle)}


def _font_guides(font) -> list[dict[str, Any]]:
    return [g for g in (_line_guide(c) for c in font.guide) if g]


def _check_guides(guides: Any) -> list[dict[str, Any]]:
    ok = isinstance(guides, list) and all(
        isinstance(g, dict) and all(isinstance(g.get(k), (int, float)) and not isinstance(g.get(k), bool)
                                    for k in ("x", "y", "angle")) for g in guides)
    if not ok:
        raise EngineError("guides must be a list of {x, y, angle} numbers", "invalid_params")
    return [{"x": _clean(g["x"]), "y": _clean(g["y"]), "angle": _clean(g["angle"] % 180)} for g in guides]


def _set_font_guides(session: Session, font, guides: list[dict[str, Any]]) -> None:
    ff = session.fontforge
    keep = [contour_to_dict(c) for c in font.guide if not _line_guide(c)]
    layer = contours_to_layer(ff, keep, False) if keep else ff.layer()
    reach = font.em * 8
    for g in guides:
        ux, uy = math.cos(math.radians(g["angle"])), math.sin(math.radians(g["angle"]))
        c = ff.contour()
        c.moveTo(g["x"] - ux * reach, g["y"] - uy * reach)
        c.lineTo(g["x"] + ux * reach, g["y"] + uy * reach)
        layer += c
    font.guide = layer


def _set_glyph_guides(glyph, guides: list[dict[str, Any]]) -> None:
    comment = _GUIDES.sub("", glyph.comment or "").rstrip()
    if guides:
        blob = "<bilic-guides>" + json.dumps(guides, separators=(",", ":")) + "</bilic-guides>"
        comment = f"{comment}\n{blob}" if comment else blob
    glyph.comment = comment


# -- background image ----------------------------------------------------------
# A picture behind a glyph, to trace: only a reference to the image file and where it sits are kept (in the glyph
# comment, like the guides), so the font stays small. The path is also kept relative to the font's folder, so a
# folder moved with its images still finds them.

_IMAGE = re.compile(r"<bilic-image>(.*?)</bilic-image>", re.S)
_IMAGE_KEYS = {"x": float, "y": float, "height": float, "opacity": float, "threshold": float}


def _font_dir(entry: OpenFont) -> str | None:
    path = entry.save_path or entry.source_path
    return os.path.dirname(os.path.abspath(path)) if path else None


def _glyph_background(glyph) -> dict[str, Any] | None:
    m = _IMAGE.search(glyph.comment or "")
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
        return data if isinstance(data, dict) and isinstance(data.get("path"), str) else None
    except ValueError:
        return None


def _set_glyph_background(glyph, data: dict[str, Any] | None) -> None:
    comment = _IMAGE.sub("", glyph.comment or "").rstrip()
    if data:
        blob = "<bilic-image>" + json.dumps(data, separators=(",", ":")) + "</bilic-image>"
        comment = f"{comment}\n{blob}" if comment else blob
    glyph.comment = comment


def _background_info(entry: OpenFont, glyph) -> dict[str, Any] | None:
    """The stored background with the file it resolves to now (None when the file can't be found)."""
    data = _glyph_background(glyph)
    if not data:
        return None
    folder = _font_dir(entry)
    found = None
    for cand in ([os.path.join(folder, data["relative"])] if folder and data.get("relative") else []) + [data["path"]]:
        if os.path.isfile(cand):
            found = os.path.normpath(cand)
            break
    out = {k: data.get(k) for k in ("path", *_IMAGE_KEYS)}
    out["file"] = found
    return out


@command(
    "glyph.setBackground",
    "Place an image file behind a glyph to trace, or move it: background {path, x, y, height, opacity, threshold} "
    "(bottom-left corner and height in font units, opacity 0 to 1, threshold 0 to 255 for auto-trace), or null to "
    "remove it. Only the reference is saved with the font, not the image. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), background=Param(dict, False, "null removes the image"),
)
def glyph_set_background(session: Session, fontId: str, name: str,
                         background: dict | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    new = None
    if background is not None:
        path = background.get("path")
        if not isinstance(path, str) or not path:
            raise EngineError("background.path must be the image file", "invalid_params")
        new = {"path": os.path.abspath(path)}
        for k, kind in _IMAGE_KEYS.items():
            v = background.get(k)
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
                raise EngineError(f"background.{k} must be a number", "invalid_params")
            new[k] = _clean(float(v))
        if new["height"] <= 0:
            raise EngineError("background.height must be greater than 0", "invalid_params")
        folder = _font_dir(entry)
        if folder:
            try:
                new["relative"] = os.path.relpath(new["path"], folder).replace(os.sep, "/")
            except ValueError:  # another drive on Windows
                pass
    old = _glyph_background(glyph)
    apply = lambda value: lambda: _set_glyph_background(entry.font[name], value)  # noqa: E731
    apply(new)()
    _commit(session, entry, f"Background image in {name}", [name], apply(old), apply(new))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


# -- reading -------------------------------------------------------------------

@command("font.layers", "The font's layers (Fore, Back, and any others)", fontId=Param(str))
def font_layers(session: Session, fontId: str) -> list[dict[str, Any]]:
    font = session.get(fontId).font
    quadratic = bool(font.is_quadratic)
    # FontForge's font.layers[name] info objects corrupt the font when released
    # (headless 20251009), so layer flags are derived without touching them.
    return [{"name": n, "background": n == "Back", "quadratic": quadratic} for n in _layer_names(font)]


@command(
    "glyph.get", "Full glyph data: contours of one layer (others for reference), components, anchors, metrics",
    fontId=Param(str), name=Param(str), layer=Param(str, False, "layer to edit, default Fore"),
)
def glyph_get(session: Session, fontId: str, name: str, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    _glyph(entry, name)
    return _glyph_payload(entry, name, _check_layer(entry.font, layer or DEFAULT_LAYER))


@command("font.history", "Undo/redo availability and labels", fontId=Param(str))
def font_history(session: Session, fontId: str) -> dict[str, Any]:
    return session.get(fontId).history()


# -- editing -------------------------------------------------------------------

@command(
    "glyph.setOutline",
    "Replace the contours of one glyph layer (JSON outline format, see glyph.get). Cubic contours "
    "are converted for quadratic layers. Optionally sets the advance width in the same undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), contours=Param(list, True, "contours as returned by glyph.get"),
    layer=Param(str, False, "default Fore"), width=Param(float, False, "advance width"),
    label=Param(str, False, "name of the change in the undo history"),
)
def glyph_set_outline(session: Session, fontId: str, name: str, contours: list, layer: str | None = None,
                      width: float | None = None, label: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    before = _snapshot(glyph, layer)
    _write(session, entry, name, layer, contours)  # raises before anything is recorded
    if width is not None:
        entry.font[name].width = round(width)
    after = _snapshot(entry.font[name], layer)
    _commit(session, entry, label or f"Edit {name}", [name],
            lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    return _glyph_payload(entry, name, layer)


@command(
    "glyph.setWidth", "Set a glyph's advance width", mutates=True,
    fontId=Param(str), name=Param(str), width=Param(float),
)
def glyph_set_width(session: Session, fontId: str, name: str, width: float) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    if not 0 <= width <= 100000:
        raise EngineError("width must be between 0 and 100000", "invalid_params")
    old, new = glyph.width, round(width)
    glyph.width = new

    def set_width(value: int) -> Callable[[], None]:
        return lambda: setattr(entry.font[name], "width", value)

    _commit(session, entry, f"Width of {name}", [name], set_width(old), set_width(new))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


PATHFINDER = {"unite", "minusFront", "intersect", "exclude"}
CLEANUPS = {"removeOverlap", "addExtrema", "simplify", "correctDirection", "reverse", "round",
            "addInflections", "roundHundredths", "cluster", "cleanup"}
# Simplify's choices, as FontForge names them (Element → Simplify → Simplify more…).
SIMPLIFY_FLAGS = {"ignoreslopes", "ignoreextrema", "smoothcurves", "choosehv", "forcelines", "nearlyhvlines",
                  "mergelines", "setstarttoextremum", "removesingletonpoints"}
PATH_LABELS = {
    "unite": "Unite", "minusFront": "Minus front", "intersect": "Intersect", "exclude": "Exclude overlap",
    "removeOverlap": "Remove overlap", "addExtrema": "Add extrema", "simplify": "Simplify",
    "correctDirection": "Correct direction", "reverse": "Reverse direction", "round": "Round to integers",
    "addInflections": "Add points of inflection", "roundHundredths": "Round to hundredths", "cluster": "Cluster",
    "cleanup": "Cleanup glyph",
}


def _check_options(op: str, options: dict | None) -> dict:
    """Validated options for simplify (error, flags, tanBounds, lineLengthMax) and cluster (within, max)."""
    o = dict(options or {})
    if op == "simplify":
        flags = o.get("flags", [])
        if not isinstance(flags, list) or not set(flags) <= SIMPLIFY_FLAGS:
            raise EngineError(f"simplify flags are {', '.join(sorted(SIMPLIFY_FLAGS))}", "invalid_params")
        for k, lo in (("error", 0.0), ("tanBounds", 0.0), ("lineLengthMax", 0.0)):
            if k in o and (not isinstance(o[k], (int, float)) or o[k] < lo):
                raise EngineError(f"{k} must be a number of 0 or more", "invalid_params")
    if op == "cluster":
        for k in ("within", "max"):
            if k in o and (not isinstance(o[k], (int, float)) or o[k] <= 0):
                raise EngineError(f"{k} must be above 0", "invalid_params")
    return o


_CLUSTER_FONTS: dict[tuple[int, bool], Any] = {}


def _cluster_font(ff, quadratic: bool):
    """A private font for Cluster, one per curve type, opened once and never closed: closing the font FontForge
    opened last leaves it pointing at freed memory, and the engine crashes later (see Session.close_font). The curve
    type matches the glyph's, else a TrueType outline comes back cubic and gets re-approximated."""
    font = _CLUSTER_FONTS.get((id(ff), quadratic))
    if font is None:
        font = ff.font()
        font.is_quadratic = quadratic
        _CLUSTER_FONTS[(id(ff), quadratic)] = font
    return font


def _drop_collinear(c: dict) -> dict:
    """A contour without on-curve points that sit on a straight line between straight neighbours."""
    pts = c["points"]
    closed = c.get("closed")
    changed = True
    while changed and len(pts) > 3:
        changed = False
        n = len(pts)
        for i, p in enumerate(pts):
            if p.get("type") != "line" or (not closed and i in (0, n - 1)):
                continue
            a, b = pts[i - 1], pts[(i + 1) % n]
            # Both neighbours on-curve and the segment after a straight line too.
            if "type" not in a or b.get("type") != "line" or p.get("name"):
                continue
            cross = (p["x"] - a["x"]) * (b["y"] - a["y"]) - (p["y"] - a["y"]) * (b["x"] - a["x"])
            between = min(a["x"], b["x"]) <= p["x"] <= max(a["x"], b["x"]) and min(a["y"], b["y"]) <= p["y"] <= max(a["y"], b["y"])
            if abs(cross) < 1e-6 and between:
                pts = pts[:i] + pts[i + 1:]
                changed = True
                break
    return {**c, "points": pts}


def _path_op(ff, op: str, picked: list, quadratic: bool, options: dict | None = None) -> list:
    """Run one Pathfinder or clean-up operation on a list of contour dicts; returns contour dicts."""

    def layer(contours):
        return contours_to_layer(ff, contours, quadratic)

    if op in PATHFINDER:
        # As in Illustrator, Pathfinder works on objects: a group is one object, and so is a shape with its counters
        # (an O with its hole). Each object is first made one clean, solid outline.
        objects = _objects(ff, picked, quadratic)

        def merged(objs):
            out = ff.layer()
            out.is_quadratic = quadratic
            for o in objs:
                for c in o:
                    out += c
            return out

        if op == "unite":
            out = merged(objects)
            out.removeOverlap()
        elif op == "intersect":
            # What every object covers: each object is clean, so two together overlap just where both are.
            out = objects[0]
            for o in objects[1:]:
                out = merged([out, o])
                out.intersect()
        elif op == "minusFront":
            # The front object (the last in the outline) is cut out of the rest. a.exclude(b) leaves b minus a.
            base = merged(objects[:-1])
            base.removeOverlap()
            out = objects[-1]
            out.exclude(base)
        else:  # exclude: keep what is covered once, the union minus where objects overlap
            union = merged(objects)
            union.removeOverlap()
            # FontForge changes a layer's contours in place, so the overlap is taken from a fresh set of objects.
            out = merged(_objects(ff, picked, quadratic))
            out.intersect()
            out.exclude(union)
    elif op == "simplify" and options:
        out = layer(picked)
        out.simplify(float(options.get("error", 1.0)), tuple(options.get("flags", ())),
                     float(options.get("tanBounds", 0.2)), 0, float(options.get("lineLengthMax", 0)))
    elif op == "cleanup":
        # Cleanup glyph: drop points that add nothing. FontForge's cleanup takes out doubled points; points in the
        # middle of a straight run are taken out here. The shape stays exactly the same.
        out = layer(picked)
        out.simplify(0.25, ("cleanup",))
        out = layer([_drop_collinear(contour_to_dict(c)) for c in out])
    elif op == "cluster":
        # FontForge clusters only inside a glyph (on a free layer it fails), so lend it a scratch glyph.
        scratch = _cluster_font(ff, quadratic)
        g = scratch.createChar(-1, "scratch")
        try:
            g.layers[1] = layer(picked)
            o = options or {}
            g.cluster(float(o.get("within", 0.1)), float(o.get("max", 0.5)))
            return [contour_to_dict(c) for c in g.layers[1]]
        finally:
            scratch.removeGlyph(g)
    else:
        out = layer(picked)
        {"removeOverlap": out.removeOverlap, "addExtrema": out.addExtrema, "simplify": out.simplify,
         "correctDirection": out.correctDirection, "reverse": out.reverseDirection, "round": out.round,
         "addInflections": out.addInflections, "roundHundredths": lambda: out.round(100)}[op]()
    if op in PATHFINDER:
        out.correctDirection()
        out.round()
    return [contour_to_dict(c) for c in out]


@command(
    "glyph.pathOp",
    "Pathfinder and path clean-ups on some contours of a glyph layer, in one undo step. op: unite, minusFront "
    "(the last selected contour is cut out of the others), intersect, exclude (keep areas covered once), "
    "removeOverlap, addExtrema, addInflections, simplify, cleanup (drop points that add nothing), correctDirection, "
    "reverse, round, roundHundredths, cluster (snap points that nearly coincide). options: for simplify {error "
    "(font units, default 1), flags [ignoreslopes, ignoreextrema, smoothcurves, choosehv, forcelines, nearlyhvlines, "
    "mergelines, setstarttoextremum, removesingletonpoints], tanBounds, lineLengthMax}; for cluster {within, max}. "
    "contours: indices to work on, default all; Pathfinder needs at least two. The results replace them at the end "
    "of the contour list",
    mutates=True,
    fontId=Param(str), name=Param(str), op=Param(str),
    contours=Param(list, False, "contour indices, default all"), layer=Param(str, False, "default Fore"),
    options=Param(dict, False, "simplify or cluster options"),
)
def glyph_path_op(session: Session, fontId: str, name: str, op: str, contours: list | None = None,
                  layer: str | None = None, options: dict | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    if op not in PATHFINDER | CLEANUPS:
        raise EngineError(f"unknown op '{op}'; use {sorted(PATHFINDER | CLEANUPS)}", "invalid_params")
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    indices = sorted({i for i in contours if isinstance(i, int)}) if contours else list(range(len(current)))
    if any(i < 0 or i >= len(current) for i in indices):
        raise EngineError("contour index out of range", "invalid_params", {"contours": len(current)})
    if op in PATHFINDER and len(indices) < 2:
        raise EngineError("Pathfinder needs at least two contours", "invalid_params")
    picked = [current[i] for i in indices]
    if op in PATHFINDER and not all(c.get("closed") for c in picked):
        raise EngineError("Pathfinder works on closed contours only", "invalid_params")
    quadratic = bool(glyph.layers[layer].is_quadratic)
    result = _path_op(session.fontforge, op, picked, quadratic, _check_options(op, options))
    # Pathfinder on the shapes of one group (in isolation mode) leaves the result in that group.
    groups = {c.get("group") for c in picked}
    if op in PATHFINDER and len(groups) == 1 and None not in groups:
        result = [{**c, "group": next(iter(groups))} for c in result]
    kept = [c for i, c in enumerate(current) if i not in set(indices)]

    before = _snapshot(glyph, layer)
    # Nothing to do (e.g. Round on whole units): no write, no undo step, and the contours stay where they are.
    changed = [current[i] for i in indices] != result
    if changed:
        _write(session, entry, name, layer, kept + result)
        after = _snapshot(entry.font[name], layer)
        _commit(session, entry, f"{PATH_LABELS[op]} in {name}", [name],
                lambda: _restore(session, entry, name, before),
                lambda: _restore(session, entry, name, after))
    payload = _glyph_payload(entry, name, layer)
    payload["resultContours"] = list(range(len(kept), len(kept) + len(result))) if changed else indices
    payload["changed"] = changed
    return payload


GLYPHS_OPS = CLEANUPS - {"reverse"}


@command(
    "glyphs.pathOp",
    "A path clean-up on whole glyphs at once, in one undo step: removeOverlap, addExtrema, addInflections, "
    "simplify, cleanup, correctDirection, round, roundHundredths or cluster (options as in glyph.pathOp). Glyphs "
    "without an outline are skipped; glyphs: default every glyph",
    mutates=True,
    fontId=Param(str), op=Param(str), glyphs=Param(list, False), options=Param(dict, False),
    layer=Param(str, False, "default Fore"),
)
def glyphs_path_op(session: Session, fontId: str, op: str, glyphs: list | None = None, options: dict | None = None,
                   layer: str | None = None) -> dict[str, Any]:
    if op not in GLYPHS_OPS:
        raise EngineError(f"unknown op '{op}'; use {sorted(GLYPHS_OPS)}", "invalid_params")
    entry = session.get(fontId)
    font = entry.font
    layer = _check_layer(font, layer or DEFAULT_LAYER)
    opts = _check_options(op, options)
    names = list(dict.fromkeys(glyphs)) if glyphs else [g.glyphname for g in font.glyphs()]
    for n in names:
        _glyph(entry, n)
    befores: dict[str, dict] = {}
    for n in names:
        snap = _snapshot(font[n], layer)
        if not snap["contours"]:
            continue
        new = _path_op(session.fontforge, op, snap["contours"], bool(font[n].layers[layer].is_quadratic), opts)
        if new != snap["contours"]:
            befores[n] = snap
            _write(session, entry, n, layer, new)
    if befores:
        afters = {n: _snapshot(font[n], layer) for n in befores}
        changed = list(befores)

        def put(states: dict[str, dict]):
            return lambda: [_restore(session, entry, n, s) for n, s in states.items() if n in font]

        label = PATH_LABELS[op] + (f" in {changed[0]}" if len(changed) == 1 else f" in {len(changed)} glyphs")
        _commit(session, entry, label, changed, put(befores), put(afters))
    return {"changed": list(befores), "history": entry.history()}


def _transform_matrix(scale_x: float, scale_y: float, flip: str | None, skew_x: float, skew_y: float,
                      rotate: float) -> tuple[float, float, float, float]:
    """Scale, then flip, skew and rotate, as FontForge's (xx, xy, yx, yy): x' = xx·x + yx·y, y' = xy·x + yy·y."""
    sx = scale_x * (-1 if flip == "horizontal" else 1)
    sy = scale_y * (-1 if flip == "vertical" else 1)
    kx, ky = math.tan(math.radians(skew_x)), math.tan(math.radians(skew_y))
    r = math.radians(rotate)
    cos, sin = math.cos(r), math.sin(r)
    # M = R · K · S, with K = [[1, kx], [ky, 1]] and S = diag(sx, sy).
    k00, k01, k10, k11 = sx, kx * sy, ky * sx, sy
    m00, m01 = cos * k00 - sin * k10, cos * k01 - sin * k11
    m10, m11 = sin * k00 + cos * k10, sin * k01 + cos * k11
    return m00, m10, m01, m11


@command(
    "glyph.transform",
    "Move, scale, flip, skew or rotate some or all contours of a glyph layer, in one undo step. Applied in this "
    "order around the origin: scale, flip, skew, rotate; then the move. origin: [x, y], default the center of "
    "the chosen contours' outline. Mirroring keeps outer contours clockwise. Contour order is kept",
    mutates=True,
    fontId=Param(str), name=Param(str),
    contours=Param(list, False, "contour indices, default all"), layer=Param(str, False, "default Fore"),
    dx=Param(float, False, "move right, font units"), dy=Param(float, False, "move up, font units"),
    scaleX=Param(float, False, "horizontal scale, 1 = unchanged"), scaleY=Param(float, False, "vertical scale"),
    flip=Param(str, False, "horizontal or vertical"),
    skewX=Param(float, False, "degrees, slants vertical strokes"), skewY=Param(float, False, "degrees"),
    rotate=Param(float, False, "degrees, counter-clockwise"),
    origin=Param(list, False, "[x, y]"),
)
def glyph_transform(session: Session, fontId: str, name: str, contours: list | None = None, layer: str | None = None,
                    dx: float = 0, dy: float = 0, scaleX: float = 1, scaleY: float = 1, flip: str | None = None,
                    skewX: float = 0, skewY: float = 0, rotate: float = 0,
                    origin: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    if flip not in (None, "horizontal", "vertical"):
        raise EngineError("flip must be 'horizontal' or 'vertical'", "invalid_params")
    if scaleX == 0 or scaleY == 0:
        raise EngineError("scale cannot be 0", "invalid_params")
    if (dx, dy, scaleX, scaleY, flip, skewX, skewY, rotate) == (0, 0, 1, 1, None, 0, 0, 0):
        raise EngineError("nothing to do: give a move, scale, flip, skew or rotate", "invalid_params")
    if origin is not None and (len(origin) != 2 or not all(isinstance(v, (int, float)) for v in origin)):
        raise EngineError("origin must be [x, y]", "invalid_params")
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    indices = sorted({i for i in contours if isinstance(i, int)}) if contours else list(range(len(current)))
    if not indices or any(i < 0 or i >= len(current) for i in indices):
        raise EngineError("contour index out of range", "invalid_params", {"contours": len(current)})

    quadratic = bool(glyph.layers[layer].is_quadratic)
    work = contours_to_layer(session.fontforge, [current[i] for i in indices], quadratic)
    if origin is None:
        x0, y0, x1, y1 = work.boundingBox()
        ox, oy = (x0 + x1) / 2, (y0 + y1) / 2
    else:
        ox, oy = float(origin[0]), float(origin[1])
    a, b, c, d = _transform_matrix(scaleX, scaleY, flip, skewX, skewY, rotate)
    work.transform((a, b, c, d, ox + dx - (a * ox + c * oy), oy + dy - (b * ox + d * oy)))
    if a * d - b * c < 0:
        work.reverseDirection()  # a mirror reverses the drawing direction; turn it back
    work.round()
    moved = dict(zip(indices, (contour_to_dict(cn) for cn in work)))
    result = [moved.get(i, cn) for i, cn in enumerate(current)]

    before = _snapshot(glyph, layer)
    _write(session, entry, name, layer, result)
    after = _snapshot(entry.font[name], layer)
    _commit(session, entry, f"Transform in {name}", [name],
            lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    payload = _glyph_payload(entry, name, layer)
    payload["resultContours"] = indices
    return payload


def _polyline(path: Any, minimum: int) -> list[tuple[float, float]]:
    """Validate a list of [x, y] pairs."""
    ok = isinstance(path, list) and all(
        isinstance(p, (list, tuple)) and len(p) == 2
        and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in p) for p in path)
    if not ok or len(path) < minimum:
        raise EngineError(f"path must be a list of at least {minimum} [x, y] points", "invalid_params")
    return [(float(x), float(y)) for x, y in path]


def _unit(dx: float, dy: float) -> tuple[float, float]:
    d = math.hypot(dx, dy)
    return (dx / d, dy / d) if d > 1e-9 else (1.0, 0.0)


def _side_region(pts: list[tuple[float, float]], side: int) -> dict:
    """A huge closed polygon on one side of the cut line (side 1 = left, -1 = right), the line extended at both ends."""
    reach, far = 20000.0, 40000.0
    d0 = _unit(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
    d1 = _unit(pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1])
    chord = _unit(pts[-1][0] - pts[0][0], pts[-1][1] - pts[0][1]) if math.dist(pts[0], pts[-1]) > 1e-9 else d0
    nx, ny = -chord[1] * side, chord[0] * side
    start = (pts[0][0] - d0[0] * reach, pts[0][1] - d0[1] * reach)
    end = (pts[-1][0] + d1[0] * reach, pts[-1][1] + d1[1] * reach)
    ring = [start, *pts, end, (end[0] + nx * far, end[1] + ny * far), (start[0] + nx * far, start[1] + ny * far)]
    return {"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in ring]}


def _circle(cx: float, cy: float, r: float) -> dict:
    """A closed clockwise circle of four cubic curves, on-curve points at its extremes."""
    k = 0.5523 * r
    pts = []
    for (x, y), (h1x, h1y), (h2x, h2y) in [
        ((cx, cy + r), (cx - r, cy + k), (cx - k, cy + r)),
        ((cx + r, cy), (cx + k, cy + r), (cx + r, cy + k)),
        ((cx, cy - r), (cx + r, cy - k), (cx + k, cy - r)),
        ((cx - r, cy), (cx - k, cy - r), (cx - r, cy - k)),
    ]:
        pts += [{"x": h1x, "y": h1y}, {"x": h2x, "y": h2y}, {"x": x, "y": y, "type": "curve", "smooth": True}]
    return {"closed": True, "points": pts}


def _minus(ff, base_contours: list, cutter, quadratic: bool):
    """base minus cutter, as a FontForge layer. FontForge's a.exclude(b) leaves b minus a."""
    base = contours_to_layer(ff, base_contours, quadratic)
    base.removeOverlap()
    out = cutter.dup()
    out.exclude(base)
    return out


def _replace_contours(session: Session, entry: OpenFont, name: str, layer: str, current: list, picked: list,
                      result: list, label: str) -> dict[str, Any]:
    """Swap the picked contours for the result (appended at the end), in one undo step."""
    glyph = entry.font[name]
    kept = [c for i, c in enumerate(current) if i not in set(picked)]
    if not picked or kept + result == current:
        payload = _glyph_payload(entry, name, layer)
        payload.update(changed=False, resultContours=[])
        return payload
    before = _snapshot(glyph, layer)
    _write(session, entry, name, layer, kept + result)
    after = _snapshot(entry.font[name], layer)
    _commit(session, entry, f"{label} in {name}", [name],
            lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    payload = _glyph_payload(entry, name, layer)
    payload.update(changed=True, resultContours=list(range(len(kept), len(kept) + len(result))))
    return payload


def _finish(layer_out) -> list:
    layer_out.correctDirection()
    layer_out.round()
    return [contour_to_dict(c) for c in layer_out]


@command(
    "glyph.knife",
    "Cut filled (closed) contours along a line, like a knife: every shape the line crosses from side to side is "
    "split into separate closed pieces, without a gap. path: [[x, y], ...] in font units, at least two points; the "
    "ends are extended, so a line that starts and ends outside the shape cuts it fully. Contours the line does not "
    "cross are left as they are. The pieces go to the end of the contour list (resultContours). changed is false "
    "when nothing was cut",
    mutates=True,
    fontId=Param(str), name=Param(str), path=Param(list, True, "[[x, y], ...]"),
    layer=Param(str, False, "default Fore"),
)
def glyph_knife(session: Session, fontId: str, name: str, path: list, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    pts = _polyline(path, 2)
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    left, right = (contours_to_layer(ff, [_side_region(pts, s)], quadratic) for s in (1, -1))
    for region in (left, right):
        region.correctDirection()
    crossed = [i for i, c in enumerate(current)
               if c.get("closed") and len(_minus(ff, [c], left, quadratic)) and len(_minus(ff, [c], right, quadratic))]
    result = []
    if crossed:
        group = [current[i] for i in crossed]
        result = _finish(_minus(ff, group, left, quadratic)) + _finish(_minus(ff, group, right, quadratic))
    return _replace_contours(session, entry, name, layer, current, crossed, result, "Knife")


@command(
    "glyph.erase",
    "Erase part of the filled (closed) contours with a round brush dragged along a path, like an eraser. path: "
    "[[x, y], ...] in font units (one point erases a round dot); width: the brush diameter in font units. A shape "
    "can be notched, split into pieces or removed completely. The remaining pieces go to the end of the contour list "
    "(resultContours). changed is false when the brush touched nothing",
    mutates=True,
    fontId=Param(str), name=Param(str), path=Param(list, True, "[[x, y], ...]"),
    width=Param(float, True, "brush diameter, font units"), layer=Param(str, False, "default Fore"),
)
def glyph_erase(session: Session, fontId: str, name: str, path: list, width: float,
                layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    pts = _polyline(path, 1)
    if not width > 0:
        raise EngineError("width must be greater than 0", "invalid_params")
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    if len(pts) == 1:
        # A click erases an exact round dot: a circle of four curves through its extremes.
        brush = contours_to_layer(ff, [_circle(pts[0][0], pts[0][1], width / 2)], quadratic)
    else:
        line = {"closed": False, "points": [{"x": x, "y": y, "type": "line"} for x, y in pts]}
        brush = contours_to_layer(ff, [line], quadratic)
        brush.stroke("circular", width, "round", "round")
        brush.removeOverlap()
        # The stroke puts a small arc at every vertex of the drag; simplify it the way the Brush does, so the edge
        # it leaves in the shape gets a few clean curves instead of a point every few units.
        brush.simplify(max(1.0, width * 0.03), ("mergelines", "smoothcurves"))
        brush.addExtrema()
    bx0, by0, bx1, by1 = brush.boundingBox()

    def touches(c: dict) -> bool:
        xs = [p["x"] for p in c["points"]]
        ys = [p["y"] for p in c["points"]]
        return min(xs) <= bx1 and max(xs) >= bx0 and min(ys) <= by1 and max(ys) >= by0

    touched = [i for i, c in enumerate(current) if c.get("closed") and c["points"] and touches(c)]
    result = _finish(_minus(ff, [current[i] for i in touched], brush, quadratic)) if touched else []
    return _replace_contours(session, entry, name, layer, current, touched, result, "Erase")


def _area(contours: list) -> float:
    """Signed area of contour dicts from their control polygons; rough, only to drop slivers."""
    total = 0.0
    for c in contours:
        pts = c["points"]
        for i, p in enumerate(pts):
            q = pts[(i + 1) % len(pts)]
            total += p["x"] * q["y"] - q["x"] * p["y"]
    return total / 2


def _indices(contours: list | None, count: int) -> list[int]:
    indices = sorted({i for i in contours if isinstance(i, int) and not isinstance(i, bool)}) if contours else list(range(count))
    if any(i < 0 or i >= count for i in indices):
        raise EngineError("contour index out of range", "invalid_params", {"contours": count})
    return indices


def _filled(layer) -> bool:
    return any(_solid(contour_to_dict(c)) for c in layer)


def _layer_area(layer) -> float:
    return abs(_area([contour_to_dict(c) for c in layer]))


def _rings(layer) -> list[list[tuple[float, float]]]:
    """The contours of a layer as polygons, curves flattened."""
    rings = []
    for c in layer:
        pts = list(c)
        if not pts:
            continue
        n = len(pts)
        start = next((i for i, p in enumerate(pts) if p.on_curve), 0)
        ring = []
        i = 0
        while i < n:
            p0 = pts[(start + i) % n]
            ctrl = []
            j = i + 1
            while j <= n and not pts[(start + j) % n].on_curve:
                ctrl.append(pts[(start + j) % n])
                j += 1
            p1 = pts[(start + j) % n]
            ring.append((p0.x, p0.y))
            if len(ctrl) == 2:
                for k in range(1, 8):
                    s = k / 8
                    u = 1 - s
                    ring.append((u**3 * p0.x + 3 * u * u * s * ctrl[0].x + 3 * u * s * s * ctrl[1].x + s**3 * p1.x,
                                 u**3 * p0.y + 3 * u * u * s * ctrl[0].y + 3 * u * s * s * ctrl[1].y + s**3 * p1.y))
            else:
                ring += [(q.x, q.y) for q in ctrl]
            i = j
        rings.append(ring)
    return rings


def _upright(ff, layer, quadratic: bool):
    """The layer with each object turned clockwise, as Illustrator fills: a contour inside no other is a filled object
    whichever way it was drawn, and the contours inside it keep their way relative to it (the other way a hole, the
    same way filled). Two shapes that merely overlap, or a crossbar laid over an A, are two filled objects."""
    contours = list(layer)
    rings = [_rings(_one(ff, c, quadratic)) for c in contours]
    out = ff.layer()
    out.is_quadratic = quadratic
    polys = [r[0] if r and r[0] and len(r[0]) >= 3 else None for r in rings]
    flips = object_flips(polys, [bool(c.isClockwise()) for c in contours])
    for c, flip in zip(contours, flips):
        if flip:
            c.reverseDirection()
        out += c
    return out


def _objects(ff, picked: list, quadratic: bool) -> list:
    """The picked contours as Illustrator's objects, back to front, each one clean, solid layer: a group (the same
    "group") is one object; a counter (a hole once turned by nesting.object_flips) goes with the smallest filled
    contour around it; every other contour is an object of its own. An object sits where its frontmost contour is."""
    up = list(_upright(ff, contours_to_layer(ff, picked, quadratic), quadratic))
    rings = [(_rings(_one(ff, c, quadratic)) or [[]])[0] for c in up]
    filled = [bool(c.isClockwise()) for c in up]
    owner = list(range(len(up)))
    for i in range(len(up)):
        if filled[i] or len(rings[i]) < 3:
            continue
        holders = [j for j in range(len(up)) if j != i and filled[j] and len(rings[j]) >= 3 and ring_inside(rings[i], rings[j])]
        if holders:
            owner[i] = min(holders, key=lambda j: abs(_poly_area(rings[j])))
    keys: dict[Any, list[int]] = {}
    for i in range(len(up)):
        o = owner[i]
        g = picked[o].get("group") or picked[i].get("group")
        keys.setdefault(("g", g) if g else ("c", o), []).append(i)
    out = []
    for members in sorted(keys.values(), key=max):
        layer = ff.layer()
        layer.is_quadratic = quadratic
        for i in members:
            layer += up[i]
        layer.removeOverlap()
        out.append(layer)
    return out


def _poly_area(ring: list) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1])) / 2


def _one(ff, contour, quadratic: bool):
    one = ff.layer()
    one.is_quadratic = quadratic
    one += contour
    return one


def _inside(rings: list, x: float, y: float) -> bool:
    hit = False
    for ring in rings:
        for k in range(len(ring)):
            (x0, y0), (x1, y1) = ring[k - 1], ring[k]
            if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
                hit = not hit
    return hit


def _interiors_meet(a, b, grid: int = 48) -> bool:
    """Whether two layers' filled areas overlap, not just touch: sample points inside both."""
    ax0, ay0, ax1, ay1 = a.boundingBox()
    bx0, by0, bx1, by1 = b.boundingBox()
    x0, y0, x1, y1 = max(ax0, bx0), max(ay0, by0), min(ax1, bx1), min(ay1, by1)
    if x1 - x0 < 1 or y1 - y0 < 1:
        return False
    ra, rb = _rings(a), _rings(b)
    for i in range(grid):
        for j in range(grid):
            x = x0 + (x1 - x0) * (i + 0.5) / grid
            y = y0 + (y1 - y0) * (j + 0.5) / grid
            if _inside(ra, x, y) and _inside(rb, x, y):
                return True
    return False


def _safe_minus(a, b):
    """a minus b as a new layer. FontForge's x.exclude(y) leaves y minus x, and on shapes that only share an edge it
    gives wrong pieces, so those are left alone: they do not overlap."""
    if not _interiors_meet(a, b):
        return a.dup()
    whole = _layer_area(a)
    # exclude can fail where the cut shares an edge with the shape exactly (FontForge on Linux removes nothing
    # there). Then the cut is grown by a hair (about 1/2000 of its size) so no edge is shared; rounding to whole
    # units afterwards puts the edges back where they were.
    for grow in (1.0, 1.0005):
        cut = b.dup()
        if grow != 1.0:
            x0, y0, x1, y1 = cut.boundingBox()
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            cut.transform((grow, 0.0, 0.0, grow, cx - grow * cx, cy - grow * cy))
        out = cut
        out.exclude(a)
        out.correctDirection()  # exclude can leave outer contours and counters running the same way
        if _layer_area(out) < whole - 2:
            return out
    return a.dup()


def _builder_shapes(current: list, picked: list) -> list[list[dict]]:
    """Group the picked closed contours into shapes: each outer contour with the holes inside it."""
    closed = [current[i] for i in picked if current[i].get("closed") and len(current[i]["points"]) > 2]

    def box(c):
        xs = [p["x"] for p in c["points"]]
        ys = [p["y"] for p in c["points"]]
        return min(xs), min(ys), max(xs), max(ys)

    outers = [c for c in closed if _area([c]) <= 0]  # clockwise in y-up
    holes = [c for c in closed if _area([c]) > 0]
    shapes = [[c] for c in outers]
    for h in holes:
        hx0, hy0, hx1, hy1 = box(h)
        inside = [s for s in shapes if box(s[0])[0] <= hx0 and box(s[0])[1] <= hy0 and box(s[0])[2] >= hx1 and box(s[0])[3] >= hy1]
        if inside:
            min(inside, key=lambda s: -_area([s[0]])).append(h)
        else:
            shapes.append([h])  # a lone hole: treat it as a shape of its own
    return shapes


def _builder_regions(ff, shapes: list[list[dict]]) -> list[list[dict]]:
    """Split overlapping shapes into the separate areas they form. FontForge's a.exclude(b) leaves b minus a."""

    def lay(contours):
        out = contours_to_layer(ff, contours, False)
        out.correctDirection()
        return out

    def minus(a, b):
        return _safe_minus(a, b)

    regions: list = []
    for s in shapes:
        shape = lay(s)
        rest = shape.dup()
        nxt = []
        for r in regions:
            inside = minus(r, minus(r, shape))  # r and shape
            outside = minus(r, shape)
            rest = minus(rest, r)
            nxt += [x for x in (inside, outside) if _filled(x)]
        if _filled(rest):
            nxt.append(rest)
        regions = nxt
    out = []
    for r in regions:
        r.removeOverlap()
        r.round()
        cs = [d for d in (contour_to_dict(c) for c in r) if _solid(d)]
        if cs and abs(_area(cs)) > 4:
            out.append(cs)
    return out


@command(
    "shapes.regions",
    "The separate areas that overlapping closed contours form, for the Shape Builder: every region is covered by "
    "the same set of shapes. contours: indices, default all closed contours; counters (holes) stay with the shape "
    "around them. Read-only; the region order is stable, so shapes.build can name regions by index",
    fontId=Param(str), name=Param(str), contours=Param(list, False, "contour indices, default all"),
    layer=Param(str, False, "default Fore"),
)
def shapes_regions(session: Session, fontId: str, name: str, contours: list | None = None,
                   layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    picked = _indices(contours, len(current))
    return {"regions": [{"contours": r} for r in _builder_regions(session.fontforge, _builder_shapes(current, picked))]}


@command(
    "shapes.build",
    "Shape Builder: from the regions shapes.regions gives for the same contours, join the regions in merge into one "
    "shape and delete the regions in remove. The other parts of every shape stay, minus what was joined or deleted. "
    "One undo step; the results replace the contours at the end of the list (resultContours, the joined shape first)",
    mutates=True,
    fontId=Param(str), name=Param(str), contours=Param(list, False, "contour indices, default all"),
    merge=Param(list, False, "region indices to join"), remove=Param(list, False, "region indices to delete"),
    layer=Param(str, False, "default Fore"),
)
def shapes_build(session: Session, fontId: str, name: str, contours: list | None = None, merge: list | None = None,
                 remove: list | None = None, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    picked = _indices(contours, len(current))
    shapes = _builder_shapes(current, picked)
    regions = _builder_regions(ff, shapes)
    merge, remove = list(merge or []), list(remove or [])
    for i in merge + remove:
        if not isinstance(i, int) or isinstance(i, bool) or not 0 <= i < len(regions):
            raise EngineError(f"region {i} does not exist; there are {len(regions)}", "invalid_params")
    remove = [i for i in remove if i not in merge]
    if not merge and not remove:
        raise EngineError("give at least one region to merge or remove", "invalid_params")
    used = [c for i in merge + remove for c in regions[i]]
    result: list = []
    if merge:
        joined = contours_to_layer(ff, [c for i in merge for c in regions[i]], False)
        joined.removeOverlap()
        result += _builder_finish(joined, quadratic)
    cut = contours_to_layer(ff, used, False)
    cut.removeOverlap()
    for s in shapes:
        base = contours_to_layer(ff, s, False)
        base.correctDirection()
        left = _safe_minus(base, cut)  # the shape minus what was used
        result += _builder_finish(left, quadratic)
    touched = [i for i in picked if current[i].get("closed") and len(current[i]["points"]) > 2]
    return _replace_contours(session, entry, name, layer, current, touched, result, "Shape Builder")


def _builder_finish(out, quadratic: bool) -> list:
    out.correctDirection()
    out.removeOverlap()  # a cut can leave a hole touching the edge instead of a notch
    out.simplify(0.5, ("mergelines",))
    if quadratic:
        out.is_quadratic = True
    return [c for c in (_drop_redundant(c) for c in _finish(out)) if _solid(c)]


def _drop_redundant(c: dict) -> dict:
    """Drop points a boolean operation can leave behind on straight edges: a corner that repeats its neighbour, or
    one that sits on the straight line between its neighbours. FontForge's builds differ in what they leave (Linux
    keeps some that Windows merges), so this keeps the result the same everywhere. Curves are left alone."""
    pts = list(c["points"])
    if not c.get("closed"):
        return c
    changed = True
    while changed and len(pts) > 3:
        changed = False
        for i, p in enumerate(pts):
            prev, nxt = pts[i - 1], pts[(i + 1) % len(pts)]
            # Only a line point between a straight segment in and a straight segment out.
            if p.get("type") != "line" or "type" not in prev or nxt.get("type") != "line":
                continue
            ax, ay, bx, by = nxt["x"] - prev["x"], nxt["y"] - prev["y"], p["x"] - prev["x"], p["y"] - prev["y"]
            same = (p["x"], p["y"]) == (prev["x"], prev["y"])
            between = ax * by - ay * bx == 0 and 0 <= ax * bx + ay * by <= ax * ax + ay * ay
            if same or between:
                if same and prev.get("type") != "line":
                    continue  # keep the curve's end; the repeated corner goes when it is the line point
                del pts[i]
                changed = True
                break
    return {**c, "points": pts} if len(pts) != len(c["points"]) else c


def _solid(c: dict) -> bool:
    """A real closed contour, not a leftover line or sliver from a boolean operation."""
    return bool(c.get("closed")) and sum(1 for p in c["points"] if "type" in p) >= 2 and len(c["points"]) >= 3 \
        and abs(_area([c])) > 4


BRUSH_CAPS = {"round", "butt", "square"}
STROKE_JOINS = {"round", "miter", "bevel"}


def _stroke_args(cap: str | None, join: str | None) -> tuple[str, str]:
    cap, join = cap or "round", join or "round"
    if cap not in BRUSH_CAPS:
        raise EngineError(f"cap must be one of {sorted(BRUSH_CAPS)}", "invalid_params")
    if join not in STROKE_JOINS:
        raise EngineError(f"join must be one of {sorted(STROKE_JOINS)}", "invalid_params")
    return cap, join


STROKE_NIBS = {"round", "flat", "rounded", "oval"}
_KAPPA = 0.5523  # a quarter circle as one cubic


def _apply_stroke(ff, out, width: float, cap: str, join: str, nib: str | None, angle: float | None,
                  ratio: float | None) -> None:
    """Stroke a FontForge layer in place. nib: round (a circle of `width`), flat (a broad pen: `width` wide and
    `ratio` x width thick, held at `angle` degrees), rounded (the same broad pen with its two short ends round, so
    the thick and thin strokes stay but the edges come out smooth, with no bumps where the pen's corners take turns)
    or oval (an ellipse of the same size)."""
    nib = nib or "round"
    if nib not in STROKE_NIBS:
        raise EngineError(f"nib must be one of {sorted(STROKE_NIBS)}", "invalid_params")
    cap, extend = _ff_cap(cap)
    if nib == "round":
        out.stroke("circular", width, cap, join, extendcap=extend)
        return
    r = 0.15 if ratio is None else float(ratio)
    if not 0 < r <= 1:
        raise EngineError("ratio must be greater than 0 and at most 1", "invalid_params")
    thick = max(1.0, width * r)
    a = math.radians(angle or 0.0)
    if nib == "rounded":
        out.stroke("convex", _rounded_nib(ff, width, thick), a, cap, join, extendcap=extend)
        return
    out.stroke("calligraphic" if nib == "flat" else "elliptical", width, thick, a, cap, join, extendcap=extend)


def _summary_stroke(contours: list) -> list:
    """Stroked paths as filled outlines with the editor's pen, for the overview's pictures. A path with width points
    is drawn at the average of its widths: close enough for a thumbnail (Expand stroke follows them exactly)."""
    ff, pen = load_fontforge(), model.STROKE_PEN
    cap, join = _stroke_args(pen.get("cap"), pen.get("join"))
    out: list = []
    plain = [c for c in contours if not any("w" in p for p in c["points"])]
    groups = [(plain, pen["width"])] if plain else []
    for c in contours:
        ws = [p["w"] for p in c["points"] if "w" in p]
        if ws:
            groups.append(([c], sum(ws) / len(ws)))
    for group, width in groups:
        layer = contours_to_layer(ff, group, False)
        _apply_stroke(ff, layer, max(1.0, float(width)), cap, join, pen.get("nib"), pen.get("angle"), pen.get("ratio"))
        out += _clean_outline(layer, False)
    return out


model.SUMMARY_STROKE = _summary_stroke


@command(
    "view.setStrokePen",
    "The editor's stroke pen, which the overview uses to draw stroked paths that are not expanded yet: width (font "
    "units), cap, join, nib, angle, ratio as in glyph.strokeOutline. Returns {changed: {fontId: [glyph names whose "
    "picture depends on it]}}",
    width=Param(float), cap=Param(str, False, "round, butt or square"), join=Param(str, False, "round, miter or bevel"),
    nib=Param(str, False, "round, flat, rounded or oval"), angle=Param(float, False, "degrees"),
    ratio=Param(float, False, "nib thickness / width"),
)
def view_set_stroke_pen(session: Session, width: float, cap: str | None = None, join: str | None = None,
                        nib: str | None = None, angle: float | None = None, ratio: float | None = None) -> dict[str, Any]:
    cap, join = _stroke_args(cap, join)
    if not width > 0:
        raise EngineError("width must be greater than 0", "invalid_params")
    if (nib or "round") not in STROKE_NIBS:
        raise EngineError(f"nib must be one of {sorted(STROKE_NIBS)}", "invalid_params")
    pen = {"width": float(width), "cap": cap, "join": join, "nib": nib or "round", "angle": 30.0 if angle is None else float(angle),
           "ratio": 0.2 if ratio is None else float(ratio)}
    if pen == model.STROKE_PEN:
        return {"changed": {}}
    model.STROKE_PEN = pen
    changed = {}
    for fid, entry in session.fonts.items():
        names = [g.glyphname for g in entry.font.glyphs() if has_strokes(g)]
        if names:
            changed[fid] = names
    return {"changed": changed}


def _rounded_nib(ff, width: float, thick: float):
    """A broad pen `width` long and `thick` across, lying along x, its two ends half circles: wound clockwise, as
    FontForge wants a nib."""
    r = thick / 2
    hw = max(width / 2, r)
    c = ff.contour()
    # Bottom edge left to right, the right end's half circle up, the top edge back, the left end's half circle down;
    # each half circle as two quarter arcs. Edges of no length are left out (FontForge refuses tiny splines).
    k = _KAPPA * r
    c.moveTo(-hw + r, -r)
    if hw - r > 0.25:
        c.lineTo(hw - r, -r)
    c.cubicTo((hw - r + k, -r), (hw, -k), (hw, 0))
    c.cubicTo((hw, k), (hw - r + k, r), (hw - r, r))
    if hw - r > 0.25:
        c.lineTo(-hw + r, r)
    c.cubicTo((-hw + r - k, r), (-hw, k), (-hw, 0))
    c.cubicTo((-hw, -k), (-hw + r - k, -r), (-hw + r, -r))
    c.closed = True
    c.reverseDirection()
    return c


def _ff_cap(cap: str) -> tuple[str, float]:
    """FontForge's cap name and cap extension: it takes "square" but draws it flush, like butt; a square cap is a
    butt cap carried on by half the pen."""
    return ("butt", 0.5) if cap == "square" else (cap, 0.0)


def _clean_outline(out, quadratic: bool) -> list:
    out.removeOverlap()  # before correctDirection, which would flip a shape lying inside a ring's hole
    out.simplify(0.5, ("mergelines", "smoothcurves"))
    out.addExtrema("only_good_rm")
    if quadratic:
        out.is_quadratic = True
    return [c for c in _finish(out) if _solid(c)]


@command(
    "glyph.offset",
    "Offset path: grow (distance > 0) or shrink (distance < 0) closed shapes by a distance in font units, counters "
    "moving the other way. join: round (default), miter (sharp corners) or bevel. contours: indices, default all "
    "closed contours. A shape that shrinks away disappears. One undo step; the results replace the contours at the "
    "end of the list (resultContours)",
    mutates=True,
    fontId=Param(str), name=Param(str), distance=Param(float, True, "font units; negative shrinks"),
    join=Param(str, False, "round, miter or bevel"), contours=Param(list, False, "contour indices, default all"),
    layer=Param(str, False, "default Fore"),
)
def glyph_offset(session: Session, fontId: str, name: str, distance: float, join: str | None = None,
                 contours: list | None = None, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    _, join = _stroke_args(None, join)
    if distance == 0:
        raise EngineError("distance must not be 0", "invalid_params")
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    picked = [i for i in _indices(contours, len(current)) if current[i].get("closed") and len(current[i]["points"]) > 2]
    if not picked:
        raise EngineError("Offset path works on closed contours; none were given", "invalid_params")
    result: list = []
    for s in _builder_shapes(current, picked):
        shape = contours_to_layer(ff, s, False)
        shape.correctDirection()
        ring = shape.dup()
        ring.stroke("circular", abs(distance) * 2, "butt", join)
        ring.correctDirection()
        if distance > 0:
            out = shape.dup()
            out += ring
            result += _clean_outline(out, quadratic)
        else:
            ring.removeOverlap()
            result += _clean_outline(_safe_minus(shape, ring), quadratic)
    return _replace_contours(session, entry, name, layer, current, picked, result, "Offset path")


@command(
    "glyph.outlineStroke",
    "Outline stroke: turn contours into filled outlines of the given width, as if drawn with a pen along them. "
    "Open paths become a band with caps; a closed contour becomes a ring. cap: round (default), butt or square; "
    "join: round (default), miter or bevel. nib: round (default), flat (a broad calligraphy pen, thick and thin "
    "strokes), rounded (the broad pen with round ends: the same contrast with smooth edges) or oval; for flat, "
    "rounded and oval, angle (degrees, default 0) and ratio (pen thickness / width, default "
    "0.15). contours: indices, default all. One undo step; the results replace the contours at the end of the "
    "list (resultContours)",
    mutates=True,
    fontId=Param(str), name=Param(str), width=Param(float, True, "stroke width, font units"),
    cap=Param(str, False, "round, butt or square"), join=Param(str, False, "round, miter or bevel"),
    nib=Param(str, False, "round, flat, rounded or oval"), angle=Param(float, False, "pen angle in degrees, flat, rounded and oval"),
    ratio=Param(float, False, "pen thickness / width, flat and oval"),
    contours=Param(list, False, "contour indices, default all"), layer=Param(str, False, "default Fore"),
)
def glyph_outline_stroke(session: Session, fontId: str, name: str, width: float, cap: str | None = None,
                         join: str | None = None, nib: str | None = None, angle: float | None = None,
                         ratio: float | None = None, contours: list | None = None,
                         layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    cap, join = _stroke_args(cap, join)
    if not width > 0:
        raise EngineError("width must be greater than 0", "invalid_params")
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    picked = [i for i in _indices(contours, len(current)) if len(current[i]["points"]) > 1]
    if not picked:
        raise EngineError("no contours to stroke", "invalid_params")
    out = contours_to_layer(ff, [current[i] for i in picked], False)
    _apply_stroke(session.fontforge, out, width, cap, join, nib, angle, ratio)
    return _replace_contours(session, entry, name, layer, current, picked, _clean_outline(out, quadratic), "Outline stroke")


@command(
    "stroke.outline",
    "Preview of Outline stroke without changing any glyph: the filled outlines of the given contours stroked with "
    "width, cap, join and nib as in glyph.outlineStroke. Returns {contours}",
    contours=Param(list, True, "contours ({closed, points}) to stroke"), width=Param(float, True, "font units"),
    cap=Param(str, False, "round, butt or square"), join=Param(str, False, "round, miter or bevel"),
    nib=Param(str, False, "round, flat, rounded or oval"), angle=Param(float, False, "pen angle in degrees"),
    ratio=Param(float, False, "pen thickness / width"), quadratic=Param(bool, False, "TrueType curves"),
)
def stroke_outline(session: Session, contours: list, width: float, cap: str | None = None, join: str | None = None,
                   nib: str | None = None, angle: float | None = None, ratio: float | None = None,
                   quadratic: bool = False) -> dict[str, Any]:
    cap, join = _stroke_args(cap, join)
    if not width > 0:
        raise EngineError("width must be greater than 0", "invalid_params")
    picked = [c for c in contours if isinstance(c, dict) and len(c.get("points", [])) > 1]
    if not picked:
        return {"contours": []}
    try:
        out = contours_to_layer(session.fontforge, picked, False)
    except OutlineError as err:
        raise EngineError(f"contours: {err}", "invalid_params") from err
    _apply_stroke(session.fontforge, out, width, cap, join, nib, angle, ratio)
    return {"contours": _clean_outline(out, quadratic)}


@command(
    "glyph.brush",
    "Paint a filled shape along a stroke, like a blob brush: the stroke is outlined at the given width with round "
    "joins, overlaps are removed, and with merge (default) closed contours it overlaps are joined into it. stroke: "
    "one open contour ({closed: false, points}) as the centre line, curves allowed; width: font units; cap: round "
    "(default), butt or square. The new shape goes to the end of the contour list (resultContours)",
    mutates=True,
    fontId=Param(str), name=Param(str), stroke=Param(dict), width=Param(float, True, "stroke width, font units"),
    cap=Param(str, False, "round, butt or square"), merge=Param(bool, False, "join overlapping shapes, default true"),
    layer=Param(str, False, "default Fore"),
)
def glyph_brush(session: Session, fontId: str, name: str, stroke: dict, width: float, cap: str | None = None,
                merge: bool = True, layer: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    layer = _check_layer(entry.font, layer or DEFAULT_LAYER)
    glyph = _glyph(entry, name)
    cap = cap or "round"
    if cap not in BRUSH_CAPS:
        raise EngineError(f"cap must be one of {sorted(BRUSH_CAPS)}", "invalid_params")
    if not width > 0:
        raise EngineError("width must be greater than 0", "invalid_params")
    ff, quadratic = session.fontforge, bool(glyph.layers[layer].is_quadratic)
    centre = dict(stroke, closed=False)
    try:
        painted = contours_to_layer(ff, [centre], False)
    except OutlineError as err:
        raise EngineError(f"stroke: {err}", "invalid_params") from err
    if len(centre.get("points", [])) < 2:
        raise EngineError("stroke needs at least two points", "invalid_params")
    ffcap, extend = _ff_cap(cap)
    painted.stroke("circular", width, ffcap, "round", extendcap=extend)
    painted.removeOverlap()
    current = [contour_to_dict(c) for c in glyph.layers[layer]]
    touched: list[int] = []
    if merge:
        bx0, by0, bx1, by1 = painted.boundingBox()
        for i, c in enumerate(current):
            xs = [p["x"] for p in c["points"]]
            ys = [p["y"] for p in c["points"]]
            if c.get("closed") and xs and min(xs) <= bx1 and max(xs) >= bx0 and min(ys) <= by1 and max(ys) >= by0:
                touched.append(i)
        if touched:
            painted += contours_to_layer(ff, [current[i] for i in touched], False)
            painted.removeOverlap()
    # Offsetting curves adds points; a tolerance that grows with the width removes them without a visible change.
    painted.simplify(max(1.0, width * 0.03), ("mergelines", "smoothcurves"))
    painted.addExtrema("only_good_rm")
    if quadratic:
        painted.is_quadratic = True
    result = _finish(painted)
    if not touched:
        # Nothing replaced: append the new shape on its own.
        before = _snapshot(glyph, layer)
        _write(session, entry, name, layer, current + result)
        after = _snapshot(entry.font[name], layer)
        _commit(session, entry, f"Brush in {name}", [name],
                lambda: _restore(session, entry, name, before),
                lambda: _restore(session, entry, name, after))
        payload = _glyph_payload(entry, name, layer)
        payload.update(changed=True, resultContours=list(range(len(current), len(current) + len(result))))
        return payload
    return _replace_contours(session, entry, name, layer, current, touched, result, "Brush")


@command(
    "guides.set",
    "Replace the guidelines of one glyph (scope glyph) or of the whole font (scope font), in one undo step. guides: "
    "[{x, y, angle}, ...], each an endless line through (x, y) at angle degrees (0 horizontal, 90 vertical). Font "
    "guides show in every glyph and export to UFO; glyph guides are saved in .sfd files. name: the glyph shown "
    "(its data is returned)",
    mutates=True,
    fontId=Param(str), name=Param(str), scope=Param(str, True, "glyph or font"), guides=Param(list),
)
def guides_set(session: Session, fontId: str, name: str, scope: str, guides: list) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    if scope not in ("glyph", "font"):
        raise EngineError("scope must be 'glyph' or 'font'", "invalid_params")
    new = _check_guides(guides)
    font = entry.font
    if scope == "font":
        old = _font_guides(font)
        apply = lambda value: lambda: _set_font_guides(session, font, value)  # noqa: E731
        label = "Font guides"
    else:
        old = _glyph_guides(glyph)
        apply = lambda value: lambda: _set_glyph_guides(entry.font[name], value)  # noqa: E731
        label = f"Guides in {name}"
    apply(new)()
    _commit(session, entry, label, [name], apply(old), apply(new))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


@command(
    "font.addGlyphs", "Add empty glyphs for Unicode code points; existing ones are skipped", mutates=True,
    fontId=Param(str), unicodes=Param(list, True, "code points as integers"),
)
def font_add_glyphs(session: Session, fontId: str, unicodes: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not all(isinstance(u, int) and not isinstance(u, bool) and 0 <= u <= 0x10FFFF for u in unicodes):
        raise EngineError("unicodes must be integers between 0 and 0x10FFFF", "invalid_params")
    if len(unicodes) > 20000:
        raise EngineError("at most 20000 code points at a time", "invalid_params")
    existing = {g.unicode for g in font.glyphs() if g.unicode >= 0}
    specs = []
    for u in dict.fromkeys(unicodes):
        if u in existing:
            continue
        name = glyph_name(u)  # our own table: FontForge's naming reads its last-opened font
        if name in font:
            continue
        # A width that suits the letter (W wide, i narrow), so the editor's side guides fit it from the start.
        width = default_width(u, font.em, font.os2_capheight, font.os2_xheight)
        specs.append((u, name, width))

    def create() -> None:
        for u, name, width in specs:
            font.createChar(u, name).width = width

    def remove() -> None:
        for _, name, _ in specs:
            if name in font:
                font.removeGlyph(name)

    from .component_commands import after_states, apply_states, build_composites

    create()
    names = [name for _, name, _ in specs]
    composites: dict[str, Any] = {"built": [], "noAnchor": []}
    if names:
        # New accented letters whose letter and accent are already drawn come in built from them.
        before, report = build_composites(session, entry, names, only_ready=True)
        composites = {"built": report["built"], "noAnchor": report["noAnchor"]}
        built = after_states(entry, before)

        def redo() -> None:
            create()
            apply_states(session, entry, built)

        _commit(session, entry, f"Add {len(names)} glyph{'s' if len(names) != 1 else ''}", names, remove, redo)
    return {"added": names, "composites": composites, "history": entry.history()}


# -- history -------------------------------------------------------------------

def _step(session: Session, fontId: str, forward: bool) -> dict[str, Any]:
    entry = session.get(fontId)
    source, target = (entry.redo_stack, entry.undo_stack) if forward else (entry.undo_stack, entry.redo_stack)
    if not source:
        raise EngineError(f"nothing to {'redo' if forward else 'undo'}", "nothing_to_redo" if forward else "nothing_to_undo")
    item = source.pop()
    (item.redo if forward else item.undo)()
    target.append(item)
    if item.reload:
        entry.dirty = True
        session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=item.glyphs, reload=True)
    else:
        _changed(session, entry, item.glyphs)
    return {"label": item.label, "glyphs": item.glyphs, "history": entry.history()}


@command("font.undo", "Undo the last change to this font", mutates=True, fontId=Param(str))
def font_undo(session: Session, fontId: str) -> dict[str, Any]:
    return _step(session, fontId, forward=False)


@command("font.redo", "Redo the last undone change", mutates=True, fontId=Param(str))
def font_redo(session: Session, fontId: str) -> dict[str, Any]:
    return _step(session, fontId, forward=True)
