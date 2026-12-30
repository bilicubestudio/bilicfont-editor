"""M9: Knife (glyph.knife) and Eraser (glyph.erase) on filled contours."""

from __future__ import annotations

import pytest

from bilic_engine.commands import REGISTRY, EngineError
from test_m8_path_ops import KEEP, area, call, corners, font, session, setup, square  # noqa: F401

SQ = square(0, 0, 100, 100)
# The Rectangle tool draws outer contours clockwise; a hole runs the other way.
HOLE = {"closed": True, "points": list(reversed(square(30, 30, 70, 70)["points"]))}


def knife(session, fid, path, **kw):
    return call(session, "glyph.knife", fontId=fid, name="A", path=path, **kw)


def erase(session, fid, path, width, **kw):
    return call(session, "glyph.erase", fontId=fid, name="A", path=path, width=width, **kw)


def test_knife_splits_a_shape_and_leaves_others_alone(session, font):
    setup(session, font, [KEEP, SQ])
    out = knife(session, font, [[50, -20], [50, 120]])
    assert out["changed"] is True
    assert corners(out["contours"][0]) == corners(KEEP)
    pieces = sorted(corners(out["contours"][i]) for i in out["resultContours"])
    assert pieces == [[(0, 0), (0, 100), (50, 0), (50, 100)], [(50, 0), (50, 100), (100, 0), (100, 100)]]
    assert all(area(out["contours"][i]) < 0 for i in out["resultContours"]) == (area(SQ) < 0)
    assert out["history"]["undoLabel"] == "Knife in A"


def test_knife_through_a_hole_gives_two_closed_pieces(session, font):
    setup(session, font, [SQ, HOLE])
    out = knife(session, font, [[50, -20], [50, 120]])
    assert len(out["contours"]) == 2
    assert all(len(corners(c)) == 8 for c in out["contours"])  # two C shapes


def test_knife_that_misses_changes_nothing(session, font):
    setup(session, font, [SQ])
    before = call(session, "font.history", fontId=font)
    out = knife(session, font, [[200, -20], [200, 120]])
    assert out["changed"] is False
    assert call(session, "font.history", fontId=font) == before


def test_eraser_cuts_through_and_undoes(session, font):
    setup(session, font, [SQ])
    out = erase(session, font, [[-20, 50], [120, 50]], 20)
    pieces = sorted(corners(c) for c in out["contours"])
    assert pieces == [[(0, 0), (0, 40), (100, 0), (100, 40)], [(0, 60), (0, 100), (100, 60), (100, 100)]]
    assert out["history"]["undoLabel"] == "Erase in A"
    call(session, "font.undo", fontId=font)
    assert corners(call(session, "glyph.get", fontId=font, name="A")["contours"][0]) == corners(SQ)


def test_eraser_notch_click_and_wipe_out(session, font):
    setup(session, font, [SQ])
    notch = erase(session, font, [[50, 120], [50, 80]], 20)
    assert len(notch["contours"]) == 1 and len(notch["contours"][0]["points"]) > 4
    setup(session, font, [SQ])
    dot = erase(session, font, [[50, 50]], 20)  # a click erases a round hole
    assert len(dot["contours"]) == 2
    setup(session, font, [KEEP, SQ])
    gone = erase(session, font, [[-50, 50], [150, 50]], 200)
    assert [corners(c) for c in gone["contours"]] == [corners(KEEP)]
    setup(session, font, [SQ])
    assert erase(session, font, [[300, 300], [400, 300]], 20)["changed"] is False


def test_rejects_bad_paths_and_widths(session, font):
    setup(session, font, [SQ])
    with pytest.raises(EngineError):
        knife(session, font, [[0, 0]])
    with pytest.raises(EngineError):
        erase(session, font, [[0, 0], [10, 10]], 0)
    with pytest.raises(EngineError):
        erase(session, font, [], 10)
    with pytest.raises(EngineError):
        knife(session, font, [[0, 0], ["a", 1]])


def test_eraser_edge_is_a_few_clean_curves(session, font):
    """A curved drag sampled like the mouse leaves a smooth notch, not a point at every sample."""
    import math

    setup(session, font, [square(0, 0, 500, 700)])
    path = [[x, 700 + 40 * math.sin(x / 80)] for x in range(-60, 560, 15)]
    g = erase(session, font, path, 80)
    (c,) = g["contours"]
    on = [p for p in c["points"] if p.get("type")]
    assert len(on) <= 9, [(p["x"], p["y"]) for p in on]
    # The deepest point of the notch stays: the brush's lowest reach is about 700 - 40 - 40 = 620.
    assert min(p["y"] for p in on if p["y"] > 0) == pytest.approx(620, abs=3)
    # A click still erases a round hole: four extreme points.
    setup(session, font, [square(0, 0, 500, 700)])
    hole = erase(session, font, [[250, 350]], 100)["contours"][1]
    assert len([p for p in hole["points"] if p.get("type")]) == 4
