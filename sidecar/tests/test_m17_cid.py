"""CID menu: converting to a CID-keyed font and back, its ROS and its subfonts, all undoable."""

from __future__ import annotations

import pytest
from fontTools.ttLib import TTFont

from bilic_engine.commands import EngineError
from bilic_engine.commands.cid_commands import to_cid_sfd
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    """A, V, f, i, the ligature f_i, Agrave built from A, and a kerning pair A V."""
    fid = call(session, "font.new", familyName="Cid Test")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x56, 0x66, 0x69, 0xC0])
    for n in ("A", "V", "f", "i"):
        call(session, "glyph.setOutline", fontId=fid, name=n, contours=[square(50, 0, 130, 700)], width=500)
    f = session.get(fid).font  # set up the rest directly in FontForge
    fi = f.createChar(-1, "f_i")
    fi.width = 600
    f["Agrave"].addReference("A")
    f["Agrave"].width = 500
    f.addLookup("kern", "gpos_pair", (), (("kern", (("latn", ("dflt",)),)),))
    f.addLookupSubtable("kern", "kern 1")
    f["A"].addPosSub("kern 1", "V", -80)
    f.addLookup("liga", "gsub_ligature", (), (("liga", (("latn", ("dflt",)),)),))
    f.addLookupSubtable("liga", "liga1")
    f["f_i"].addPosSub("liga1", ("f", "i"))
    return fid


