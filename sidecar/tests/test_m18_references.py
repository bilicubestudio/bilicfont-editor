"""References between glyphs (M18.1): paste as component, same glyph as, dependents, build duplicates."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x43, 0x3A9, 0x2126, 0x3BC])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[square(0, 0, 100, 100)])
    call(session, "glyph.setWidth", fontId=fid, name="A", width=600)
    call(session, "glyph.setOutline", fontId=fid, name="B", contours=[square(0, 0, 50, 50)])
    return fid


def _names(session, fid):
    return {g["name"]: g for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]}


def _glyph_of(session, fid, code):
    return next(n for n, g in _names(session, fid).items() if g["unicode"] == code)


def test_paste_reference_replaces_then_undo(session, font):
    call(session, "glyph.pasteReference", fontId=font, sources=["A"], targets=["B", "C"])
    b = call(session, "glyph.get", fontId=font, name="B")
    assert [c["glyph"] for c in b["components"]] == ["A"] and b["contours"] == [] and b["width"] == 600
    call(session, "font.undo", fontId=font)
    b = call(session, "glyph.get", fontId=font, name="B")
    assert b["components"] == [] and len(b["contours"]) == 1


def test_paste_reference_adds_and_pairs(session, font):
    call(session, "glyph.pasteReference", fontId=font, sources=["A", "B"], targets=["C", _glyph_of(session, font, 0x3A9)],
         replace=False)
    assert [c["glyph"] for c in call(session, "glyph.get", fontId=font, name="C")["components"]] == ["A"]
    with pytest.raises(EngineError, match="itself"):
        call(session, "glyph.pasteReference", fontId=font, sources=["C"], targets=["A"])
    with pytest.raises(EngineError, match="copied 2 glyphs for 3"):
        call(session, "glyph.pasteReference", fontId=font, sources=["A", "B"], targets=["A", "B", "C"])


def test_same_as_moves_the_unicode_and_undo(session, font):
    call(session, "glyph.sameAs", fontId=font, source="A", targets=["C"])
    names = _names(session, font)
    assert "C" not in names
    info = call(session, "glyphInfo.get", fontId=font, name="A")
    assert [a["unicode"] for a in info["altUnicodes"]] == [0x43]
    call(session, "font.undo", fontId=font)
    assert "C" in _names(session, font)
    assert call(session, "glyphInfo.get", fontId=font, name="A")["altUnicodes"] == []
    with pytest.raises(EngineError, match="outline"):
        call(session, "glyph.sameAs", fontId=font, source="A", targets=["B"])


def test_dependents_deep_and_substitutions(session, font):
    call(session, "glyph.pasteReference", fontId=font, sources=["A"], targets=["B"])
    call(session, "glyph.pasteReference", fontId=font, sources=["B"], targets=["C"])
    d = call(session, "glyph.dependents", fontId=font, name="A")
    assert d["components"] == [{"glyph": "B", "via": None}, {"glyph": "C", "via": "B"}]


def test_build_duplicates(session, font):
    omega = _glyph_of(session, font, 0x3A9)
    call(session, "glyph.setOutline", fontId=font, name=omega, contours=[square(0, 0, 80, 80)])
    ohm = _glyph_of(session, font, 0x2126)
    r = call(session, "glyph.buildDuplicates", fontId=font, names=[ohm, "A"])
    assert r["built"][0]["component"] == omega and r["skipped"][0]["glyph"] == "A"
    assert [c["glyph"] for c in call(session, "glyph.get", fontId=font, name=ohm)["components"]] == [omega]
    # Without names, every missing duplicate whose original is in the font is added: Greek mu gives the micro sign.
    r = call(session, "glyph.buildDuplicates", fontId=font)
    assert "uni00B5" in [b["glyph"] for b in r["built"]]
    call(session, "font.undo", fontId=font)
    assert "uni00B5" not in _names(session, font)


def test_missing_duplicates_skip_extra_unicode_values(session, font):
    call(session, "glyphInfo.set", fontId=font, name="B", altUnicodes=[{"unicode": 0xB5, "variationSelector": None}])
    mu = _glyph_of(session, font, 0x3BC)
    call(session, "glyph.setOutline", fontId=font, name=mu, contours=[square(0, 0, 80, 80)])
    r = call(session, "glyph.buildDuplicates", fontId=font)
    assert "uni00B5" not in [b["glyph"] for b in r["built"]]
    assert "B" in _names(session, font)

