"""M17.4: Find / Replace shapes and Replace with reference."""

from __future__ import annotations

import pytest

from bilic_engine.commands.registry import EngineError
from test_m8_path_ops import call, session  # noqa: F401


def poly(pts):
    return {"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in pts]}


def rect(x, y, w, h):
    return poly([(x, y), (x, y + h), (x + w, y + h), (x + w, y)])


STEM = rect(0, 0, 60, 400)
DOT = rect(0, 600, 60, 60)
DIAMOND = poly([(30, 590), (0, 630), (30, 670), (60, 630)])
RIGHT = poly([(0, 0), (0, 100), (30, 0)])
LEFT = poly([(30, 0), (30, 100), (0, 0)])


def _font(session, glyphs):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(n) for n in glyphs])
    for name, contours in glyphs.items():
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=contours)
    return fid


def _points(session, fid, name):
    return sorted(sorted((p["x"], p["y"]) for p in c["points"])
                  for c in call(session, "glyph.get", fontId=fid, name=name)["contours"])


def _refs(session, fid, name):
    return [c["glyph"] for c in call(session, "glyph.get", fontId=fid, name=name)["components"]]


def _dots_font(session):
    return _font(session, {
        "i": [STEM, DOT],
        "j": [rect(300, -200, 60, 600), rect(300, 650, 60, 60)],  # the dot somewhere else
        "l": [rect(0, 0, 60, 700)],
        "o": [rect(0, 600, 60, 61)],  # one unit taller
        "E": [RIGHT],
        "F": [LEFT],
    })


def test_find_matches_a_shape_anywhere_in_the_glyph(session):
    fid = _dots_font(session)
    assert call(session, "glyph.find", fontId=fid, contours=[DOT])["glyphs"] == ["i", "j", "o"]
    assert call(session, "glyph.find", fontId=fid, contours=[DOT], tolerance=0)["glyphs"] == ["i", "j"]
    assert call(session, "glyph.find", fontId=fid, contours=[DOT], names=["j", "l"])["glyphs"] == ["j"]
    # A mirror image only when asked; a larger copy only with scale.
    assert call(session, "glyph.find", fontId=fid, contours=[RIGHT])["glyphs"] == ["E"]
    assert call(session, "glyph.find", fontId=fid, contours=[RIGHT], flips=True)["glyphs"] == ["E", "F"]
    assert "l" not in call(session, "glyph.find", fontId=fid, contours=[rect(0, 0, 60, 350)])["glyphs"]


def test_replace_shapes_is_one_undo_step_and_keeps_to_its_glyphs(session):
    fid = _dots_font(session)
    before = {n: _points(session, fid, n) for n in "ijo"}
    out = call(session, "glyph.replaceShapes", fontId=fid, contours=[DOT], replacement=[DIAMOND], tolerance=0)
    assert out["glyphs"] == ["i", "j"] and out["history"]["undoLabel"] == "Replace shape in 2 glyphs"
    assert _points(session, fid, "i") == sorted([sorted((p["x"], p["y"]) for p in STEM["points"]),
                                                 [(0, 630), (30, 590), (30, 670), (60, 630)]])
    assert [(300, 680), (330, 640), (330, 720), (360, 680)] in _points(session, fid, "j")  # placed where its dot was
    assert _points(session, fid, "o") == before["o"]
    call(session, "font.undo", fontId=fid)
    assert {n: _points(session, fid, n) for n in "ijo"} == before


def test_replace_shapes_can_delete_and_stay_in_the_glyphs_named(session):
    fid = _dots_font(session)
    out = call(session, "glyph.replaceShapes", fontId=fid, contours=[DOT], replacement=[], names=["i"], tolerance=0)
    assert out["glyphs"] == ["i"]
    assert len(_points(session, fid, "i")) == 1
    assert len(_points(session, fid, "j")) == 2  # outside the names: left alone
    nothing = call(session, "glyph.replaceShapes", fontId=fid, contours=[rect(0, 0, 5, 5)], replacement=[])
    assert nothing["glyphs"] == []


def test_replace_with_reference_turns_copies_into_components(session):
    fid = _font(session, {
        "o": [rect(0, 0, 300, 300)],
        "p": [rect(0, 0, 300, 300), rect(0, -200, 40, 200)],  # an o plus a descender
        "q": [rect(0, 0, 300, 305)],  # not quite
    })
    out = call(session, "glyph.replaceWithReference", fontId=fid, names=["o"])
    assert out["glyphs"] == ["p"]
    assert _refs(session, fid, "p") == ["o"] and len(_points(session, fid, "p")) == 1
    assert _refs(session, fid, "q") == []
    call(session, "font.undo", fontId=fid)
    assert _refs(session, fid, "p") == [] and len(_points(session, fid, "p")) == 2
    assert call(session, "glyph.replaceWithReference", fontId=fid, names=["q"])["glyphs"] == []


def test_find_refuses_bad_input(session):
    fid = _dots_font(session)
    with pytest.raises(EngineError):
        call(session, "glyph.find", fontId=fid, contours=[])
    with pytest.raises(EngineError):
        call(session, "glyph.find", fontId=fid, contours=[DOT], tolerance=-1)
    with pytest.raises(EngineError):
        call(session, "glyph.find", fontId=fid, contours=[DOT], names=["nope"])


def test_find_with_rotation_and_scale_and_several_contours(session):
    from bilic_engine.shapes import find_shape

    ring = [rect(0, 0, 100, 40), rect(20, 10, 60, 20)]  # a wide frame
    turned = [rect(200, 0, 40, 100), rect(210, 20, 20, 60)]  # the same frame standing up
    big = [rect(0, 0, 200, 80), rect(40, 20, 120, 40)]
    shifted_hole = [rect(0, 0, 100, 40), rect(25, 10, 60, 20)]
    assert len(find_shape(ring, turned)) == 0  # 90 degrees round: only with rotate
    assert len(find_shape(ring, turned, rotate=True)) == 1
    assert len(find_shape(ring, big)) == 0 and len(find_shape(ring, big, scale=True)) == 1
    assert len(find_shape(ring, shifted_hole)) == 0  # both contours have to fit together
    assert len(find_shape(ring, ring + [rect(500, 0, 100, 40), rect(520, 10, 60, 20)])) == 2
