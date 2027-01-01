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


def test_cluster_and_hint_guess_keep_the_engine_alive(session):
    # Cluster used to run in a helper font it then closed; the helper was the font opened last (M18.5).
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41])
    sq = {"closed": True, "points": [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 100, "type": "line"},
                                     {"x": 100, "y": 100, "type": "line"}, {"x": 100, "y": 0.2, "type": "line"}]}
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[sq])
    for _ in range(5):
        call(session, "glyph.pathOp", fontId=fid, name="A", op="cluster", options={"within": 0.5, "max": 1})
        call(session, "font.undo", fontId=fid)
    r = call(session, "font.addGlyphs", fontId=fid, unicodes=list(range(0xA0, 0x2000)))
    assert "Aacute" in r["added"]


def test_named_points_survive_conversion_to_quadratic():
    # FontForge corrupted memory converting a contour with named points (a pen click in a TrueType font: M18 check).
    from bilic_engine.ffloader import load_fontforge
    from bilic_engine.model import contour_to_dict, contours_to_layer
    ff = load_fontforge()
    one = {"closed": False, "stroke": False, "points": [{"x": 10, "y": 20, "type": "move"}]}
    curve = {"closed": True, "points": [
        {"x": 0, "y": 0, "type": "line", "name": "start"}, {"x": 0, "y": 100, "type": "line", "w": 40},
        {"x": 50, "y": 150}, {"x": 150, "y": 150}, {"x": 200, "y": 100, "type": "curve", "cornerJoin": True},
        {"x": 200, "y": 0, "type": "line"}]}
    for _ in range(20):
        layer = contours_to_layer(ff, [one, curve], True)
    got = [contour_to_dict(c) for c in layer]
    assert got[0].get("stroke") is False and got[0]["points"][0]["x"] == 10
    pts = [p for p in got[1]["points"] if "type" in p]
    assert pts[0].get("name") == "start"
    assert pts[1].get("w") == 40
    assert any(p.get("cornerJoin") for p in pts if (p["x"], p["y"]) == (200, 100))
