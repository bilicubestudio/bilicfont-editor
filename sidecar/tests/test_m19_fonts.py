"""Merge, compare and interpolate two open fonts (M19.1)."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


def make(session, glyphs: dict[str, tuple], em: int = 1000, family: str = "A") -> str:
    """A font with glyphs {name: (unicode, (x0, y0, x1, y1), width)}."""
    fid = call(session, "font.new", familyName=family, unitsPerEm=em)["id"]
    for name, (u, box, width) in glyphs.items():
        call(session, "glyph.create", fontId=fid, name=name, unicode=u, width=width)
        if box:
            call(session, "glyph.setOutline", fontId=fid, name=name, contours=[square(*box)])
    return fid


def contours(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)["contours"]


def names(session, fid):
    return [g["name"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"]]


def test_merge_adds_missing_glyphs_with_kerning_and_undo(session):
    a = make(session, {"A": (0x41, (50, 0, 450, 700), 500)})
    b = make(session, {"A": (0x41, (0, 0, 100, 100), 300), "B": (0x42, (60, 0, 440, 700), 520),
                       "C": (0x43, (70, 0, 430, 700), 510)}, family="B")
    call(session, "kerning.set", fontId=b, left="B", right="C", value=-40)
    call(session, "kerning.set", fontId=b, left="A", right="B", value=-25)
    res = call(session, "font.merge", fontId=a, sourceId=b)
    assert res["added"] == ["B", "C"] and res["replaced"] == [] and res["kept"] == ["A"]
    assert res["kerningPairs"] == 2
    assert contours(session, a, "A")[0]["points"][0]["x"] in (50, 450)  # A kept as it was
    assert call(session, "glyph.get", fontId=a, name="B")["width"] == 520
    k = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=a)["pairs"]}
    assert k[("B", "C")] == -40 and k[("A", "B")] == -25
    call(session, "font.undo", fontId=a)
    assert names(session, a) == ["A"] and call(session, "font.kerning", fontId=a)["pairs"] == []
    call(session, "font.redo", fontId=a)
    assert set(names(session, a)) == {"A", "B", "C"}


def test_merge_replace_scale_components_and_unicode_clash(session):
    a = make(session, {"A": (0x41, (50, 0, 450, 700), 500), "X": (0x42, None, 300)})  # X owns U+0042
    b = make(session, {"A": (0x41, (0, 0, 1000, 1000), 1200), "B": (0x42, (0, 0, 200, 200), 400)}, em=2000, family="B")
    call(session, "glyph.create", fontId=b, name="Bdup", width=400)
    call(session, "glyph.setComponents", fontId=b, name="Bdup", components=[{"glyph": "B", "transform": [1, 0, 0, 1, 100, 0]}])
    res = call(session, "font.merge", fontId=a, sourceId=b, glyphs=["A", "Bdup"], replace=True)
    assert res["added"] == ["B", "Bdup"] and res["replaced"] == ["A"] and res["scaled"]
    assert res["unicodeDropped"] == ["B"]
    g = call(session, "glyph.get", fontId=a, name="A")
    assert g["width"] == 600 and max(p["x"] for p in g["contours"][0]["points"]) == 500
    info = call(session, "glyph.get", fontId=a, name="Bdup")
    assert info["components"][0]["glyph"] == "B" and info["components"][0]["transform"][4] == 50
    call(session, "font.undo", fontId=a)
    g = call(session, "glyph.get", fontId=a, name="A")
    assert g["width"] == 500 and names(session, a) == ["A", "X"]


def test_merge_refuses_nothing_and_same_font(session):
    a = make(session, {"A": (0x41, None, 500)})
    b = make(session, {"A": (0x41, None, 500)}, family="B")
    with pytest.raises(EngineError):
        call(session, "font.merge", fontId=a, sourceId=b)
    with pytest.raises(EngineError):
        call(session, "font.merge", fontId=a, sourceId=a)
    with pytest.raises(EngineError):
        call(session, "font.merge", fontId=a, sourceId=b, glyphs=["nope"])


def test_compare_fonts(session):
    a = make(session, {"A": (0x41, (50, 0, 450, 700), 500), "B": (0x42, (60, 0, 440, 700), 520),
                       "D": (0x44, None, 500)})
    b = make(session, {"A": (0x41, (50, 0, 450, 700), 500), "B": (0x42, (60, 0, 440, 710), 540),
                       "E": (0x45, None, 500)}, family="B")
    call(session, "kerning.set", fontId=a, left="A", right="B", value=-30)
    call(session, "kerning.set", fontId=b, left="A", right="B", value=-20)
    call(session, "kerning.set", fontId=b, left="B", right="A", value=-10)
    r = call(session, "font.compare", fontId=a, otherId=b)
    assert r["onlyHere"] == ["D"] and r["onlyThere"] == ["E"]
    assert r["counts"]["same"] == 1 and [d["name"] for d in r["differ"]] == ["B"]
    what = r["differ"][0]["what"]
    assert any(w.startswith("outline") for w in what) and any(w.startswith("width 520") for w in what)
    assert {"field": "familyName", "here": "A", "there": "B"} in r["info"]
    assert r["kerning"]["differ"] == [{"left": "A", "right": "B", "here": -30, "there": -20}]
    assert r["kerning"]["onlyThere"] == [{"left": "B", "right": "A", "there": -10}]
    # 10 units of tolerance makes B's outline count as the same
    assert not any(w.startswith("outline") for w in call(session, "font.compare", fontId=a, otherId=b, tolerance=10)["differ"][0]["what"])


def test_compare_scales_other_units_per_em(session):
    a = make(session, {"A": (0x41, (50, 0, 450, 700), 500)})
    b = make(session, {"A": (0x41, (100, 0, 900, 1400), 1000)}, em=2000, family="A")
    r = call(session, "font.compare", fontId=a, otherId=b)
    assert r["scaled"] and r["differ"] == [] and r["counts"]["same"] == 1
    assert {"field": "unitsPerEm", "here": 1000, "there": 2000} in r["info"]


def test_interpolate_fonts(session):
    a = make(session, {"A": (0x41, (0, 0, 100, 700), 200), "B": (0x42, (0, 0, 100, 700), 300)})
    b = make(session, {"A": (0x41, (0, 0, 300, 700), 400), "B": (0x42, None, 500)}, family="B")
    call(session, "kerning.set", fontId=a, left="A", right="A", value=-20)
    call(session, "kerning.set", fontId=b, left="A", right="A", value=-60)
    res = call(session, "font.interpolate", fontId=a, otherId=b, amount=0.5)
    new = res["font"]["id"]
    assert res["skipped"] == ["B"] and new not in (a, b)
    g = call(session, "glyph.get", fontId=new, name="A")
    assert g["width"] == 300 and max(p["x"] for p in g["contours"][0]["points"]) == 200
    k = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=new)["pairs"]}
    assert k[("A", "A")] == -40
    assert res["font"]["fullName"] == "A Interpolated 50%" if "fullName" in res["font"] else True
    # extrapolation
    g2 = call(session, "glyph.get", fontId=call(session, "font.interpolate", fontId=a, otherId=b, amount=1.5)["font"]["id"], name="A")
    assert g2["width"] == 500
    with pytest.raises(EngineError):
        call(session, "font.interpolate", fontId=a, otherId=b, amount=3)
    c = make(session, {"A": (0x41, None, 500)}, em=2048)
    with pytest.raises(EngineError):
        call(session, "font.interpolate", fontId=a, otherId=c, amount=0.5)


def test_new_glyph_named_like_a_taken_unicode_is_its_own_glyph(session):
    """FontForge would hand back (and rename) the glyph that has U+0042 when asked for a glyph named B."""
    f = make(session, {"X": (0x42, None, 300)})
    call(session, "glyph.create", fontId=f, name="B", width=400)
    got = {g["name"]: g.get("unicode") for g in call(session, "font.glyphs", fontId=f)["glyphs"]}
    assert got == {"X": 0x42, "B": None}


def test_interpolate_when_only_one_font_has_kerning(session):
    """The other font has no kerning subtable of that name: its pairs count as 0, not an error."""
    a = make(session, {"A": (0x41, (0, 0, 100, 700), 200)})
    b = make(session, {"A": (0x41, (0, 0, 300, 700), 400)}, family="B")
    call(session, "kerning.set", fontId=a, left="A", right="A", value=-40)
    new = call(session, "font.interpolate", fontId=a, otherId=b, amount=0.5)["font"]["id"]
    k = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=new)["pairs"]}
    assert k[("A", "A")] == -20
