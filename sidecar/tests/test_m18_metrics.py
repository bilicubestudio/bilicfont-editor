"""Metrics for many glyphs (M18.2): sidebearings set/add/scale, thirds in width, remove all kern pairs."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x43])
    for n in ("A", "B"):
        call(session, "glyph.setOutline", fontId=fid, name=n, contours=[square(100, 0, 400, 500)])
        call(session, "glyph.setWidth", fontId=fid, name=n, width=600)
    return fid


def _sb(session, fid, name):
    g = call(session, "glyph.get", fontId=fid, name=name)
    box = [p for c in g["contours"] for p in c["points"]]
    xs = [p["x"] for p in box]
    return round(min(xs)), round(g["width"] - max(xs)), round(g["width"])


def test_set_add_scale_bearings_and_undo(session, font):
    r = call(session, "spacing.setBearings", fontId=font, glyphs=["A", "B", "C"], left=50)
    assert r["changed"] == ["A", "B"] and r["skipped"] == ["C"]
    assert _sb(session, font, "A") == (50, 200, 550)
    call(session, "spacing.setBearings", fontId=font, glyphs=["A"], left=10, right=-20, mode="increment")
    assert _sb(session, font, "A") == (60, 180, 540)
    call(session, "spacing.setBearings", fontId=font, glyphs=["B"], right=50, mode="scale")
    assert _sb(session, font, "B") == (50, 100, 450)
    call(session, "font.undo", fontId=font)
    assert _sb(session, font, "B") == (50, 200, 550)
    with pytest.raises(EngineError, match="negative width"):
        call(session, "spacing.setBearings", fontId=font, glyphs=["A"], left=-400, right=-400)


def test_thirds_in_width(session, font):
    call(session, "spacing.center", fontId=font, glyphs=["A"], split="thirds")
    assert _sb(session, font, "A") == (100, 200, 600)
    call(session, "spacing.setBearings", fontId=font, glyphs=["B"], left=0)
    call(session, "spacing.center", fontId=font, glyphs=["B"], split="thirds")
    assert _sb(session, font, "B") == (67, 133, 500)


def test_remove_all_kern_pairs(session, font):
    call(session, "kerning.set", fontId=font, left="A", right="B", value=-40)
    call(session, "kerning.set", fontId=font, left="B", right="C", value=-30)
    call(session, "kerning.set", fontId=font, left="C", right="A", value=-20)
    r = call(session, "kerning.removeAll", fontId=font, glyphs=["A"])
    assert r["removed"] == 2
    pairs = call(session, "font.kerning", fontId=font)["pairs"]
    assert [(p["left"], p["right"]) for p in pairs] == [("B", "C")]
    call(session, "font.undo", fontId=font)
    assert len(call(session, "font.kerning", fontId=font)["pairs"]) == 3
    assert call(session, "kerning.removeAll", fontId=font)["removed"] == 3
    assert call(session, "font.kerning", fontId=font)["pairs"] == []
