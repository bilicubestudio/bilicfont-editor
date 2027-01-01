"""Fonts whose glyph names repeat (Windows Arial has two): the engine renames the later glyphs on open, so every
name-based command, the glyph grid, selection and undo reach each glyph."""

from __future__ import annotations

import pytest

from bilic_engine.commands.session import unique_glyph_names
from test_m8_path_ops import call, session, square  # noqa: F401


def _duplicate_font(fontforge, path, ext):
    """Three glyphs named "lig" (and a "lig.2" already taken), plus "a"; saved as .sfd or generated as .ttf."""
    font = fontforge.font()
    font.fontname = "Dup-Regular"
    font.familyname = "Dup"
    a = font.createChar(ord("a"), "a")
    a.width = 500
    widths = {"lig": 600, "x1": 610, "x2": 620, "x3": 630}
    for name, width in widths.items():
        g = font.createChar(-1, name)
        g.width = width
    font.createChar(-1, "lig.2").width = 640
    for name in ("x1", "x2"):  # FontForge allows a rename onto a name that is taken
        font[name].glyphname = "lig"
    assert [g.glyphname for g in font.glyphs()].count("lig") == 3
    target = str(path / f"dup.{ext}")
    if ext == "sfd":
        font.save(target)
    else:
        font.generate(target)
    return target


@pytest.mark.parametrize("ext", ["sfd", "ttf"])
def test_open_renames_duplicates_and_reports_them(session, fontforge, tmp_path, ext):
    path = _duplicate_font(fontforge, tmp_path, ext)
    res = call(session, "font.open", path=path)
    order = res["glyphOrder"]
    assert len(order) == len(set(order)), "glyph names are unique after opening"
    assert [r["from"] for r in res["renamedGlyphs"]] == ["lig", "lig"]
    assert [r["to"] for r in res["renamedGlyphs"]] == ["lig.3", "lig.4"]  # lig.2 was taken
    assert {"lig", "lig.2", "lig.3", "lig.4"} <= set(order)

    # Each glyph is its own: the widths tell them apart, and the overview lists every name once.
    widths = {n: call(session, "glyph.get", fontId=res["id"], name=n)["width"] for n in ("lig", "lig.3", "lig.4")}
    assert sorted(widths.values()) == [600, 610, 620]
    cells = call(session, "font.glyphs", fontId=res["id"], outlines=False)["glyphs"]
    assert len({c["name"] for c in cells}) == len(cells)


def test_renamed_glyph_can_be_edited_and_undone(session, fontforge, tmp_path):
    res = call(session, "font.open", path=_duplicate_font(fontforge, tmp_path, "sfd"))
    fid = res["id"]
    before = call(session, "glyph.get", fontId=fid, name="lig")
    call(session, "glyph.setOutline", fontId=fid, name="lig.3", contours=[square(50, 0, 250, 300)])
    call(session, "glyph.setWidth", fontId=fid, name="lig.3", width=700)
    got = call(session, "glyph.get", fontId=fid, name="lig.3")
    assert got["width"] == 700 and len(got["contours"]) == 1
    untouched = call(session, "glyph.get", fontId=fid, name="lig")
    assert untouched["width"] == before["width"] and untouched["contours"] == before["contours"]
    call(session, "font.undo", fontId=fid)
    call(session, "font.undo", fontId=fid)
    back = call(session, "glyph.get", fontId=fid, name="lig.3")
    assert back["contours"] == [] and back["width"] != 700


def test_saved_font_keeps_unique_names(session, fontforge, tmp_path):
    res = call(session, "font.open", path=_duplicate_font(fontforge, tmp_path, "sfd"))
    out = str(tmp_path / "fixed.sfd")
    call(session, "font.save", fontId=res["id"], path=out)
    call(session, "font.close", fontId=res["id"], force=True)
    again = call(session, "font.open", path=out)
    assert "renamedGlyphs" not in again
    assert len(again["glyphOrder"]) == len(set(again["glyphOrder"]))


def test_unique_names_leave_a_clean_font_alone(fontforge):
    font = fontforge.font()
    font.createChar(ord("a"), "a").width = 500
    font.createChar(ord("b"), "b").width = 500
    assert unique_glyph_names(font) == []
    assert sorted(g.glyphname for g in font.glyphs()) == ["a", "b"]
