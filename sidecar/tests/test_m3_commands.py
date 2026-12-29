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


TRIANGLE = [{"closed": True, "points": [
    {"x": 0, "y": 0, "type": "line"}, {"x": 250, "y": 700, "type": "line"}, {"x": 500, "y": 0, "type": "line"},
]}]


@pytest.fixture
def avfont(session):
    """New font with A, V, T drawn as triangles, width 520."""
    fid = call(session, "font.new", familyName="Spacing")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(c) for c in "AVT "])
    for name in "AVT":
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=TRIANGLE, width=520)
    return fid


def test_set_metrics_and_undo(session, avfont):
    info = call(session, "font.setMetrics", fontId=avfont, ascent=760, descent=240, xHeight=500, capHeight=700, lineGap=50)
    assert (info["ascent"], info["descent"], info["xHeight"], info["capHeight"], info["lineGap"]) == (760, 240, 500, 700, 50)
    call(session, "font.undo", fontId=avfont)
    info = call(session, "font.info", fontId=avfont)
    assert info["ascent"] == 800 and info["lineGap"] != 50

    scaled = call(session, "font.setMetrics", fontId=avfont, unitsPerEm=2000)
    assert scaled["unitsPerEm"] == 2000
    assert call(session, "glyph.get", fontId=avfont, name="A")["width"] == 1040
    with pytest.raises(EngineError):
        call(session, "font.setMetrics", fontId=avfont, descent=-5)


def test_sidebearings(session, avfont):
    s = call(session, "glyph.setSidebearings", fontId=avfont, name="A", left=40, right=60)
    assert s == {"name": "A", "width": 600, "leftSideBearing": 40, "rightSideBearing": 60}
    call(session, "font.undo", fontId=avfont)
    g = call(session, "glyph.get", fontId=avfont, name="A")
    assert g["width"] == 520 and g["leftSideBearing"] == 0
    with pytest.raises(EngineError) as e:
        call(session, "glyph.setSidebearings", fontId=avfont, name="space", left=10)
    assert e.value.code == "empty_glyph"


def test_kerning_preview_and_undo(session, avfont):
    assert call(session, "font.kerning", fontId=avfont)["total"] == 0
    r = call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-80)
    assert r["value"] == -80
    call(session, "kerning.set", fontId=avfont, left="A", right="T", value=-40)
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-90)  # update, not duplicate
    pairs = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert pairs == {("A", "V"): -90, ("A", "T"): -40}

    pv = call(session, "font.preview", fontId=avfont, text="AVA\n/T/A x")
    first = pv["lines"][0]["glyphs"]
    assert [(g["name"], g["x"], g["kern"]) for g in first] == [("A", 0, 0), ("V", 430, -90), ("A", 950, 0)]
    second = pv["lines"][1]["glyphs"]
    assert [g["name"] for g in second] == ["T", "A", None] and second[2]["missing"] is True
    assert pv["paths"]["A"].startswith("M0 0L250 700")
    plain = call(session, "font.preview", fontId=avfont, text="AV", kerning=False)
    assert plain["lines"][0]["glyphs"][1]["x"] == 520

    call(session, "font.undo", fontId=avfont)  # back to -80
    assert call(session, "font.preview", fontId=avfont, text="AV")["lines"][0]["glyphs"][1]["kern"] == -80
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=0)
    assert ("A", "V") not in {(p["left"], p["right"]) for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    lookups = call(session, "font.features", fontId=avfont)["lookups"]
    assert any(l["type"] == "gpos_pair" and l["features"][0]["tag"] == "kern" for l in lookups)


def test_feature_code_replace_merge_errors_and_undo(session, avfont):
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-80)
    code = call(session, "font.featureCode", fontId=avfont)["code"]
    assert "pos \\A \\V -80;" in code or "pos A V -80;" in code

    liga = code + "\nfeature liga { sub \\A \\V by \\T; } liga;\n"
    r = call(session, "font.setFeatureCode", fontId=avfont, code=liga)
    tables = {(l["table"], l["features"][0]["tag"]) for l in r["lookups"] if l["features"]}
    assert ("GSUB", "liga") in tables and ("GPOS", "kern") in tables
    # Kerning survives the round trip through feature code.
    assert call(session, "font.preview", fontId=avfont, text="AV")["lines"][0]["glyphs"][1]["kern"] == -80

    with pytest.raises(EngineError) as e:
        call(session, "font.setFeatureCode", fontId=avfont, code="feature liga { sub \\A \\V by ; } liga;")
    assert e.value.code == "invalid_feature_code" and e.value.data["errors"]
    # A failed replace leaves the previous lookups in place.
    assert any(l["table"] == "GSUB" for l in call(session, "font.features", fontId=avfont)["lookups"])

    call(session, "font.undo", fontId=avfont)
    assert not any(l["table"] == "GSUB" for l in call(session, "font.features", fontId=avfont)["lookups"])

    call(session, "font.setFeatureCode", fontId=avfont, code="feature liga { sub \\V \\A by \\T; } liga;", mode="merge")
    assert call(session, "font.preview", fontId=avfont, text="AV")["lines"][0]["glyphs"][1]["kern"] == -80


