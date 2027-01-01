"""Clean-ups (M18.5): inflections, hundredths, cluster, simplify options, cleanup glyph, many glyphs at once."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401

S_CURVE = {"closed": False, "points": [
    {"x": 0, "y": 0, "type": "move"}, {"x": 100, "y": 0}, {"x": 0, "y": 200}, {"x": 100, "y": 200, "type": "curve"}]}
# A square with a doubled point and a point in the middle of a straight side.
BUSY = {"closed": True, "points": [
    {"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 50, "type": "line"}, {"x": 0, "y": 100, "type": "line"},
    {"x": 100, "y": 100, "type": "line"}, {"x": 100, "y": 100, "type": "line"}, {"x": 100, "y": 0, "type": "line"}]}


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x43])
    return fid


def _ons(g):
    return [p for c in g["contours"] for p in c["points"] if "type" in p]


def test_add_inflections(session, font):
    call(session, "glyph.setOutline", fontId=font, name="A", contours=[S_CURVE])
    g = call(session, "glyph.pathOp", fontId=font, name="A", op="addInflections")
    assert len(_ons(g)) == 3


def test_cleanup_and_simplify_options(session, font):
    call(session, "glyph.setOutline", fontId=font, name="A", contours=[BUSY])
    g = call(session, "glyph.pathOp", fontId=font, name="A", op="cleanup")
    assert len(_ons(g)) == 4
    call(session, "glyph.setOutline", fontId=font, name="B", contours=[BUSY])
    g = call(session, "glyph.pathOp", fontId=font, name="B", op="simplify", options={"error": 1, "flags": ["mergelines"]})
    assert len(_ons(g)) == 4
    with pytest.raises(EngineError, match="simplify flags"):
        call(session, "glyph.pathOp", fontId=font, name="B", op="simplify", options={"flags": ["tidy"]})


def test_round_hundredths_and_cluster(session, font):
    c = {"closed": True, "points": [{"x": 0.123, "y": 0, "type": "line"}, {"x": 0, "y": 100.456, "type": "line"},
                                     {"x": 100, "y": 100, "type": "line"}, {"x": 100.05, "y": 0.04, "type": "line"}]}
    call(session, "glyph.setOutline", fontId=font, name="A", contours=[c])
    g = call(session, "glyph.pathOp", fontId=font, name="A", op="roundHundredths")
    assert {(p["x"], p["y"]) for p in _ons(g)} >= {(0.12, 0), (0, 100.46)}
    g = call(session, "glyph.pathOp", fontId=font, name="A", op="cluster", options={"within": 0.5, "max": 1})
    assert len(_ons(g)) == 4


def test_many_glyphs_one_undo(session, font):
    for n in ("A", "B"):
        call(session, "glyph.setOutline", fontId=font, name=n, contours=[BUSY])
    r = call(session, "glyphs.pathOp", fontId=font, op="cleanup")
    assert r["changed"] == ["A", "B"]
    call(session, "font.undo", fontId=font)
    assert len(_ons(call(session, "glyph.get", fontId=font, name="A"))) == 6
    with pytest.raises(EngineError, match="unknown op"):
        call(session, "glyphs.pathOp", fontId=font, op="unite")


def test_no_change_no_undo_step(session, font):
    call(session, "glyph.setOutline", fontId=font, name="A", contours=[BUSY])
    label = call(session, "font.history", fontId=font)["undoLabel"]
    g = call(session, "glyph.pathOp", fontId=font, name="A", op="roundHundredths")
    assert g["changed"] is False
    assert call(session, "font.history", fontId=font)["undoLabel"] == label
    assert call(session, "glyph.pathOp", fontId=font, name="A", op="cleanup")["changed"] is True


def test_cluster_keeps_quadratic_outline(session):
    from bilic_engine.commands.glyph_commands import _path_op
    q = {"closed": True, "points": [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 100, "type": "line"}, {"x": 50, "y": 150},
                                     {"x": 100, "y": 100, "type": "qcurve"}, {"x": 100, "y": 0, "type": "line"}]}
    out = _path_op(session.fontforge, "cluster", [q], True, {})
    assert [p.get("type") for p in out[0]["points"]] == [p.get("type") for p in q["points"]]

