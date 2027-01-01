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


def reversed_square(x0, y0, x1, y1):
    """The same square drawn the other way round (counterclockwise), as a pen or pencil stroke can come out."""
    c = square(x0, y0, x1, y1)
    c["points"].reverse()
    return c


def filled(contours, x, y):
    """Whether (x, y) is filled, by winding, from the contours' on-curve polygons (enough for straight sides)."""
    w = 0
    for c in contours:
        on = [(p["x"], p["y"]) for p in c["points"] if "type" in p]
        for (x0, y0), (x1, y1) in zip(on, on[1:] + on[:1]):
            if (y0 <= y) != (y1 <= y) and x0 + (y - y0) / (y1 - y0) * (x1 - x0) > x:
                w += 1 if y1 > y0 else -1
    return w != 0


def test_pathfinder_ignores_which_way_each_contour_runs(session, font):
    # Each picked contour is a shape, whichever way it was drawn; before, a contour drawn the other way counted
    # as a hole: Unite left both, Intersect and Exclude left nothing.
    only_a, both, only_b, outside = (25, 25), (75, 75), (125, 125), (125, 25)
    want = {
        "unite": {only_a: True, both: True, only_b: True, outside: False},
        "minusFront": {only_a: True, both: False, only_b: False, outside: False},
        "intersect": {only_a: False, both: True, only_b: False, outside: False},
        "exclude": {only_a: True, both: False, only_b: True, outside: False},
    }
    for pair in ([A, reversed_square(50, 50, 150, 150)], [reversed_square(0, 0, 100, 100), B],
                 [reversed_square(0, 0, 100, 100), reversed_square(50, 50, 150, 150)]):
        for op, spots in want.items():
            setup(session, font, pair)
            out = call(session, "glyph.pathOp", fontId=font, name="A", op=op)["contours"]
            for (x, y), inside in spots.items():
                assert filled(out, x, y) == inside, (op, (x, y))


def test_pathfinder_fills_as_illustrator(session, font):
    # A ring whose counter runs the other way keeps its hole, whichever way the whole ring was drawn; a square laid
    # inside another the same way adds to it, as in Illustrator, instead of cutting a hole.
    for ring in ([square(0, 0, 300, 300), reversed_square(100, 100, 200, 200)],
                 [reversed_square(0, 0, 300, 300), square(100, 100, 200, 200)]):
        setup(session, font, ring + [square(250, 250, 400, 400)])
        out = call(session, "glyph.pathOp", fontId=font, name="A", op="unite")["contours"]
        assert filled(out, 50, 50) and filled(out, 350, 350)
        assert not filled(out, 150, 150)
    setup(session, font, [square(0, 0, 300, 300), square(100, 100, 200, 200), square(250, 250, 400, 400)])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="unite")["contours"]
    assert filled(out, 150, 150) and filled(out, 350, 350)


def test_unite_keeps_a_crossbar_laid_over_a_counter(session, font):
    # An A-like frame with a counter; a bar lies inside the frame and crosses the counter, its ends in the legs.
    # It is a shape on top, not a hole: Unite must fill the bar, not cut it out of the legs.
    frame = [square(0, 0, 300, 300), reversed_square(100, 50, 200, 250)]
    bar = square(50, 100, 250, 150)
    setup(session, font, frame + [bar])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="unite")["contours"]
    assert filled(out, 75, 125)       # the bar over a leg
    assert filled(out, 150, 125)      # the bar over the counter
    assert not filled(out, 150, 200)  # the counter above the bar stays open
    assert not filled(out, 150, 75)   # and below it


def test_group_is_kept_in_the_font(session, font):
    # Element > Group (M21.1): the group name rides on a point tag, so saving, undo and reopening keep it.
    grouped = [dict(square(0, 0, 100, 100), group="Group1"), dict(square(200, 0, 300, 100), group="Group1"),
               square(400, 0, 500, 100)]
    setup(session, font, grouped)
    out = call(session, "glyph.get", fontId=font, name="A")["contours"]
    assert [c.get("group") for c in out] == ["Group1", "Group1", None]
    assert all("name" not in p for c in out for p in c["points"])  # the tag is no point name
    with pytest.raises(EngineError):
        setup(session, font, [dict(square(0, 0, 100, 100), group="two words")])


def test_hidden_and_locked_are_kept_and_hidden_is_reported_on_export(session, font):
    # Objects panel (M21.3): both ride on point tags; hidden shapes are still exported, so the check names them.
    setup(session, font, [dict(square(0, 0, 100, 100), hidden=True), dict(square(200, 0, 300, 100), locked=True)])
    out = call(session, "glyph.get", fontId=font, name="A")["contours"]
    assert [(c.get("hidden"), c.get("locked")) for c in out] == [(True, None), (None, True)]
    assert call(session, "font.exportCheck", fontId=font)["hiddenGlyphs"] == ["A"]


def test_pathfinder_takes_a_group_as_one_object(session, font):
    # M21.4: two squares in a group and a bar over both. Minus Front with the bar in front cuts it out of both
    # squares; with the group in front, the group (both squares) is cut out of the bar.
    left, right = dict(square(0, 0, 100, 100), group="G"), dict(square(200, 0, 300, 100), group="G")
    bar = square(50, 40, 250, 60)
    setup(session, font, [left, right, bar])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="minusFront")["contours"]
    assert filled(out, 25, 25) and filled(out, 225, 25) and not filled(out, 75, 50) and not filled(out, 150, 50)
    setup(session, font, [bar, left, right])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="minusFront")["contours"]
    assert filled(out, 150, 50) and not filled(out, 75, 50) and not filled(out, 225, 50) and not filled(out, 25, 25)
    # Intersect: where the group and the bar overlap (the bar over each square), not the empty gap between them.
    setup(session, font, [left, right, bar])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="intersect")["contours"]
    assert filled(out, 75, 50) and filled(out, 225, 50) and not filled(out, 150, 50) and not filled(out, 25, 25)


def test_pathfinder_keeps_an_o_whole_and_a_group_result_in_its_group(session, font):
    # An O (outline and counter) is one object: Minus Front with a bar in front cuts the bar out, the hole stays.
    o = [square(0, 0, 300, 300), reversed_square(100, 100, 200, 200)]
    setup(session, font, o + [square(-50, 130, 350, 170)])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="minusFront")["contours"]
    # the O stays round its hole above and below the bar, and the bar is cut out of it
    assert filled(out, 50, 250) and filled(out, 150, 250) and not filled(out, 150, 185) and not filled(out, 50, 150)
    # Unite on the shapes of one group (isolation mode) keeps the result in that group.
    setup(session, font, [dict(square(0, 0, 100, 100), group="G"), dict(square(50, 50, 150, 150), group="G")])
    out = call(session, "glyph.pathOp", fontId=font, name="A", op="unite")["contours"]
    assert len(out) == 1 and out[0].get("group") == "G"
