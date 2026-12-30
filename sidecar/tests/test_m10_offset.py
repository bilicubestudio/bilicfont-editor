"""Offset path and Outline stroke."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401
from test_m10_shape_builder import box, put, rect


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def ons(c):
    return [(p["x"], p["y"]) for p in c["points"] if "type" in p]


def test_grow_with_each_join(session, font):
    put(session, font, rect(0, 0, 200, 200))
    g = call(session, "glyph.offset", fontId=font, name="A", distance=20, join="miter")
    assert len(g["contours"]) == 1 and box(g["contours"]) == (-20, -20, 220, 220)
    assert len(ons(g["contours"][0])) == 4  # sharp corners
    call(session, "font.undo", fontId=font)
    g = call(session, "glyph.offset", fontId=font, name="A", distance=20)
    assert box(g["contours"]) == (-20, -20, 220, 220) and len(ons(g["contours"][0])) == 8  # rounded corners
    assert g["history"]["undoLabel"] == "Offset path in A"


def test_shrink_and_counters(session, font):
    hole = rect(50, 50, 150, 150)
    hole["points"].reverse()
    put(session, font, rect(0, 0, 200, 200), hole)
    g = call(session, "glyph.offset", fontId=font, name="A", distance=-10, join="miter")
    boxes = sorted(box([c]) for c in g["contours"])
    assert boxes == [(10, 10, 190, 190), (40, 40, 160, 160)]  # outer shrinks, counter grows


def test_shrink_away(session, font):
    put(session, font, rect(0, 0, 40, 40), rect(100, 0, 300, 200))
    g = call(session, "glyph.offset", fontId=font, name="A", distance=-30, join="miter")
    assert [box([c]) for c in g["contours"]] == [(130, 30, 270, 170)]


def test_outline_stroke_open_and_closed(session, font):
    line = {"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 200, "y": 0, "type": "line"}]}
    put(session, font, line, rect(300, 0, 500, 200))
    g = call(session, "glyph.outlineStroke", fontId=font, name="A", width=20, cap="butt", join="miter")
    boxes = sorted(box([c]) for c in g["contours"])
    assert boxes == [(0, -10, 200, 10), (290, -10, 510, 210), (310, 10, 490, 190)]  # band, ring outside and in
    assert g["history"]["undoLabel"] == "Outline stroke in A"


def test_bad_input(session, font):
    put(session, font, rect(0, 0, 200, 200))
    with pytest.raises(EngineError):
        call(session, "glyph.offset", fontId=font, name="A", distance=0)
    with pytest.raises(EngineError):
        call(session, "glyph.offset", fontId=font, name="A", distance=5, join="sharp")
    with pytest.raises(EngineError):
        call(session, "glyph.outlineStroke", fontId=font, name="A", width=-1)


def test_grow_shrinks_the_counter(session, font):
    hole = rect(50, 50, 150, 150)
    hole["points"].reverse()
    put(session, font, rect(0, 0, 200, 200), hole)
    g = call(session, "glyph.offset", fontId=font, name="A", distance=10, join="miter")
    assert sorted(box([c]) for c in g["contours"]) == [(-10, -10, 210, 210), (60, 60, 140, 140)]
