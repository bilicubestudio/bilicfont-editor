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
