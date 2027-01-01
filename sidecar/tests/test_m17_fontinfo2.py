"""Font Info stage 2 (M17.8): gasp, size feature, style set names, mark classes, OS/2 ranges, PS IDs, WOFF,
layers and lookups."""

from __future__ import annotations

import os

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48, 0x41, 0x410, 0x300, 0x301])
    call(session, "glyph.setOutline", fontId=fid, name="H", contours=[square(50, 0, 450, 700)])
    return fid


def info(session, fid):
    return call(session, "fontInfo.get", fontId=fid)


def setinfo(session, fid, **changes):
    return call(session, "fontInfo.set", fontId=fid, changes=changes)


def test_get_has_stage_two(session, font):
    d = info(session, font)
    assert d["gasp"] == {"version": 0, "ranges": []} or d["gasp"]["ranges"] == []
    assert d["sizeFeature"] is None and d["styleSetNames"] == [] and d["markClasses"] == []
    assert d["os2Ranges"] is None
    assert 0 in d["autoOs2Ranges"]["unicode"] and 9 in d["autoOs2Ranges"]["unicode"]  # Basic Latin, Cyrillic
    assert len(d["unicodeRangeNames"]) == 128 and d["unicodeRangeNames"][0] == "Basic Latin"
    assert d["codePageNames"]["0"].startswith("1252")
    assert [l["name"] for l in d["layers"]] == ["Back", "Fore"] and d["layers"][0]["background"]


def test_gasp_size_stylesets_marks_with_one_undo(session, font):
    gasp = {"version": 1, "ranges": [{"ppem": 8, "flags": ["gridfit"]},
                                     {"ppem": 65535, "flags": ["gridfit", "antialias", "symmetric-smoothing"]}]}
    size = {"designSize": 10, "low": 8, "high": 14, "styleId": 1, "names": [{"language": "English (US)", "value": "Text"}]}
    d = setinfo(session, font, gasp=gasp, sizeFeature=size,
                styleSetNames=[{"language": "English (US)", "tag": "ss01", "value": "Round dots"}],
                markClasses=[{"name": "accents", "glyphs": ["gravecomb", "acutecomb"]}],
                uniqueID=4000001, xuid="[1021 7]", woffMajor=1, woffMinor=2, woffMetadata="<metadata version=\"1.0\"/>")
    assert d["gasp"] == gasp
    assert d["sizeFeature"]["designSize"] == 10 and d["sizeFeature"]["names"][0]["value"] == "Text"
    assert d["styleSetNames"] == [{"language": "English (US)", "tag": "ss01", "value": "Round dots"}]
    assert d["markClasses"] == [{"name": "accents", "glyphs": ["gravecomb", "acutecomb"]}]
    assert (d["uniqueID"], d["xuid"], d["woffMajor"], d["woffMinor"]) == (4000001, "[1021 7]", 1, 2)
    call(session, "font.undo", fontId=font)
    d = info(session, font)
    assert d["gasp"]["ranges"] == [] and d["sizeFeature"] is None and d["markClasses"] == [] and d["woffMajor"] is None
    call(session, "font.redo", fontId=font)
    assert info(session, font)["styleSetNames"][0]["tag"] == "ss01"
    # a design size alone, no range
    assert setinfo(session, font, sizeFeature={"designSize": 12})["sizeFeature"]["low"] == 0
    assert setinfo(session, font, sizeFeature=None)["sizeFeature"] is None


@pytest.mark.parametrize("changes", [
    {"gasp": {"version": 1, "ranges": [{"ppem": 8, "flags": ["gridfit"]}]}},  # does not end at 65535
    {"gasp": {"version": 1, "ranges": [{"ppem": 20, "flags": []}, {"ppem": 10, "flags": []}]}},
    {"gasp": {"version": 0, "ranges": [{"ppem": 65535, "flags": ["symmetric-smoothing"]}]}},
    {"gasp": {"version": 1, "ranges": [{"ppem": 65535, "flags": ["sharp"]}]}},
    {"sizeFeature": {"designSize": 10, "low": 12, "high": 14, "names": [{"language": "English (US)", "value": "X"}]}},
    {"sizeFeature": {"designSize": 10, "low": 8, "high": 14, "names": []}},
    {"styleSetNames": [{"language": "English (US)", "tag": "ss21", "value": "x"}]},
    {"styleSetNames": [{"language": "Klingon", "tag": "ss01", "value": "x"}]},
    {"markClasses": [{"name": "a b", "glyphs": ["H"]}]},
    {"markClasses": [{"name": "m", "glyphs": ["nope"]}]},
    {"os2Ranges": {"unicode": [128], "codePages": []}},
    {"uniqueID": -1},
    {"woffMajor": 70000},
])
def test_bad_values_are_refused(session, font, changes):
    with pytest.raises(EngineError):
        call(session, "fontInfo.set", fontId=font, changes=changes)


