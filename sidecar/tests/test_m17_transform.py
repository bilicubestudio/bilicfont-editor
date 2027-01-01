"""Transform many glyphs and width modes (M17.12)."""

from __future__ import annotations

import math

import pytest

from bilic_engine.commands import EngineError
from bilic_engine.commands.transform_commands import steps_matrix
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x56, 0x42])
    for name in ("A", "V", "B"):
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=[square(100, 0, 300, 200)])
        call(session, "glyph.setWidth", fontId=fid, name=name, width=500)
    call(session, "kerning.set", fontId=fid, left="A", right="V", value=-60)
    return fid


def _box(session, fid, name):
    pts = [(p["x"], p["y"]) for c in call(session, "glyph.get", fontId=fid, name=name)["contours"] for p in c["points"]]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def _width(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)["width"]


def test_steps_compose_in_order():
    m = steps_matrix([{"op": "scale", "x": 200, "y": 100}, {"op": "move", "dx": 10}])
    assert m == pytest.approx((2, 0, 0, 1, 10, 0))
    # 3D: turning 60° about the vertical axis narrows to half
    assert steps_matrix([{"op": "rotate3d", "x": 0, "y": 60}])[0] == pytest.approx(0.5)


def test_scale_with_width_and_kerning_then_undo(session, font):
    call(session, "glyphs.transform", fontId=font, glyphs=["A", "V", "B"], steps=[{"op": "scale", "x": 200, "y": 100}],
         kerning=True)
    assert _box(session, font, "A") == (200, 0, 600, 200)
    assert _width(session, font, "A") == 1000
    assert call(session, "font.kerning", fontId=font)["pairs"][0]["value"] == -120
    call(session, "font.undo", fontId=font)
    assert _box(session, font, "A") == (100, 0, 300, 200)
    assert _width(session, font, "A") == 500
    assert call(session, "font.kerning", fontId=font)["pairs"][0]["value"] == -60


def test_center_origin_keeps_width_when_asked(session, font):
    call(session, "glyphs.transform", fontId=font, glyphs=["B"], steps=[{"op": "rotate", "angle": 180}],
         origin="center", width=False)
    assert _box(session, font, "B") == (100, 0, 300, 200)
    assert _width(session, font, "B") == 500


def test_flip_keeps_outline_direction(session, font):
    call(session, "glyphs.transform", fontId=font, glyphs=["A"], steps=[{"op": "flip", "axis": "horizontal"}], origin="center")
    assert call(session, "font.validate", fontId=font, checks=["wrongDirection"])["glyphs"] == []


def test_background_follows_when_asked(session, font):
    call(session, "glyph.setOutline", fontId=font, name="A", layer="Back", contours=[square(0, 0, 100, 100)])
    call(session, "glyphs.transform", fontId=font, glyphs=["A"], steps=[{"op": "move", "dx": 50}], background=True)
    back = call(session, "glyph.get", fontId=font, name="A", layer="Back")["contours"]
    assert min(p["x"] for p in back[0]["points"]) == 50


def test_bad_steps(session, font):
    with pytest.raises(EngineError, match="each step"):
        call(session, "glyphs.transform", fontId=font, glyphs=["A"], steps=[{"op": "spin"}])
    with pytest.raises(EngineError, match="as they are"):
        call(session, "glyphs.transform", fontId=font, glyphs=["A"], steps=[{"op": "rotate", "angle": 0}])


def test_width_increment_and_scale(session, font):
    call(session, "spacing.setWidth", fontId=font, glyphs=["A", "V"], width=-40, mode="increment", align="keep")
    assert _width(session, font, "A") == 460
    call(session, "spacing.setWidth", fontId=font, glyphs=["A"], width=150, mode="scale")
    assert _width(session, font, "A") == 690
    with pytest.raises(EngineError, match="out of range"):
        call(session, "spacing.setWidth", fontId=font, glyphs=["A"], width=-5000, mode="increment")


def test_components_are_transformed_once(session, font):
    call(session, "glyph.create", fontId=font, name="Aacute")
    call(session, "glyph.setComponents", fontId=font, name="Aacute", components=[{"glyph": "A", "transform": [1, 0, 0, 1, 0, 0]}])
    call(session, "glyphs.transform", fontId=font, glyphs=["A", "Aacute"], steps=[{"op": "scale", "x": 200, "y": 100}])
    parts = call(session, "glyph.get", fontId=font, name="Aacute")["componentContours"]
    xs = [p["x"] for c in parts for p in c["points"]]
    assert (min(xs), max(xs)) == (200, 600)


def test_background_stays_unless_asked(session, font):
    call(session, "glyph.setOutline", fontId=font, name="A", layer="Back", contours=[square(0, 0, 100, 100)])
    call(session, "glyphs.transform", fontId=font, glyphs=["A"], steps=[{"op": "move", "dx": 50}])
    back = call(session, "glyph.get", fontId=font, name="A", layer="Back")["contours"]
    assert min(p["x"] for p in back[0]["points"]) == 0
