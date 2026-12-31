"""Width tool: stroke widths at points, kept in point names through edits, undo and .sfd files."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401

PATH = {"closed": False, "points": [
    {"x": 0, "y": 0, "type": "move", "w": 40},
    {"x": 100, "y": 200, "type": "line", "w": 120},
    {"x": 200, "y": 0, "type": "line"},
]}


def test_widths_round_trip_and_save(session, tmp_path):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    g = call(session, "glyph.setOutline", fontId=fid, name="A", contours=[PATH])
    assert [p.get("w") for p in g["contours"][0]["points"]] == [40, 120, None]
    path = str(tmp_path / "w.sfd")
    call(session, "font.save", fontId=fid, path=path)
    fid2 = call(session, "font.open", path=path)["id"]
    g2 = call(session, "glyph.get", fontId=fid2, name="A")
    assert [p.get("w") for p in g2["contours"][0]["points"]] == [40, 120, None]