def test_custom_os2_ranges_reach_the_export(session, font, tmp_path):
    from fontTools.ttLib import TTFont

    d = setinfo(session, font, os2Ranges={"unicode": [0, 127], "codePages": [0, 63]})
    assert d["os2Ranges"] == {"unicode": [0, 127], "codePages": [0, 63]}
    for ext in ("otf", "ttf", "woff2"):
        out = str(tmp_path / f"f.{ext}")
        call(session, "font.export", fontId=font, path=out)
        os2 = TTFont(out)["OS/2"]
        assert (os2.ulUnicodeRange1, os2.ulUnicodeRange4) == (1, 1 << 31), ext
        assert (os2.ulCodePageRange1, os2.ulCodePageRange2) == (1, 1 << 31), ext
    # back to automatic: FontForge's own again (Cyrillic, bit 9, is in the font)
    setinfo(session, font, os2Ranges=None)
    out = str(tmp_path / "auto.otf")
    call(session, "font.export", fontId=font, path=out)
    assert TTFont(out)["OS/2"].ulUnicodeRange1 & (1 << 9)
    # and it is kept in the .sfd
    setinfo(session, font, os2Ranges={"unicode": [5], "codePages": []})
    sfd = str(tmp_path / "f.sfd")
    call(session, "font.save", fontId=font, path=sfd)
    again = call(session, "font.open", path=sfd)["id"]
    assert info(session, again)["os2Ranges"] == {"unicode": [5], "codePages": []}
    assert os.path.exists(sfd)


def test_layers_add_remove_with_undo(session, font):
    res = call(session, "font.addLayer", fontId=font, name="Sketch", background=True)
    assert {"name": "Sketch", "background": True, "builtIn": False} in res["layers"]
    call(session, "glyph.setOutline", fontId=font, name="H", contours=[square(0, 0, 100, 100)], layer="Sketch")
    with pytest.raises(EngineError):
        call(session, "font.addLayer", fontId=font, name="Sketch")
    with pytest.raises(EngineError):
        call(session, "font.removeLayer", fontId=font, name="Fore")
    res = call(session, "font.removeLayer", fontId=font, name="Sketch")
    assert res["glyphs"] == 1 and "Sketch" not in [l["name"] for l in res["layers"]]
    call(session, "font.undo", fontId=font)
    layers = {l["name"]: l for l in info(session, font)["layers"]}
    assert layers["Sketch"]["background"]
    assert len(call(session, "glyph.get", fontId=font, name="H", layer="Sketch")["contours"]) == 1
    call(session, "font.undo", fontId=font)  # the outline
    call(session, "font.undo", fontId=font)  # the layer
    assert "Sketch" not in [l["name"] for l in info(session, font)["layers"]]


def test_remove_lookups_with_undo(session, font):
    call(session, "font.setFeatureCode", fontId=font, mode="merge",
         code="feature liga { sub A H by H; } liga;\nfeature ss01 { sub A by H; } ss01;")
    names = [l["name"] for l in call(session, "font.features", fontId=font)["lookups"]]
    assert len(names) == 2
    res = call(session, "font.removeLookups", fontId=font, names=[names[0]])
    assert [l["name"] for l in res["lookups"]] == names[1:]
    call(session, "font.undo", fontId=font)
    assert len(call(session, "font.features", fontId=font)["lookups"]) == 2
    with pytest.raises(EngineError):
        call(session, "font.removeLookups", fontId=font, names=["nope"])


def test_empty_text_clears_xuid_and_woff(session, font):
    setinfo(session, font, xuid="[1021 7]", woffMetadata="<metadata version=\"1.0\"/>", woffMajor=1)
    d = setinfo(session, font, xuid="", woffMetadata="", woffMajor=None)
    assert not d["xuid"] and not d["woffMetadata"] and d["woffMajor"] is None
