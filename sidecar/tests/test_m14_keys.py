"""M14.4: metrics keys kept in the font comment, applied, checked, undone and saved."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m3_commands import avfont, call, session  # noqa: F401


def _sb(session, fid, name):
    g = session.get(fid).font[name]
    return round(g.left_side_bearing), round(g.right_side_bearing), round(g.width)


def test_keys_follow_chain_and_flag_stale(session, avfont, tmp_path):
    font = session.get(avfont).font
    font.comment = "Made for a test."
    call(session, "glyph.setSidebearings", fontId=avfont, name="A", left=30, right=40)
    r = call(session, "metrics.setKey", fontId=avfont, glyph="V", side="left", key="=A")
    assert r["leftSideBearing"] == 30 and r["stale"] == []
    call(session, "metrics.setKey", fontId=avfont, glyph="T", side="left", key="=V+10")
    call(session, "metrics.setKey", fontId=avfont, glyph="T", side="right", key="=|A")  # the other side of A
    assert _sb(session, avfont, "T")[:2] == (40, 30)
    assert "Made for a test." in font.comment and "<bilic-data>" in font.comment
    # A changes: V and T no longer match their keys until metrics are updated.
    call(session, "glyph.setSidebearings", fontId=avfont, name="A", left=50)
    stale = call(session, "metrics.keys", fontId=avfont)["stale"]
    assert {(s["glyph"], s["side"]) for s in stale} == {("V", "left"), ("T", "left"), ("T", "right")}
    u = call(session, "metrics.update", fontId=avfont)
    assert sorted(u["changed"]) == ["T", "V"] and u["stale"] == []
    assert _sb(session, avfont, "V")[0] == 50 and _sb(session, avfont, "T")[:2] == (60, 50)
    call(session, "font.undo", fontId=avfont)
    assert _sb(session, avfont, "V")[0] == 30 and _sb(session, avfont, "T")[:2] == (40, 30)
    call(session, "font.redo", fontId=avfont)
    # Loops and bad keys are refused before anything changes.
    with pytest.raises(EngineError, match="loop"):
        call(session, "metrics.setKey", fontId=avfont, glyph="A", side="left", key="=T")
    with pytest.raises(EngineError, match="metrics key"):
        call(session, "metrics.setKey", fontId=avfont, glyph="A", side="left", key="T+")
    # Removing a key keeps the value; undo brings the key back.
    call(session, "metrics.setKey", fontId=avfont, glyph="T", side="right", key="")
    assert "right" not in call(session, "metrics.keys", fontId=avfont)["keys"]["T"]
    call(session, "font.undo", fontId=avfont)
    assert call(session, "metrics.keys", fontId=avfont)["keys"]["T"]["right"] == "=|A"
    # Keys survive save and reopen.
    path = str(tmp_path / "k.sfd")
    call(session, "font.save", fontId=avfont, path=path)
    fid = call(session, "font.open", path=path)["id"]
    assert call(session, "metrics.keys", fontId=fid)["keys"] == {"V": {"left": "=A"}, "T": {"left": "=V+10", "right": "=|A"}}


def test_accented_glyph_follows_base_width(session, avfont):
    call(session, "font.addGlyphs", fontId=avfont, unicodes=[0xC1])
    call(session, "glyph.setComponents", fontId=avfont, name="Aacute", components=[{"glyph": "A", "transform": [1, 0, 0, 1, 0, 0]}])
    call(session, "glyph.setSidebearings", fontId=avfont, name="A", right=60)
    stale = call(session, "metrics.keys", fontId=avfont)["stale"]
    assert stale == [{"glyph": "Aacute", "side": "width", "current": 670, "expected": 560, "base": "A"}]
    assert call(session, "metrics.update", fontId=avfont, glyphs=["A"])["changed"] == ["Aacute"]
    assert _sb(session, avfont, "Aacute")[2] == 560
