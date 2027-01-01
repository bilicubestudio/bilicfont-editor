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


def test_export_corrects_direction_and_leaves_the_font_as_drawn(session, tmp_path):
    """Two overlapping shapes drawn opposite ways: the exported font turns them the same way, so the overlap stays
    filled; the font being edited keeps them as drawn."""
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[68])
    other = [{"x": 150, "y": 150, "type": "line"}, {"x": 450, "y": 150, "type": "line"},
             {"x": 450, "y": 450, "type": "line"}, {"x": 150, "y": 450, "type": "line"}]  # the other way round
    call(session, "glyph.setOutline", fontId=fid, name="D", contours=[
        {"closed": True, "points": SQUARE}, {"closed": True, "points": other}])

    def turns(contours):
        out = []
        for c in contours:
            r = [p for p in c["points"] if "type" in p]
            a = sum(p["x"] * r[(i + 1) % len(r)]["y"] - r[(i + 1) % len(r)]["x"] * p["y"] for i, p in enumerate(r))
            out.append(a > 0)
        return out

    drawn = turns(call(session, "glyph.get", fontId=fid, name="D")["contours"])
    assert drawn[0] != drawn[1]
    out = str(tmp_path / "dir.otf")
    call(session, "font.export", fontId=fid, path=out)
    exported = turns(call(session, "glyph.get", fontId=call(session, "font.open", path=out)["id"], name="D")["contours"])
    assert len(exported) == 2 and exported[0] == exported[1]
    assert turns(call(session, "glyph.get", fontId=fid, name="D")["contours"]) == drawn


def test_export_keeps_a_counter_a_counter(session, tmp_path):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[79])
    hole = [{"x": 100, "y": 100, "type": "line"}, {"x": 200, "y": 100, "type": "line"},
            {"x": 200, "y": 200, "type": "line"}, {"x": 100, "y": 200, "type": "line"}]  # drawn the other way to SQUARE
    call(session, "glyph.setOutline", fontId=fid, name="O", contours=[
        {"closed": True, "points": SQUARE}, {"closed": True, "points": hole}])
    out = str(tmp_path / "o.otf")
    call(session, "font.export", fontId=fid, path=out)
    exported = call(session, "glyph.get", fontId=call(session, "font.open", path=out)["id"], name="O")["contours"]

    def turn(c):
        r = [p for p in c["points"] if "type" in p]
        return sum(p["x"] * r[(i + 1) % len(r)]["y"] - r[(i + 1) % len(r)]["x"] * p["y"] for i, p in enumerate(r)) > 0

    assert len(exported) == 2 and turn(exported[0]) != turn(exported[1])