def names(session, fid):
    return sorted(g["name"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"])


def test_convert_keeps_glyphs_components_kerning_and_ligatures(session, font):
    before = names(session, font)
    r = call(session, "cid.convert", fontId=font)
    assert r["cid"]["isCid"] and (r["cid"]["registry"], r["cid"]["ordering"], r["cid"]["supplement"]) == \
        ("Adobe", "Identity", 0)
    assert names(session, font) == sorted(before + [".notdef"])  # a blank .notdef becomes CID 0
    f = session.get(font).font
    assert f["Agrave"].references[0][0] == "A"
    assert f["A"].getPosSub("kern 1")[0][2:6] == ("V", 0, 0, -80)
    assert f["f_i"].getPosSub("liga1")[0][2:] == ("f", "i")


def test_convert_undo_and_redo(session, font):
    before = names(session, font)
    call(session, "cid.convert", fontId=font)
    call(session, "font.undo", fontId=font)
    assert not call(session, "cid.info", fontId=font)["isCid"] and names(session, font) == before
    call(session, "font.redo", fontId=font)
    assert call(session, "cid.info", fontId=font)["isCid"]


def test_cid_font_exports_cid_keyed(session, font, tmp_path):
    call(session, "cid.convert", fontId=font, ordering="Identity")
    out = str(tmp_path / "c.otf")
    call(session, "font.export", fontId=font, path=out)
    t = TTFont(out)
    assert t["CFF "].cff.topDictIndex[0].ROS == ("Adobe", "Identity", 0)
    order = t.getGlyphOrder()
    assert order[0] == ".notdef" and len(order) == 7
    assert set(t.getBestCmap()) >= {0x41, 0x56, 0x66, 0x69, 0xC0}
    assert "GPOS" in t and "GSUB" in t


def test_save_and_reopen(session, font, tmp_path):
    call(session, "cid.convert", fontId=font)
    path = str(tmp_path / "c.sfd")
    call(session, "font.save", fontId=font, path=path)
    fid2 = call(session, "font.open", path=path)["id"]
    assert call(session, "cid.info", fontId=fid2)["isCid"]
    assert len(names(session, fid2)) == 7


def test_set_info_and_undo(session, font):
    call(session, "cid.convert", fontId=font)
    r = call(session, "cid.setInfo", fontId=font, ordering="Custom", supplement=3)
    assert (r["cid"]["registry"], r["cid"]["ordering"], r["cid"]["supplement"]) == ("Adobe", "Custom", 3)
    call(session, "font.undo", fontId=font)
    assert call(session, "cid.info", fontId=font)["ordering"] == "Identity"


def test_subfonts(session, font):
    call(session, "cid.convert", fontId=font)
    r = call(session, "cid.addSubfont", fontId=font)["cid"]
    # the new subfont holds only a boxed .notdef (see test_new_subfont_does_not_hang_reads)
    assert len(r["subfonts"]) == 2 and r["subfonts"][r["current"]]["glyphs"] == 1
    full = next(s["index"] for s in r["subfonts"] if s["index"] != r["current"])
    call(session, "cid.selectSubfont", fontId=font, index=full)
    assert len(names(session, font)) == 7
    # remove the empty one; the glyphs stay
    empty = r["current"]
    r = call(session, "cid.removeSubfont", fontId=font, index=empty)["cid"]
    assert len(r["subfonts"]) == 1 and r["subfonts"][0]["glyphs"] == 7
    with pytest.raises(EngineError) as e:
        call(session, "cid.removeSubfont", fontId=font)
    assert e.value.code == "last_subfont"
    call(session, "font.undo", fontId=font)  # the empty subfont comes back
    assert len(call(session, "cid.info", fontId=font)["subfonts"]) == 2


def test_flatten_and_undo(session, font):
    call(session, "cid.convert", fontId=font)
    r = call(session, "cid.flatten", fontId=font)
    assert not r["cid"]["isCid"] and len(names(session, font)) == 7
    call(session, "font.undo", fontId=font)
    assert call(session, "cid.info", fontId=font)["isCid"]


def test_refusals(session, font):
    with pytest.raises(EngineError) as e:
        call(session, "cid.flatten", fontId=font)
    assert e.value.code == "not_cid"
    with pytest.raises(EngineError) as e:
        call(session, "cid.convert", fontId=font, ordering="Has space")
    assert e.value.code == "invalid_params"
    call(session, "cid.convert", fontId=font)
    with pytest.raises(EngineError) as e:
        call(session, "cid.convert", fontId=font)
    assert e.value.code == "already_cid"


def test_sfd_rewrite_renumbers_references_and_kerning():
    text = "\n".join([
        "SplineFontDB: 3.2", "FontName: T", "Encoding: UnicodeBmp", "BeginChars: 65536 3", "",
        "StartChar: A", "Encoding: 65 65 0", "Width: 500", "Kerns2: 2 -80 \"kern 1\" 1 -5 \"k2\" {1-2 3,4}", "EndChar",
        "", "StartChar: .notdef", "Encoding: 0 -1 1", "Width: 500", "EndChar",
        "", "StartChar: Agrave", "Encoding: 192 192 2", "Refer: 0 65 N 1 0 0 1 0 0 2", "EndChar",
        "EndChars", "EndSplineFont", ""])
    sfd, count, _ = to_cid_sfd(text, "Adobe", "Identity", 0, 1000)
    assert count == 3
    assert "Encoding: 0 -1 0" in sfd and "Encoding: 1 65 1" in sfd and "Encoding: 2 192 2" in sfd
    assert "Refer: 1 65 N" in sfd  # A moved from 0 to 1
    assert 'Kerns2: 2 -80 "kern 1" 0 -5 "k2" {1-2 3,4}' in sfd  # Agrave stays 2, .notdef goes from 1 to 0
    assert "BeginSubFonts: 1 3" in sfd and "Registry: Adobe" in sfd


def test_new_subfont_does_not_hang_reads(session, font):
    """FontForge loops for ever reading OS/2 values of a subfont with no drawn glyph (M19.8): a new subfont gets a
    boxed .notdef first, so the font's info, Font info and export still answer."""
    call(session, "cid.convert", fontId=font)
    r = call(session, "cid.addSubfont", fontId=font)["cid"]
    f = session.get(font).font
    assert f.cidsubfont == r["current"]
    box = [(g.glyphname, len(g.foreground)) for g in f.glyphs()]
    assert box == [(".notdef.2", 2)]  # its own name and CID: the other subfont keeps its .notdef untouched
    assert f.hhea_linegap >= 0 and f.os2_xheight >= 0  # these never returned before
    assert call(session, "font.info", fontId=font)["familyName"] == "Cid Test"  # not the new subfont's name
    call(session, "font.undo", fontId=font)
    assert len(call(session, "cid.info", fontId=font)["subfonts"]) == 1


def test_text_layout_reads_every_subfont_with_kerning(session, font, tmp_path):
    """Proof and Insert text lay out a CID-keyed font: characters of any subfont, not only the one shown, and its
    kerning pair by pair (M19.8)."""
    from bilic_engine.commands.spacing_commands import Kerner
    from bilic_engine.designkit.proof import _Layout

    call(session, "cid.convert", fontId=font)
    call(session, "cid.addSubfont", fontId=font)  # now the new, nearly empty subfont is shown
    f = session.get(font).font
    items = _Layout(f, Kerner(f).value).line("AV")
    assert [i[0] for i in items] == ["A", "V"]
    assert items[1][1] == 500 - 80  # A's width, then the A V kern
    # the same through the engine: the text proof of the CID font
    r = call(session, "font.proofPdf", fontId=font, path=str(tmp_path / "p.pdf"), kind="text", text="AV")
    assert r["size"] > 0
