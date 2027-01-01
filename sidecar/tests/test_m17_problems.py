"""Find problems (M17.10): choosing checks and limits, the new checks, and their fixes."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


def pts(*xy, closed=True):
    return {"closed": closed, "points": [{"x": x, "y": y, "type": "line", "smooth": False} for x, y in xy]}


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x43, 0x44])
    # A: a square with an extra point 1 unit from a corner.
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[pts((100, 0), (400, 0), (400, 400), (100, 400), (100, 1))])
    # B: a bottom edge that rises 3 units over 300 (about 0.6 degrees).
    call(session, "glyph.setOutline", fontId=fid, name="B", contours=[pts((100, 0), (400, 3), (400, 400), (100, 400))])
    # C: clean.
    call(session, "glyph.setOutline", fontId=fid, name="C", contours=[square(100, 0, 400, 400)])
    # D: C as a component, scaled.
    call(session, "glyph.setComponents", fontId=fid, name="D", components=[{"glyph": "C", "transform": [0.5, 0, 0, 0.5, 0, 0]}])
    return fid


def problems(session, fid, **kw):
    r = call(session, "font.validate", fontId=fid, **kw)
    return {g["name"]: g["problems"] for g in r["glyphs"]}, r


def test_new_checks_find_their_glyphs(session, font):
    found, r = problems(session, font)
    assert "closePoints" in found["A"]
    assert "nearlyHV" in found["B"]
    assert "transformedReference" in found["D"]
    assert "C" not in found
    assert r["fixes"]["closePoints"] == "mergeClosePoints"
    assert r["labels"]["nearlyHV"].startswith("Line or handle")


def test_limits_change_what_is_found(session, font):
    found, _ = problems(session, font, limits={"closePoints": 0.5, "nearlyHV": 0.2, "tooManyPoints": 4})
    assert "closePoints" not in found.get("A", [])
    assert "nearlyHV" not in found.get("B", [])
    assert "tooManyPoints" in found["A"]  # 5 points, limit 4


def test_only_chosen_checks_run(session, font):
    found, r = problems(session, font, checks=["nearlyHV"])
    assert found == {"B": ["nearlyHV"]}
    assert r["font"] == []


def test_fixes_pass_the_check_and_undo(session, font):
    before = call(session, "glyph.get", fontId=font, name="A")["contours"]
    call(session, "glyph.fix", fontId=font, names=["A", "B", "D"], operations=["mergeClosePoints", "snapNearlyHV", "unlinkTransformedRefs"])
    found, _ = problems(session, font, checks=["closePoints", "nearlyHV", "transformedReference"])
    assert found == {}
    a = call(session, "glyph.get", fontId=font, name="A")["contours"][0]["points"]
    assert len(a) == 4
    b = call(session, "glyph.get", fontId=font, name="B")["contours"][0]["points"]
    assert b[0]["y"] == b[1]["y"] == 0
    d = call(session, "glyph.get", fontId=font, name="D")
    assert not d["components"] and d["contours"]
    call(session, "font.undo", fontId=font)
    assert call(session, "glyph.get", fontId=font, name="A")["contours"] == before
    assert call(session, "glyph.get", fontId=font, name="D")["components"]


def test_problem_checks_lists_every_check(session, font):
    r = call(session, "font.problemChecks")
    codes = {c["code"]: c for c in r["checks"]}
    assert codes["closePoints"]["limit"] == 2 and codes["nearlyHV"]["unit"] == "degrees"
    assert codes["badGlyphName"]["scope"] == "glyph" and codes["kerning"]["scope"] == "font"


@pytest.mark.parametrize("kw, msg", [
    ({"checks": ["nope"]}, "unknown check"),
    ({"limits": {"openContour": 1}}, "has no limit"),
    ({"limits": {"closePoints": 0}}, "above 0"),
])
def test_rejects_bad_options(session, font, kw, msg):
    with pytest.raises(EngineError, match=msg):
        call(session, "font.validate", fontId=font, **kw)
