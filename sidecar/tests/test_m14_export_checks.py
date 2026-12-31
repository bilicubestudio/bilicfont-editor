"""M14.7: kerning survives export (read back from OTF, TTF and WOFF2) and the kerning checks in validation."""

from __future__ import annotations

import pytest

from test_m3_commands import TRIANGLE, avfont, call, session  # noqa: F401


def _kerned(session, avfont):
    call(session, "font.addGlyphs", fontId=avfont, unicodes=[ord(c) for c in "OC"])
    for name in "OC":
        call(session, "glyph.setOutline", fontId=avfont, name=name, contours=TRIANGLE, width=520)
    call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["T", "V"]}])
    call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["O", "C"]}, {"glyphs": ["A"]}])
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@O", value=-60)
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@A", value=-90)
    call(session, "kerning.set", fontId=avfont, left="V", right="C", value=-20)  # an exception to @T @O
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-75)  # a plain pair


@pytest.mark.parametrize("ext", ["otf", "ttf", "woff2"])
def test_kerning_read_back_from_export(session, avfont, tmp_path, ext):
    _kerned(session, avfont)
    text = "TOVOVCTAVAAV"
    want = [g["kern"] for g in call(session, "font.preview", fontId=avfont, text=text)["lines"][0]["glyphs"]]
    assert want == [0, -60, 0, -60, 0, -20, 0, -90, -75, -90, 0, -75]
    path = str(tmp_path / f"k.{ext}")
    call(session, "font.export", fontId=avfont, path=path)
    fid = call(session, "font.open", path=path)["id"]
    got = [g["kern"] for g in call(session, "font.preview", fontId=fid, text=text)["lines"][0]["glyphs"]]
    assert got == want


def test_kerning_checks_in_validation(session, avfont):
    _kerned(session, avfont)
    call(session, "kerning.set", fontId=avfont, left="A", right="T", value=-400)  # beyond a quarter of the em
    font = session.get(avfont).font
    sub = next(s for lk in font.gpos_lookups for s in font.getLookupSubtables(lk) if not font.isKerningClass(s))
    font["T"].addPosSub(sub, "C", 0, 0, -10, 0, 0, 0, 0, 0)  # T C is in @T @O: fine, an exception
    call(session, "metrics.setKey", fontId=avfont, glyph="V", side="left", key="=A")
    call(session, "glyph.setSidebearings", fontId=avfont, name="A", left=40)  # V's key is now stale
    issues = {i["code"]: i for i in call(session, "font.validate", fontId=avfont)["font"]}
    assert "A T (-400)" in issues["kernExtreme"]["pairs"]
    assert set(issues["kernUngroupedLeft"]["glyphs"]) == {"A", "O", "C"}
    assert set(issues["kernUngroupedRight"]["glyphs"]) == {"T", "V"}
    assert issues["metricsKeysStale"]["glyphs"] == ["V"]
    assert "kernMissingGlyph" not in issues
    call(session, "metrics.update", fontId=avfont)
    assert "metricsKeysStale" not in {i["code"] for i in call(session, "font.validate", fontId=avfont)["font"]}
