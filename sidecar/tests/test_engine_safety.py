"""FontForge calls that once crashed the engine later, at random (see Session.close_font)."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401

from bilic_engine.glyphnames import glyph_name


def test_glyph_names():
    assert glyph_name(0x41) == "A"
    assert glyph_name(0x20) == "space"
    assert glyph_name(0xC1) == "Aacute"
    assert glyph_name(0x301) == "acutecomb"
    assert glyph_name(0x302) == "uni0302"
    assert glyph_name(0x1EA0) == "uni1EA0"
    assert glyph_name(0x1F600) == "u1F600"


def test_closing_the_newest_font_keeps_the_engine_alive(session):
    # Closing the font opened last used to leave FontForge pointing at freed memory; adding glyphs then crashed.
    keep = call(session, "font.new")["id"]
    for _ in range(5):
        newest = call(session, "font.new")["id"]
        call(session, "font.close", fontId=newest, force=True)
    r = call(session, "font.addGlyphs", fontId=keep, unicodes=list(range(0xA0, 0x2000)))
    assert len(r["added"]) > 1000
    assert "Aacute" in r["added"]
