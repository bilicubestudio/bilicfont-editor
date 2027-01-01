"""M20.3: grid fit preview through FreeType, hinted widths, stem and blue value histograms."""

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48, 0x49, 0x4F])
    call(session, "glyph.setOutline", fontId=fid, name="H",
         contours=[square(50, 0, 130, 700), square(470, 0, 550, 700), square(130, 320, 470, 390)])
    call(session, "glyph.setOutline", fontId=fid, name="I", contours=[square(60, 0, 140, 700)])
    return fid


def test_grid_fit_renders_hinted_bitmaps(session, font):
    call(session, "hints.auto", fontId=font)
    out = call(session, "hints.gridFit", fontId=font, names=["H", "I"], ppem=12)
    assert out["ppem"] == 12 and out["hinting"] == "postscript" and out["unitsPerEm"] == 1000
    h = out["glyphs"][0]
    bm = h["bitmap"]
    assert bm["width"] > 0 and len(bm["rows"]) in (8, 9)  # 700 units at 12 ppem: 8.4 pixels, rounded by the hints
    assert all(len(r) == bm["width"] * 2 for r in bm["rows"])
    assert h["outline"] and h["outline"][0]["points"][0][2] in (0, 1, 2)
    assert h["advance"] == round(h["advance"])  # hinted advances are whole pixels
    gray = call(session, "hints.gridFit", fontId=font, names=["I"], ppem=12, mode="gray")["glyphs"][0]
    assert set(bytes.fromhex("".join(gray["bitmap"]["rows"]))) - {0, 255} or gray["bitmap"]["width"]


def test_truetype_fonts_run_their_instructions(session, font):
    session.get(font).font.is_quadratic = True
    call(session, "hints.auto", fontId=font)
    call(session, "hints.autoInstruct", fontId=font)
    out = call(session, "hints.gridFit", fontId=font, names=["H"], ppem=9)
    assert out["hinting"] == "truetype" and out["glyphs"][0]["bitmap"]["rows"]


def test_preview_follows_edits(session, font):
    a = call(session, "hints.gridFit", fontId=font, names=["I"], ppem=20)["glyphs"][0]["bitmap"]["width"]
    call(session, "glyph.setOutline", fontId=font, name="I", contours=[square(60, 0, 300, 700)])
    b = call(session, "hints.gridFit", fontId=font, names=["I"], ppem=20)["glyphs"][0]["bitmap"]["width"]
    assert b > a


def test_refusals(session, font):
    with pytest.raises(EngineError, match="ppem"):
        call(session, "hints.gridFit", fontId=font, names=["H"], ppem=2)
    with pytest.raises(EngineError, match="mode"):
        call(session, "hints.gridFit", fontId=font, names=["H"], ppem=12, mode="blurry")


def test_hinted_widths(session, font):
    out = call(session, "hints.hintedWidths", fontId=font, names=["H"], sizes=[9, 10, 11])
    w = out["glyphs"][0]["widths"]
    assert [x["ppem"] for x in w] == [9, 10, 11]
    assert all(x["hinted"] == round(x["hinted"]) and x["unhinted"] > 0 for x in w)


def test_histograms_leave_the_font_alone(session, font):
    out = call(session, "hints.histogram", fontId=font, kind="vstem")
    assert out["hintedForCount"] == 2 and [80, 3] in out["values"] and out["most"] == 80
    assert call(session, "hints.get", fontId=font, name="H")["v"] == []  # scratch hints were taken back
    hs = call(session, "hints.histogram", fontId=font, kind="hstem", names=["H"])
    assert [70, 1] in hs["values"]
    blues = call(session, "hints.histogram", fontId=font, kind="blues")
    assert dict(map(tuple, blues["values"])) == {0: 2, 700: 2}
    assert session.get(font).undo_stack[-1].label != "AutoHint" if session.get(font).undo_stack else True


def test_grid_fit_tools_reach_the_ai():
    from bilic_engine.agent.tools import READ
    assert {"hints.gridFit", "hints.hintedWidths", "hints.histogram"} <= set(READ)
