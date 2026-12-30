"""M8: exact transforms of some or all contours (glyph.transform), for the UI panel and for AI over MCP."""

from __future__ import annotations

import pytest

from bilic_engine.commands import REGISTRY, EngineError
from test_m8_path_ops import KEEP, area, call, corners, font, session, setup, square  # noqa: F401

SQ = square(0, 0, 100, 200)


def outline(session, fid):
    return call(session, "glyph.get", fontId=fid, name="A")["contours"]


def test_move_scale_and_rotate_around_the_center(session, font):
    setup(session, font, [SQ])
    call(session, "glyph.transform", fontId=font, name="A", dx=10, dy=-5)
    assert corners(outline(session, font)[0]) == [(10, -5), (10, 195), (110, -5), (110, 195)]
    setup(session, font, [SQ])
    call(session, "glyph.transform", fontId=font, name="A", scaleX=2)
    assert corners(outline(session, font)[0]) == [(-50, 0), (-50, 200), (150, 0), (150, 200)]
    setup(session, font, [SQ])
    call(session, "glyph.transform", fontId=font, name="A", rotate=90)
    assert corners(outline(session, font)[0]) == [(-50, 50), (-50, 150), (150, 50), (150, 150)]


def test_origin_point_and_chosen_contours_only(session, font):
    setup(session, font, [KEEP, SQ])
    out = call(session, "glyph.transform", fontId=font, name="A", contours=[1], scaleY=0.5, origin=[0, 0])
    assert corners(out["contours"][0]) == corners(KEEP)
    assert corners(out["contours"][1]) == [(0, 0), (0, 100), (100, 0), (100, 100)]
    assert out["resultContours"] == [1]


def test_flip_keeps_outer_contours_clockwise_and_undoes(session, font):
    setup(session, font, [SQ])
    before = area(outline(session, font)[0])
    out = call(session, "glyph.transform", fontId=font, name="A", flip="horizontal")
    assert corners(out["contours"][0]) == corners(SQ)
    assert (area(out["contours"][0]) > 0) == (before > 0)
    assert out["history"]["undoLabel"] == "Transform in A"
    call(session, "font.undo", fontId=font)
    assert [(p["x"], p["y"]) for p in outline(session, font)[0]["points"]] == [(p["x"], p["y"]) for p in SQ["points"]]


def test_rejects_nothing_to_do_and_bad_values(session, font):
    setup(session, font, [SQ])
    with pytest.raises(EngineError):
        call(session, "glyph.transform", fontId=font, name="A")
    with pytest.raises(EngineError):
        call(session, "glyph.transform", fontId=font, name="A", scaleX=0)
    with pytest.raises(EngineError):
        call(session, "glyph.transform", fontId=font, name="A", flip="sideways")
