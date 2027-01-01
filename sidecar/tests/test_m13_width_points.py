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


def test_corner_joins_round_trip_with_widths(session, tmp_path):
    """Round corners marks where two rounded corners meet ("cj"), next to a width if there is one."""
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[79])
    circle = {"closed": True, "points": [
        {"x": 0, "y": 200, "type": "curve", "smooth": True, "cornerJoin": True},
        {"x": 0, "y": 310}, {"x": 90, "y": 400}, {"x": 200, "y": 400, "type": "curve", "smooth": True, "cornerJoin": True, "w": 30},
        {"x": 310, "y": 400}, {"x": 400, "y": 310}, {"x": 400, "y": 200, "type": "curve", "smooth": True},
        {"x": 400, "y": 90}, {"x": 310, "y": 0}, {"x": 200, "y": 0, "type": "curve", "smooth": True},
        {"x": 90, "y": 0}, {"x": 0, "y": 90},
    ]}
    g = call(session, "glyph.setOutline", fontId=fid, name="O", contours=[circle])
    ons = [p for p in g["contours"][0]["points"] if "type" in p]
    assert [(p.get("cornerJoin"), p.get("w")) for p in ons] == [(True, None), (True, 30), (None, None), (None, None)]
    path = str(tmp_path / "cj.sfd")
    call(session, "font.save", fontId=fid, path=path)
    g2 = call(session, "glyph.get", fontId=call(session, "font.open", path=path)["id"], name="O")
    assert [(p.get("cornerJoin"), p.get("w")) for p in g2["contours"][0]["points"] if "type" in p] == [(True, None), (True, 30), (None, None), (None, None)]


def test_round_start_round_trips(session, tmp_path):
    """Round corners marks where a rounded corner's curve starts ("rc"), so it stays re-editable after reopening."""
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[68])
    shape = {"closed": True, "points": [
        {"x": 0, "y": 0, "type": "line"},
        {"x": 0, "y": 300, "type": "line", "smooth": True, "roundStart": True, "cornerJoin": True},
        {"x": 0, "y": 355}, {"x": 45, "y": 400}, {"x": 100, "y": 400, "type": "curve", "smooth": True},
        {"x": 300, "y": 0, "type": "line"},
    ]}
    g = call(session, "glyph.setOutline", fontId=fid, name="D", contours=[shape])
    marks = lambda glyph: [(p.get("roundStart"), p.get("cornerJoin")) for p in glyph["contours"][0]["points"] if "type" in p]
    assert marks(g) == [(None, None), (True, True), (None, None), (None, None)]
    path = str(tmp_path / "rc.sfd")
    call(session, "font.save", fontId=fid, path=path)
    g2 = call(session, "glyph.get", fontId=call(session, "font.open", path=path)["id"], name="D")
    assert marks(g2) == marks(g)


def test_trap_deep_round_trips(session, tmp_path):
    """Ink trap marks its deepest point with its size and depth ("it:20,15"), so its size and depth stay re-editable after reopening."""
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[76])
    shape = {"closed": True, "points": [
        {"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 700, "type": "line"}, {"x": 100, "y": 700, "type": "line"},
        {"x": 100, "y": 120, "type": "line"}, {"x": 89, "y": 89, "type": "line", "trap": [20, 15]},
        {"x": 120, "y": 100, "type": "line"}, {"x": 500, "y": 100, "type": "line"}, {"x": 500, "y": 0, "type": "line"},
    ]}
    g = call(session, "glyph.setOutline", fontId=fid, name="L", contours=[shape])
    deep = lambda glyph: [p.get("trap") for p in glyph["contours"][0]["points"] if "type" in p]
    assert [t for t in deep(g) if t] == [[20, 15]]
    path = str(tmp_path / "it.sfd")
    call(session, "font.save", fontId=fid, path=path)
    g2 = call(session, "glyph.get", fontId=call(session, "font.open", path=path)["id"], name="L")
    assert deep(g2) == deep(g)
    assert all("name" not in p for p in g2["contours"][0]["points"])  # the mark is not shown as a point name



def test_plain_open_path_round_trips(session, tmp_path):
    """An open path drawn in Shape mode stays plain ("pl"); other open paths stay stroked."""
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[68])
    plain = {"closed": False, "stroke": False, "points": [{"x": 0, "y": 0, "type": "line"}, {"x": 100, "y": 100, "type": "line"}]}
    stroked = {"closed": False, "points": [{"x": 0, "y": 200, "type": "line"}, {"x": 100, "y": 300, "type": "line"}]}
    g = call(session, "glyph.setOutline", fontId=fid, name="D", contours=[plain, stroked])
    assert [c.get("stroke") for c in g["contours"]] == [False, None]
    path = str(tmp_path / "pl.sfd")
    call(session, "font.save", fontId=fid, path=path)
    fid2 = call(session, "font.open", path=path)["id"]
    g2 = call(session, "glyph.get", fontId=fid2, name="D")
    assert [c.get("stroke") for c in g2["contours"]] == [False, None]
