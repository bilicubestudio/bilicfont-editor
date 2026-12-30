"""Brush: a stroke becomes a filled shape at the brush width, merged into the shapes it overlaps."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def line(*pts):
    return {"closed": False, "points": [{"x": x, "y": y, "type": "move" if i == 0 else "line"} for i, (x, y) in enumerate(pts)]}


def bbox(c):
    xs = [p["x"] for p in c["points"]]
    ys = [p["y"] for p in c["points"]]
    return min(xs), min(ys), max(xs), max(ys)


def test_a_straight_stroke_becomes_a_rounded_bar(session, font):
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=line((100, 300), (400, 300)), width=60)
    assert g["changed"] and g["resultContours"] == [0]
    c = g["contours"][0]
    assert c["closed"]
    assert bbox(c) == (70, 270, 430, 330)  # round caps reach half the width past the ends
    assert any("type" not in p for p in c["points"])  # the caps are curves


def test_butt_caps_and_undo(session, font):
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=line((100, 300), (400, 300)), width=60, cap="butt")
    assert bbox(g["contours"][0]) == (100, 270, 400, 330)
    assert g["history"]["undoLabel"] == "Brush in A"
    call(session, "font.undo", fontId=font)
    assert call(session, "glyph.get", fontId=font, name="A")["contours"] == []


def test_overlapping_strokes_merge_unless_merge_is_off(session, font):
    call(session, "glyph.brush", fontId=font, name="A", stroke=line((100, 300), (400, 300)), width=60)
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=line((250, 100), (250, 500)), width=60)
    assert len(g["contours"]) == 1  # a plus sign, one outline
    assert bbox(g["contours"][0]) == (70, 70, 430, 530)
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=line((600, 100), (600, 500)), width=40)
    assert len(g["contours"]) == 2  # apart: a shape of its own
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=line((560, 300), (700, 300)), width=40, merge=False)
    assert len(g["contours"]) == 3


def test_curved_stroke_and_bad_input(session, font):
    arc = {"closed": False, "points": [
        {"x": 100, "y": 100, "type": "move"}, {"x": 100, "y": 300}, {"x": 300, "y": 300}, {"x": 300, "y": 100, "type": "curve"}]}
    g = call(session, "glyph.brush", fontId=font, name="A", stroke=arc, width=40)
    assert len(g["contours"]) == 1
    with pytest.raises(EngineError):
        call(session, "glyph.brush", fontId=font, name="A", stroke=line((0, 0), (10, 0)), width=0)
    with pytest.raises(EngineError):
        call(session, "glyph.brush", fontId=font, name="A", stroke=line((0, 0), (10, 0)), width=10, cap="arrow")


def test_a_wavy_stroke_comes_out_clean(session, font):
    wave = {"closed": False, "points": [
        {"x": 600, "y": -450, "type": "move"}, {"x": 614, "y": -434}, {"x": 646, "y": -391},
        {"x": 670, "y": -391, "type": "curve"}, {"x": 733, "y": -391}, {"x": 773, "y": -509},
        {"x": 820, "y": -509, "type": "curve"}, {"x": 857, "y": -509}, {"x": 878, "y": -476},
        {"x": 900, "y": -450, "type": "curve"}]}
    c = call(session, "glyph.brush", fontId=font, name="A", stroke=wave, width=60)["contours"][0]
    ons = [(p["x"], p["y"]) for p in c["points"] if "type" in p]
    assert len(ons) <= 12, ons
    assert all(ons[i] != ons[(i + 1) % len(ons)] for i in range(len(ons))), "zero-length segment"
