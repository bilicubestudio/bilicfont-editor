"""M8: Pathfinder and path clean-ups on selected contours (glyph.pathOp)."""

from __future__ import annotations

import pytest

from bilic_engine.commands import REGISTRY, EngineError, Session


@pytest.fixture
def session():
    s = Session()
    yield s
    s.close_all()


def call(session, name, /, **params):
    return REGISTRY.call(session, name, params)


def square(x0, y0, x1, y1):
    """Closed clockwise square, the way the Rectangle tool draws it."""
    return {"closed": True, "points": [
        {"x": x0, "y": y0, "type": "line"}, {"x": x0, "y": y1, "type": "line"},
        {"x": x1, "y": y1, "type": "line"}, {"x": x1, "y": y0, "type": "line"},
    ]}


def corners(contour):
    return sorted((round(p["x"]), round(p["y"])) for p in contour["points"] if "type" in p)


def area(contour):
    on = [(p["x"], p["y"]) for p in contour["points"] if "type" in p]
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(on, on[1:] + on[:1])) / 2


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def setup(session, fid, contours):
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=contours)


A, B = square(0, 0, 100, 100), square(50, 50, 150, 150)
KEEP = square(300, 0, 400, 100)


def test_pathfinder_operations(session, font):
    cases = {
        "unite": [[(0, 0), (0, 100), (50, 100), (50, 150), (100, 0), (100, 50), (150, 50), (150, 150)]],
        "intersect": [[(50, 50), (50, 100), (100, 50), (100, 100)]],
        "minusFront": [[(0, 0), (0, 100), (50, 50), (50, 100), (100, 0), (100, 50)]],
    }
    for op, expected in cases.items():
        setup(session, font, [KEEP, A, B])
        out = call(session, "glyph.pathOp", fontId=font, name="A", op=op, contours=[1, 2])
        # The untouched contour stays first; the result is appended and reported.
        assert corners(out["contours"][0]) == corners(KEEP)
        assert out["resultContours"] == list(range(1, len(out["contours"])))
        assert [corners(c) for c in out["contours"][1:]] == expected, op
        assert all(area(c) < 0 for c in out["contours"][1:]), f"{op}: outer contours stay clockwise"

    setup(session, font, [A, B])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="exclude")
    # The union's outline with the shared square as a counter (a hole runs counter-clockwise).
    outer, hole = sorted(out["contours"], key=lambda c: -len(corners(c)))
    assert len(corners(outer)) == 8 and area(outer) < 0
    assert corners(hole) == [(50, 50), (50, 100), (100, 50), (100, 100)] and area(hole) > 0


def test_cleanups_and_undo(session, font):
    setup(session, font, [A, B])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="reverse", contours=[0])
    reversed_a = next(c for c in out["contours"] if corners(c) == corners(A))
    assert area(reversed_a) > 0
    call(session, "font.undo", fontId=font)
    back = call(session, "glyph.get", fontId=font, name="A")
    assert all(area(c) < 0 for c in back["contours"])

    out = call(session, "glyph.pathOp", fontId=font, name="A", op="removeOverlap")
    assert len(out["contours"]) == 1


def test_path_op_errors(session, font):
    setup(session, font, [A, B])
    with pytest.raises(EngineError):
        call(session, "glyph.pathOp", fontId=font, name="A", op="unite", contours=[0])
    with pytest.raises(EngineError):
        call(session, "glyph.pathOp", fontId=font, name="A", op="melt")
    with pytest.raises(EngineError):
        call(session, "glyph.pathOp", fontId=font, name="A", op="round", contours=[5])
