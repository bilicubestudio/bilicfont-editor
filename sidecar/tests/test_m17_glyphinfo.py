"""Glyph Info (M17.9): extra Unicode values, GDEF class, comment, substitutions/positionings, ligature carets."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401

FEA = """
languagesystem DFLT dflt;
feature smcp { sub a by a.sc; } smcp;
feature salt { sub a from [a.alt a.sc]; } salt;
feature liga { sub f i by f_i; } liga;
feature cpsp { pos A <10 0 20 0>; } cpsp;
"""


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x61, 0x66, 0x69])
    for name in ("a.sc", "a.alt", "f_i"):
        call(session, "glyph.create", fontId=fid, name=name)
    for name in ("A", "a", "f", "i", "a.sc", "a.alt", "f_i"):
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=[square(50, 0, 450, 500)])
    call(session, "font.setFeatureCode", fontId=fid, code=FEA)
    return fid


def info(session, fid, name):
    return call(session, "glyphInfo.get", fontId=fid, name=name)


def sub_of(session, fid, feature):
    return next(s for s in info(session, fid, "a")["subtables"] if s["lookup"].startswith(f"'{feature}'"))


def test_reads_substitutions_ligatures_and_users(session, font):
    a = info(session, font, "a")
    kinds = sorted((e["kind"], tuple(e["glyphs"])) for e in a["posSubs"])
    assert kinds == [("alternate", ("a.alt", "a.sc")), ("single", ("a.sc",))]
    assert info(session, font, "A")["posSubs"][0] == {**info(session, font, "A")["posSubs"][0], "kind": "position",
                                                       "value": [10, 0, 20, 0]}
    fi = info(session, font, "f_i")
    assert [(e["kind"], e["glyphs"]) for e in fi["posSubs"]] == [("ligature", ["f", "i"])]
    used = {(u["glyph"], u["how"]) for u in info(session, font, "f")["usedBy"]}
    assert ("f_i", "ligature") in used
    assert {(u["glyph"], u["how"]) for u in info(session, font, "a.sc")["usedBy"]} >= {("a", "single"), ("a", "alternate")}


def test_sets_everything_in_one_undo_step(session, font):
    call(session, "guides.set", fontId=font, scope="glyph", name="a", guides=[{"x": 0, "y": 250, "angle": 0}])
    smcp = sub_of(session, font, "smcp")["subtable"]
    r = call(session, "glyphInfo.set", fontId=font, name="a", altUnicodes=[0x251, {"unicode": 0x61, "variationSelector": 0xFE00}],
             glyphClass="baseglyph", comment="Single-storey a comes later.", posSubs=[{"subtable": smcp, "glyphs": ["a.alt"]}])
    assert r["changed"]
    a = info(session, font, "a")
    assert a["altUnicodes"] == [{"unicode": 0x251, "variationSelector": None}, {"unicode": 0x61, "variationSelector": 0xFE00}]
    assert a["glyphClass"] == "baseglyph" and a["comment"] == "Single-storey a comes later."
    assert [(e["kind"], e["glyphs"]) for e in a["posSubs"]] == [("single", ["a.alt"])]
    # The guide kept in the hidden part of the comment is still there.
    assert call(session, "glyph.get", fontId=font, name="a")["guides"]["glyph"] == [{"x": 0, "y": 250, "angle": 0}]
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Glyph info of a"
    call(session, "font.undo", fontId=font)
    back = info(session, font, "a")
    assert back["altUnicodes"] == [] and back["comment"] == "" and len(back["posSubs"]) == 2
    call(session, "font.redo", fontId=font)
    assert info(session, font, "a")["comment"] == "Single-storey a comes later."


def test_ligature_carets_and_class(session, font):
    call(session, "glyphInfo.set", fontId=font, name="f_i", glyphClass="baseligature", ligCarets=[260])
    fi = info(session, font, "f_i")
    assert fi["glyphClass"] == "baseligature" and fi["ligCarets"] == [260]


def test_survives_save_and_reopen(session, font, tmp_path):
    call(session, "glyphInfo.set", fontId=font, name="a", altUnicodes=[0x251], comment="note", glyphClass="mark")
    path = str(tmp_path / "gi.sfd")
    call(session, "font.save", fontId=font, path=path)
    again = call(session, "font.open", path=path)["id"]
    a = info(session, again, "a")
    assert a["altUnicodes"][0]["unicode"] == 0x251 and a["comment"] == "note" and a["glyphClass"] == "mark"


def test_nothing_changed_records_nothing(session, font):
    label = call(session, "font.history", fontId=font)["undoLabel"]
    assert not call(session, "glyphInfo.set", fontId=font, name="a", comment="")["changed"]
    assert call(session, "font.history", fontId=font)["undoLabel"] == label


@pytest.mark.parametrize("kw, msg", [
    ({"glyphClass": "letter"}, "glyphClass must be"),
    ({"altUnicodes": [0x61]}, "already this glyph's main"),
    ({"altUnicodes": [0x251, 0x251]}, "listed twice"),
    ({"altUnicodes": [{"unicode": 0x251, "variationSelector": 0x41}]}, "variation selector"),
    ({"posSubs": [{"subtable": "nope", "glyphs": ["a"]}]}, "no subtable"),
    ({"ligCarets": ["x"]}, "must be numbers"),
])
def test_rejects_bad_values(session, font, kw, msg):
    with pytest.raises(EngineError, match=msg):
        call(session, "glyphInfo.set", fontId=font, name="a", **kw)


def test_rejects_wrong_entries(session, font):
    smcp = sub_of(session, font, "smcp")["subtable"]
    with pytest.raises(EngineError, match="names one glyph"):
        call(session, "glyphInfo.set", fontId=font, name="a", posSubs=[{"subtable": smcp, "glyphs": ["a.sc", "a.alt"]}])
    with pytest.raises(EngineError, match="no glyph named"):
        call(session, "glyphInfo.set", fontId=font, name="a", posSubs=[{"subtable": smcp, "glyphs": ["zz"]}])