def test_validate_and_fix(session, avfont):
    # Counter-clockwise outer contour (wrong for PostScript outlines) with an open contour in O.
    ccw = [{"closed": True, "points": [
        {"x": 0, "y": 0, "type": "line"}, {"x": 500, "y": 0, "type": "line"}, {"x": 250, "y": 700, "type": "line"},
    ]}]
    call(session, "glyph.setOutline", fontId=avfont, name="V", contours=ccw)
    call(session, "font.addGlyphs", fontId=avfont, unicodes=[ord("O")])
    call(session, "glyph.setOutline", fontId=avfont, name="O", contours=[{"closed": False, "points": [
        {"x": 0, "y": 0, "type": "move"}, {"x": 0, "y": 500, "type": "line"}, {"x": 400, "y": 500, "type": "line"},
    ]}])
    report = call(session, "font.validate", fontId=avfont)
    by_name = {g["name"]: g["problems"] for g in report["glyphs"]}
    assert "wrongDirection" in by_name["V"] and "openContour" in by_name["O"]
    assert "A" not in by_name
    assert {i["code"] for i in report["font"]} >= {"missingNotdef"}
    assert report["fixes"]["wrongDirection"] == "correctDirection"

    call(session, "glyph.fix", fontId=avfont, names=["V"], operations=["correctDirection"])
    assert "V" not in {g["name"] for g in call(session, "font.validate", fontId=avfont)["glyphs"]}
    call(session, "font.undo", fontId=avfont)
    assert "V" in {g["name"] for g in call(session, "font.validate", fontId=avfont)["glyphs"]}
    with pytest.raises(EngineError):
        call(session, "glyph.fix", fontId=avfont, names=["V"], operations=["explode"])


def test_export_with_autohint(session, avfont, tmp_path):
    otf = tmp_path / "Spacing.otf"
    r = call(session, "font.export", fontId=avfont, path=str(otf), autohint=True)
    assert r["format"] == "otf" and r["size"] > 0
    woff2 = tmp_path / "Spacing.woff2"
    assert call(session, "font.export", fontId=avfont, path=str(woff2))["size"] > 0
    for f in (otf, woff2):
        assert call(session, "font.open", path=str(f))["glyphCount"] >= 4


def test_pair_overrides_class_kerning(session, avfont):
    font = session.get(avfont).font
    font.addLookup("kern classes", "gpos_pair", (), (("kern", (("DFLT", ("dflt",)),)),))
    font.addKerningClass("kern classes", "cls", (None, ("A",)), (None, ("V", "T")), (0, 0, 0, -50))
    pv = call(session, "font.preview", fontId=avfont, text="AVAT")["lines"][0]["glyphs"]
    assert [g["kern"] for g in pv] == [0, -50, 0, -50]
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-120)
    assert font.gpos_lookups == ("kern classes",)  # no second lookup
    pv = call(session, "font.preview", fontId=avfont, text="AVAT")["lines"][0]["glyphs"]
    assert [g["kern"] for g in pv] == [0, -120, 0, -50]
    assert call(session, "font.kerning", fontId=avfont)["classSubtables"][0]["subtable"] == "cls"
