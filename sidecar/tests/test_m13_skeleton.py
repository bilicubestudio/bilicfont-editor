"""Shape/Stroke mode: a closed contour can be a stroke skeleton ("sk" in its first point's name), kept in files,
left out of exported fonts."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401

SQUARE = [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 300, "type": "line"},
          {"x": 300, "y": 300, "type": "line"}, {"x": 300, "y": 0, "type": "line"}]
INNER = [{"x": 400, "y": 0, "type": "line"}, {"x": 400, "y": 100, "type": "line"},
         {"x": 500, "y": 100, "type": "line"}, {"x": 500, "y": 0, "type": "line"}]


def test_skeleton_round_trips_through_save(session, tmp_path):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[79])
    g = call(session, "glyph.setOutline", fontId=fid, name="O", contours=[
        {"closed": True, "stroke": True, "points": SQUARE}, {"closed": True, "points": INNER}])
    assert [c.get("stroke") for c in g["contours"]] == [True, None]
    path = str(tmp_path / "sk.sfd")
    call(session, "font.save", fontId=fid, path=path)
    g2 = call(session, "glyph.get", fontId=call(session, "font.open", path=path)["id"], name="O")
    assert [c.get("stroke") for c in g2["contours"]] == [True, None]


def test_open_paths_never_carry_the_flag(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[73])
    g = call(session, "glyph.setOutline", fontId=fid, name="I", contours=[
        {"closed": False, "stroke": True, "points": [{"x": 0, "y": 0, "type": "move"}, {"x": 0, "y": 500, "type": "line"}]}])
    assert g["contours"][0].get("stroke") is None


def test_export_leaves_skeletons_out_and_keeps_them_in_the_font(session, tmp_path):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[79])
    call(session, "glyph.setOutline", fontId=fid, name="O", contours=[
        {"closed": True, "stroke": True, "points": SQUARE}, {"closed": True, "points": INNER}])
    out = str(tmp_path / "sk.otf")
    r = call(session, "font.export", fontId=fid, path=out)
    assert r["skippedSkeletons"] == ["O"]
    # The exported O has only the plain contour.
    fid2 = call(session, "font.open", path=out)["id"]
    exported = call(session, "glyph.get", fontId=fid2, name="O")["contours"]
    assert len(exported) == 1 and exported[0].get("stroke") is None
    xs = sorted({p["x"] for p in exported[0]["points"]})
    assert xs == [400, 500]
    # The skeleton is back in the font being edited.
    assert [c.get("stroke") for c in call(session, "glyph.get", fontId=fid, name="O")["contours"]] == [True, None]
