"""Order and direction of contours (M18.3)."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from bilic_engine.commands.contour_order import reorder
from test_m8_path_ops import call, session, square  # noqa: F401


def _starts(session, fid, name="A"):
    return [(c["points"][0]["x"], c["points"][0]["y"]) for c in call(session, "glyph.get", fontId=fid, name=name)["contours"]]


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42])
    call(session, "glyph.setOutline", fontId=fid, name="A",
         contours=[square(500, 0, 600, 100), square(0, 0, 100, 100), square(250, 0, 350, 100)])
    return fid


def test_reorder_steps():
    assert reorder(4, {2}, "first") == [2, 0, 1, 3]
    assert reorder(4, {1}, "last") == [0, 2, 3, 1]
    assert reorder(4, {1, 2}, "earlier") == [1, 2, 0, 3]
    assert reorder(4, {1, 2}, "later") == [0, 3, 1, 2]
    assert reorder(3, {0}, "earlier") == [0, 1, 2]


def test_order_contours_and_undo(session, font):
    before = _starts(session, font)
    r = call(session, "glyph.orderContours", fontId=font, name="A", contours=[2], to="first")
    assert r["picked"] == [0] and _starts(session, font)[0] == before[2]
    call(session, "font.undo", fontId=font)
    assert _starts(session, font) == before
    with pytest.raises(EngineError, match="first, earlier"):
        call(session, "glyph.orderContours", fontId=font, name="A", contours=[0], to="top")


def test_direction(session, font):
    call(session, "glyph.setDirection", fontId=font, name="A", clockwise=False, contours=[1])
    cs = call(session, "glyph.get", fontId=font, name="A")["contours"]

    def area(c):
        p = [(q["x"], q["y"]) for q in c["points"]]
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))

    signs = [area(c) > 0 for c in cs]
    assert signs[1] is True and signs[0] is False  # square() draws clockwise; contour 1 now runs counter-clockwise


def test_canonical_many_glyphs(session, font):
    call(session, "glyph.setOutline", fontId=font, name="B", contours=[square(0, 0, 100, 100)])
    r = call(session, "glyphs.canonical", fontId=font)
    assert r["changed"] == ["A"]
    starts = _starts(session, font)
    assert [x for x, _ in starts] == [0, 250, 500] and all(y == 0 for _, y in starts)
    call(session, "font.undo", fontId=font)
    assert [x for x, _ in _starts(session, font)] != [0, 250, 500]
