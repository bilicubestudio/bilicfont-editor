"""Stroke on open paths: the pure preview and nib options on Outline stroke."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401
from test_m10_shape_builder import box, put

LINE = {"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 0, "y": 400, "type": "line"}]}
DIAGONAL = {"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 300, "y": 300, "type": "line"}]}


def width_of(cs):
    x0, _, x1, _ = box(cs)
    return x1 - x0


def test_preview_caps_and_no_glyph_change(session):
    butt = call(session, "stroke.outline", contours=[LINE], width=40, cap="butt")["contours"]
    assert box(butt) == (-20, 0, 20, 400)
    square = call(session, "stroke.outline", contours=[LINE], width=40, cap="square")["contours"]
    assert box(square) == (-20, -20, 20, 420)
    assert call(session, "stroke.outline", contours=[], width=40)["contours"] == []


def test_flat_nib_gives_thick_and_thin(session):
    # A flat pen at 0 degrees: a vertical stroke is the full width wide, a horizontal one only the pen's thickness.
    v = call(session, "stroke.outline", contours=[LINE], width=100, cap="butt", nib="flat", angle=0, ratio=0.1)
    assert abs(width_of(v["contours"]) - 100) <= 1
    flat_line = {"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 400, "y": 0, "type": "line"}]}
    h = call(session, "stroke.outline", contours=[flat_line], width=100, cap="butt", nib="flat", angle=0, ratio=0.1)
    _, y0, _, y1 = box(h["contours"])
    assert abs((y1 - y0) - 10) <= 1


def test_bad_nib(session):
    with pytest.raises(EngineError):
        call(session, "stroke.outline", contours=[LINE], width=40, nib="brush")
    with pytest.raises(EngineError):
        call(session, "stroke.outline", contours=[LINE], width=40, nib="flat", ratio=0)


def test_outline_stroke_with_nib_replaces_the_path(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    put(session, fid, DIAGONAL)
    g = call(session, "glyph.outlineStroke", fontId=fid, name="A", width=80, cap="butt", nib="oval", angle=45, ratio=0.25)
    assert len(g["contours"]) == 1 and g["contours"][0]["closed"]


S_CURVE = {"closed": False, "points": [
    {"x": 360, "y": 312, "type": "move"}, {"x": 340, "y": 341}, {"x": 283, "y": 405}, {"x": 200, "y": 369, "type": "curve", "smooth": True},
    {"x": 117, "y": 334}, {"x": 60, "y": 253}, {"x": 290, "y": 169, "type": "curve"}, {"x": 438, "y": 105},
    {"x": 245, "y": -33}, {"x": 140, "y": 55, "type": "curve"}]}


def _bbox(contours):
    xs = [p["x"] for c in contours for p in c["points"]]
    ys = [p["y"] for c in contours for p in c["points"]]
    return min(xs), min(ys), max(xs), max(ys)


def test_rounded_nib_keeps_the_broad_pen_contrast(session):
    flat_line = {"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 400, "y": 0, "type": "line"}]}
    # Along the pen: the thin stroke, the pen's thickness; across it: the thick stroke, its width.
    thin = call(session, "stroke.outline", contours=[flat_line], width=80, cap="butt", nib="rounded", angle=0, ratio=0.2)
    thick = call(session, "stroke.outline", contours=[flat_line], width=80, cap="butt", nib="rounded", angle=90, ratio=0.2)
    _, y0, _, y1 = _bbox(thin["contours"])
    assert abs((y1 - y0) - 16) < 1
    _, y0, _, y1 = _bbox(thick["contours"])
    assert abs((y1 - y0) - 80) < 1


def test_rounded_nib_draws_smoother_than_the_flat_one(session):
    def on_points(nib):
        r = call(session, "stroke.outline", contours=[S_CURVE], width=80, nib=nib, angle=30, ratio=0.2)
        assert len(r["contours"]) == 1 and r["contours"][0]["closed"]
        return sum(1 for p in r["contours"][0]["points"] if "type" in p)

    assert on_points("rounded") < on_points("flat")
    # Fully round ends: a pen as thick as it is wide is a circle, and still strokes.
    assert call(session, "stroke.outline", contours=[S_CURVE], width=40, nib="rounded", ratio=1)["contours"]
