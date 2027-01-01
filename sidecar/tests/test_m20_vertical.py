"""M20.5: vertical advances and vertical kerning."""

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x56, 0x54, 0x6F])
    for n in ("A", "V", "T", "o"):
        call(session, "glyph.setOutline", fontId=fid, name=n, contours=[square(50, 0, 500, 700)])
    return fid


def test_vertical_advances_switch_metrics_on_and_undo(session, font):
    assert not call(session, "vmetrics.get", fontId=font)["enabled"]
    out = call(session, "vmetrics.setAdvance", fontId=font, value=900, names=["A", "V"])
    assert out["enabled"] and out["changed"] == 2
    assert call(session, "vmetrics.get", fontId=font, names=["A", "T"])["advances"] == {"A": 900, "T": 1000}
    out = call(session, "vmetrics.setAdvance", fontId=font, value=50, mode="scale")
    assert call(session, "vmetrics.get", fontId=font, names=["A", "T"])["advances"] == {"A": 450, "T": 500}
    assert out["history"]["undoLabel"].startswith("Vertical advance of")
    call(session, "font.undo", fontId=font)
    call(session, "font.undo", fontId=font)
    got = call(session, "vmetrics.get", fontId=font, names=["A"])
    assert got["advances"] == {"A": 1000} and not got["enabled"]
    with pytest.raises(EngineError, match="set, add or scale"):
        call(session, "vmetrics.setAdvance", fontId=font, value=1, mode="double")
    out = call(session, "vmetrics.set", fontId=font, enabled=True, lineGap=120)
    assert out["enabled"] and out["lineGap"] == 120


def test_vertical_pairs_are_apart_from_horizontal_kerning(session, font):
    call(session, "kerning.set", fontId=font, left="A", right="V", value=-80)
    out = call(session, "vkern.set", fontId=font, top="T", bottom="o", value=-40)
    assert out["pairs"] == [{"top": "T", "bottom": "o", "value": -40, "subtable": out["pairs"][0]["subtable"]}]
    assert out["history"]["undoLabel"] == "Vertical kern T o"
    # Horizontal kerning does not see the vertical pair, and the other way round.
    h = call(session, "font.kerning", fontId=font)["pairs"]
    assert [(p["left"], p["right"]) for p in h] == [("A", "V")]
    call(session, "vkern.set", fontId=font, top="T", bottom="o", value=-60)
    assert call(session, "vkern.get", fontId=font)["pairs"][0]["value"] == -60
    call(session, "vkern.set", fontId=font, top="T", bottom="o", value=0)
    assert call(session, "vkern.get", fontId=font)["pairs"] == []
    call(session, "font.undo", fontId=font)
    assert call(session, "vkern.get", fontId=font)["pairs"][0]["value"] == -60


def test_vertical_classes(session, font):
    out = call(session, "vkern.setClasses", fontId=font, top=[["A", "V"], ["T"]], bottom=[["o"]], offsets=[[-20], [-50]])
    cls = out["classes"][0]
    assert cls["left"] == [[], ["A", "V"], ["T"]] and cls["offsets"] == [0, 0, 0, -20, 0, -50]
    out = call(session, "vkern.setClasses", fontId=font, subtable=cls["subtable"], top=[["T"]], bottom=[["o"]], offsets=[[-70]])
    assert len(out["classes"]) == 1 and out["classes"][0]["offsets"] == [0, 0, 0, -70]
    with pytest.raises(EngineError, match="rows of"):
        call(session, "vkern.setClasses", fontId=font, top=[["A"]], bottom=[["o"]], offsets=[[1, 2]])
    with pytest.raises(EngineError, match="in two top classes"):
        call(session, "vkern.setClasses", fontId=font, top=[["A"], ["A"]], bottom=[["o"]], offsets=[[1], [2]])
    call(session, "font.undo", fontId=font)
    assert call(session, "vkern.get", fontId=font)["classes"][0]["offsets"] == [0, 0, 0, -20, 0, -50]


def test_from_horizontal_kerning(session, font):
    call(session, "kerning.set", fontId=font, left="A", right="V", value=-80)
    with pytest.raises(EngineError, match="vertical variant"):
        call(session, "vkern.fromHKern", fontId=font)
    out = call(session, "vkern.fromHKern", fontId=font, mode="same")
    assert out["copied"]["pairs"] == 1 and out["pairs"][0]["top"] == "A" and out["pairs"][0]["value"] == -80
    assert out["enabled"]
    call(session, "font.undo", fontId=font)
    got = call(session, "vkern.get", fontId=font)
    assert got["pairs"] == [] and not got["enabled"]
    # With vertical variants (a 'vert' substitution), pairs go between the variants.
    f = session.get(font).font
    for n in ("A.vert", "V.vert"):
        call(session, "glyph.create", fontId=font, name=n)
    f.addLookup("vert", "gsub_single", (), (("vert", (("DFLT", ("dflt",)),)),))
    f.addLookupSubtable("vert", "vert-1")
    f["A"].addPosSub("vert-1", "A.vert")
    f["V"].addPosSub("vert-1", "V.vert")
    out = call(session, "vkern.fromHKern", fontId=font)
    assert [(p["top"], p["bottom"], p["value"]) for p in out["pairs"]] == [("A.vert", "V.vert", -80)]


def test_vertical_data_is_saved_and_exported(session, font, tmp_path):
    from fontTools.ttLib import TTFont

    call(session, "vmetrics.setAdvance", fontId=font, value=880, names=["T"])
    call(session, "vkern.set", fontId=font, top="T", bottom="o", value=-40)
    sfd = tmp_path / "v.sfd"
    call(session, "font.save", fontId=font, path=str(sfd))
    again = call(session, "font.open", path=str(sfd))["id"]
    assert call(session, "vkern.get", fontId=again)["pairs"][0]["value"] == -40
    assert call(session, "vmetrics.get", fontId=again, names=["T"])["advances"] == {"T": 880}
    otf = tmp_path / "v.otf"
    call(session, "font.export", fontId=font, path=str(otf))
    t = TTFont(str(otf))
    assert "vhea" in t and t["vmtx"]["T"][0] == 880
    assert [r.FeatureTag for r in t["GPOS"].table.FeatureList.FeatureRecord] == ["vkrn"]


def test_vertical_tools_reach_the_ai():
    from bilic_engine.agent.tools import DESIGN, READ
    assert {"vmetrics.get", "vkern.get"} <= set(READ)
    assert {"vmetrics.setAdvance", "vkern.set", "vkern.setClasses", "vkern.fromHKern"} <= set(DESIGN)


def test_switch_advance_and_line_gap_are_one_undo_step(session, font):
    """The dialog's Save with the switch, a line gap and an advance is one undo step (M20.7)."""
    before = call(session, "vmetrics.get", fontId=font)
    out = call(session, "vmetrics.setAdvance", fontId=font, value=880, lineGap=150)
    assert out["enabled"] and out["lineGap"] == 150 and out["commonAdvance"] == 880
    call(session, "font.undo", fontId=font)
    got = call(session, "vmetrics.get", fontId=font)
    assert (got["enabled"], got["lineGap"], got["commonAdvance"]) == \
        (before["enabled"], before["lineGap"], before["commonAdvance"])
    call(session, "font.redo", fontId=font)
    assert call(session, "vmetrics.get", fontId=font)["lineGap"] == 150
    with pytest.raises(EngineError, match="lineGap"):
        call(session, "vmetrics.setAdvance", fontId=font, value=880, lineGap=-1)
