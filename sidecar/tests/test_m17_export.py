"""Export options (M17.11): production glyph names, extra tables, WOFF 2 metadata, and the check before exporting."""

from __future__ import annotations

import pytest
from fontTools.ttLib import TTFont

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x56])
    call(session, "glyph.create", fontId=fid, name="schwa_custom", unicode=0x259)
    for name in ("A", "V", "schwa_custom"):
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=[square(50, 0, 450, 500)])
    call(session, "kerning.set", fontId=fid, left="A", right="V", value=-60)
    return fid


def test_production_names_leave_the_font_alone(session, font, tmp_path):
    out = str(tmp_path / "p.ttf")
    call(session, "font.export", fontId=font, path=out, glyphNames="production")
    assert "uni0259" in TTFont(out).getGlyphOrder()
    assert "schwa_custom" in {g["name"] for g in call(session, "font.glyphs", fontId=font)["glyphs"]}
    kept = str(tmp_path / "k.ttf")
    call(session, "font.export", fontId=font, path=kept)
    assert "schwa_custom" in TTFont(kept).getGlyphOrder()


def test_extra_tables(session, font, tmp_path):
    out = str(tmp_path / "t.ttf")
    call(session, "font.export", fontId=font, path=out, dsig=True, oldKern=True, shortPost=True, omitFFTM=True)
    tt = TTFont(out)
    assert "DSIG" in tt and "kern" in tt and "FFTM" not in tt
    assert tt["post"].formatType == 3.0
    plain = TTFont(str(tmp_path / "plain.ttf")) if call(session, "font.export", fontId=font, path=str(tmp_path / "plain.ttf")) else None
    assert "DSIG" not in plain and "kern" not in plain


def test_woff2_gets_the_metadata_from_font_info(session, font, tmp_path):
    meta = '<?xml version="1.0" encoding="UTF-8"?><metadata version="1.0"><uniqueid id="test.font"/></metadata>'
    call(session, "fontInfo.set", fontId=font, changes={"woffMetadata": meta, "woffMajor": 2, "woffMinor": 3})
    out = str(tmp_path / "w.woff2")
    call(session, "font.export", fontId=font, path=out)
    data = TTFont(out).flavorData
    assert b"test.font" in data.metaData and (data.majorVersion, data.minorVersion) == (2, 3)


def test_export_check_names_the_errors(session, font):
    call(session, "glyph.setOutline", fontId=font, name="V",
         contours=[{"closed": False, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 100, "y": 100, "type": "line"}]}])
    r = call(session, "font.exportCheck", fontId=font)
    codes = {e["code"]: e for e in r["errors"]}
    assert codes["openContour"]["glyphs"] == ["V"]


def test_rejects_unknown_glyph_names_option(session, font, tmp_path):
    with pytest.raises(EngineError, match="glyphNames"):
        call(session, "font.export", fontId=font, path=str(tmp_path / "x.otf"), glyphNames="agl")
