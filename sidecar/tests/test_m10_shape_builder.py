"""Shape Builder: overlapping shapes split into regions, which can be joined or deleted."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401


def rect(x0, y0, x1, y1):
    # clockwise in y-up: outer contour
    return {"closed": True, "points": [{"x": x0, "y": y0, "type": "line"}, {"x": x0, "y": y1, "type": "line"},
                                       {"x": x1, "y": y1, "type": "line"}, {"x": x1, "y": y0, "type": "line"}]}


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def put(session, font, *contours):
    call(session, "glyph.setOutline", fontId=font, name="A", contours=list(contours))


def box(cs):
    xs = [p["x"] for c in cs for p in c["points"]]
    ys = [p["y"] for c in cs for p in c["points"]]
    return min(xs), min(ys), max(xs), max(ys)


def test_two_overlapping_squares_make_three_regions(session, font):
    put(session, font, rect(0, 0, 200, 200), rect(100, 100, 300, 300))
    regions = call(session, "shapes.regions", fontId=font, name="A")["regions"]
    boxes = sorted(box(r["contours"]) for r in regions)
    assert boxes == [(0, 0, 200, 200), (100, 100, 200, 200), (100, 100, 300, 300)]


def test_merge_the_overlap_with_one_square_and_delete(session, font):
    put(session, font, rect(0, 0, 200, 200), rect(100, 100, 300, 300))
    regions = [box(r["contours"]) for r in call(session, "shapes.regions", fontId=font, name="A")["regions"]]
    mid = regions.index((100, 100, 200, 200))
    first = regions.index((0, 0, 200, 200))
    g = call(session, "shapes.build", fontId=font, name="A", merge=[mid, first])
    shapes = [box([c]) for c in g["contours"]]
    assert (0, 0, 200, 200) in shapes  # the joined square, overlap included
    assert (100, 100, 300, 300) in shapes  # the other square, now an L shape
    assert len(g["contours"]) == 2
    l_shape = g["contours"][shapes.index((100, 100, 300, 300))]
    assert len(l_shape["points"]) == 6, l_shape["points"]
    assert g["history"]["undoLabel"] == "Shape Builder in A"

    call(session, "font.undo", fontId=font)
    g = call(session, "shapes.build", fontId=font, name="A", remove=[mid])
    pts = [[(p["x"], p["y"]) for p in c["points"]] for c in g["contours"]]
    assert len(pts) == 2 and all(len(c) == 6 for c in pts), pts


def test_counters_stay_with_their_shape(session, font):
    ring_in = rect(50, 50, 150, 150)
    ring_in["points"].reverse()  # counter-clockwise: a hole
    put(session, font, rect(0, 0, 200, 200), ring_in, rect(250, 0, 300, 50))
    regions = call(session, "shapes.regions", fontId=font, name="A")["regions"]
    assert len(regions) == 2
    assert any(len(r["contours"]) == 2 for r in regions)  # the square with its counter


def test_bad_regions(session, font):
    put(session, font, rect(0, 0, 200, 200), rect(100, 100, 300, 300))
    with pytest.raises(EngineError):
        call(session, "shapes.build", fontId=font, name="A", merge=[9])
    with pytest.raises(EngineError):
        call(session, "shapes.build", fontId=font, name="A")


def test_shapes_that_only_touch_stay_apart_and_can_be_joined(session, font):
    notched = {"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in
                                          [(200, 100), (200, 200), (100, 200), (100, 300), (300, 300), (300, 100)]]}
    put(session, font, rect(0, 0, 200, 200), notched)
    regions = call(session, "shapes.regions", fontId=font, name="A")["regions"]
    assert sorted(box(r["contours"]) for r in regions) == [(0, 0, 200, 200), (100, 100, 300, 300)]
    g = call(session, "shapes.build", fontId=font, name="A", merge=[0, 1])
    assert len(g["contours"]) == 1 and box(g["contours"]) == (0, 0, 300, 300)


def test_leftover_points_on_straight_edges_are_dropped():
    from bilic_engine.commands.glyph_commands import _drop_redundant

    def contour(*xy):
        return {"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in xy]}

    # An L with a repeated corner and a point in the middle of an edge, as FontForge on Linux can leave them.
    c = contour((0, 0), (0, 100), (0, 200), (100, 200), (100, 100), (100, 100), (200, 100), (200, 0))
    assert [(p["x"], p["y"]) for p in _drop_redundant(c)["points"]] == [(0, 0), (0, 200), (100, 200), (100, 100), (200, 100), (200, 0)]
    # A point between two curves, and corners that turn, stay.
    curve = {"closed": True, "points": [{"x": 0, "y": 0, "type": "curve"}, {"x": 0, "y": 50}, {"x": 50, "y": 100},
                                        {"x": 100, "y": 100, "type": "curve"}, {"x": 100, "y": 0, "type": "line"}]}
    assert _drop_redundant(curve) is curve
    square = contour((0, 0), (0, 10), (10, 10), (10, 0))
    assert _drop_redundant(square) is square
