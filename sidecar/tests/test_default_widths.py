"""New empty glyphs start with a width that suits the letter, so the editor's side guides fit it."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401

from bilic_engine.default_widths import default_width


def test_letters_get_their_own_widths():
    w = {ch: default_width(ord(ch), 1000, 700, 500) for ch in "WMHiIl n\u00c1\u0301\u4e00"}
    assert w["W"] > w["H"] > w["I"]
    assert w["M"] > w["n"] > w["i"] == w["l"]
    assert w["\u00c1"] == default_width(ord("A"), 1000, 700, 500)
    assert w["\u0301"] == 0 and w[" "] == 250 and w["\u4e00"] == 1000


def test_widths_follow_the_fonts_cap_height():
    assert default_width(ord("H"), 1000, 800, 500) > default_width(ord("H"), 1000, 700, 500)
    assert default_width(ord("n"), 1000, 700, 600) > default_width(ord("n"), 1000, 700, 500)
    assert default_width(ord("H"), 1000, 0, 0) == default_width(ord("H"), 1000, 700, 500)


def test_added_and_created_glyphs_use_them(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord("W"), ord("i")])
    widths = {g["name"]: g["width"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"]}
    assert widths["W"] > 800 and widths["i"] < 300
    call(session, "glyph.create", fontId=fid, name="M", unicode=ord("M"))
    call(session, "glyph.create", fontId=fid, name="M.alt")
    assert call(session, "glyph.get", fontId=fid, name="M")["width"] == default_width(ord("M"), 1000, 700, 500)
    assert call(session, "glyph.get", fontId=fid, name="M.alt")["width"] == 500
