"""Font Info (M17.7): names, general metrics, OS/2, the name table, comment and FONTLOG, in one undo step each."""

from __future__ import annotations

import os

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48])
    call(session, "glyph.setOutline", fontId=fid, name="H", contours=[square(50, 0, 450, 700)])
    return fid


def info(session, fid):
    return call(session, "fontInfo.get", fontId=fid)


def names(data):
    return {(e["language"], e["id"]): e["value"] for e in data["sfntNames"]}


def test_get_lists_every_section(session, font):
    d = info(session, font)
    for key in ("fontName", "version", "copyright", "unitsPerEm", "underlinePosition", "weightClass", "vendor",
                "typoLineGap", "panose", "subscriptXSize", "comment", "fontlog"):
        assert key in d
    assert len(d["panose"]) == 10
    assert ("English (US)", "Family") in names(d)
    assert "Designer" in d["nameIds"] and "English (US)" in d["languages"]


def test_set_many_fields_is_one_undo_step(session, font):
    before = info(session, font)
    r = call(session, "fontInfo.set", fontId=font, changes={
        "version": "1.100", "weightClass": 700, "vendor": "BILC", "useTypoMetrics": False,
        "underlinePosition": -120, "panose": [2, 11, 7, 3, 0, 0, 0, 0, 0, 0], "comment": "Hello", "fontlog": "v1",
    })
    assert r["version"] == "1.100" and r["weightClass"] == 700 and r["vendor"] == "BILC"
    assert r["useTypoMetrics"] is False and r["underlinePosition"] == -120 and r["panose"][1] == 11
    assert r["comment"] == "Hello" and r["fontlog"] == "v1"
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Change font info"
    call(session, "font.undo", fontId=font)
    after = info(session, font)
    assert {k: after[k] for k in ("version", "weightClass", "vendor", "useTypoMetrics", "panose", "comment")} == \
        {k: before[k] for k in ("version", "weightClass", "vendor", "useTypoMetrics", "panose", "comment")}
    call(session, "font.redo", fontId=font)
    assert info(session, font)["weightClass"] == 700


def test_unchanged_values_record_nothing(session, font):
    d = info(session, font)
    call(session, "fontInfo.set", fontId=font, changes={"version": d["version"], "sfntNames": d["sfntNames"]})
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Edit H"


def test_name_table_entries_and_languages(session, font):
    d = info(session, font)
    table = d["sfntNames"] + [
        {"language": "English (US)", "id": "Designer", "value": "Erry"},
        {"language": "Indonesian", "id": "Descriptor", "value": "Huruf uji"},
    ]
    r = call(session, "fontInfo.set", fontId=font, changes={"sfntNames": table})
    n = names(r)
    assert n[("English (US)", "Designer")] == "Erry" and n[("Indonesian", "Descriptor")] == "Huruf uji"
    # An empty value removes the entry.
    table = [dict(e, value="") if e["id"] == "Designer" else e for e in r["sfntNames"]]
    assert ("English (US)", "Designer") not in names(call(session, "fontInfo.set", fontId=font, changes={"sfntNames": table}))


def test_ps_rename_keeps_derived_names_in_step(session, font):
    d = info(session, font)
    table = d["sfntNames"] + [{"language": "English (US)", "id": "Designer", "value": "Erry"}]
    r = call(session, "fontInfo.set", fontId=font, changes={
        "sfntNames": table, "familyName": "Bilic Sans", "fontName": "BilicSans-Regular", "fullName": "Bilic Sans",
    })
    n = names(r)
    assert n[("English (US)", "Family")] == "Bilic Sans"
    assert n[("English (US)", "PostScriptName")] == "BilicSans-Regular"
    assert n[("English (US)", "Designer")] == "Erry"
    # Later renames still reach the derived entries: writing them back did not freeze them.
    r = call(session, "fontInfo.set", fontId=font, changes={"familyName": "Bilic Serif"})
    assert names(r)[("English (US)", "Family")] == "Bilic Serif"
    call(session, "font.undo", fontId=font)
    call(session, "font.undo", fontId=font)
    n = names(info(session, font))
    assert n[("English (US)", "Family")] == d["familyName"] and ("English (US)", "Designer") not in n


def test_units_per_em_rescales_and_undoes(session, font):
    r = call(session, "fontInfo.set", fontId=font, changes={"unitsPerEm": 2000})
    assert r["unitsPerEm"] == 2000
    assert call(session, "glyph.get", fontId=font, name="H")["width"] > 0
    call(session, "font.undo", fontId=font)
    assert info(session, font)["unitsPerEm"] == 1000


@pytest.mark.parametrize("changes", [
    {"fontName": "Has Space"}, {"fontName": ""}, {"weightClass": 0}, {"widthClass": 10}, {"vendor": "TOOLONG"},
    {"panose": [1, 2, 3]}, {"italicAngle": 60}, {"unitsPerEm": 8}, {"nope": 1}, {"useTypoMetrics": "yes"},
    {"sfntNames": [{"language": "English (US)", "id": "NotAnId", "value": "x"}]},
    {"sfntNames": [{"language": "Klingon", "id": "Designer", "value": "x"}]},
])
def test_rejects_bad_values_without_changing(session, font, changes):
    before = info(session, font)
    with pytest.raises(EngineError):
        call(session, "fontInfo.set", fontId=font, changes=changes)
    assert info(session, font) == before


def test_values_survive_save_and_export(session, font, tmp_path):
    call(session, "fontInfo.set", fontId=font, changes={
        "version": "2.000", "weightClass": 600, "vendor": "BILC", "copyright": "(c) Test",
        "sfntNames": info(session, font)["sfntNames"] + [{"language": "English (US)", "id": "Designer", "value": "Erry"}],
    })
    sfd = str(tmp_path / "f.sfd")
    call(session, "font.save", fontId=font, path=sfd)
    reopened = call(session, "font.open", path=sfd)["id"]
    d = info(session, reopened)
    assert d["version"] == "2.000" and d["weightClass"] == 600 and d["vendor"] == "BILC"
    assert names(d)[("English (US)", "Designer")] == "Erry"
    otf = str(tmp_path / "f.otf")
    call(session, "font.export", fontId=font, path=otf)
    from fontTools.ttLib import TTFont
    tt = TTFont(otf)
    assert tt["OS/2"].usWeightClass == 600 and tt["OS/2"].achVendID == "BILC"
    assert tt["name"].getDebugName(9) == "Erry" and tt["name"].getDebugName(0) == "(c) Test"
    assert os.path.getsize(otf) > 0
