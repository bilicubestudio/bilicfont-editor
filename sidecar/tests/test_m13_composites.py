"""Accented glyphs built from components by anchors (M13.4)."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401
from test_m10_shape_builder import rect


def _font(session, anchors: bool = True, extra: tuple = ()):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x61, 0x69, 0x131, 0x301, 0x302, *extra])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[rect(0, 0, 600, 700)])
    call(session, "glyph.setWidth", fontId=fid, name="A", width=640)
    call(session, "glyph.setOutline", fontId=fid, name="a", contours=[rect(0, 0, 500, 500)])
    call(session, "glyph.setOutline", fontId=fid, name="dotlessi", contours=[rect(0, 0, 100, 500)])
    call(session, "glyph.setOutline", fontId=fid, name="i", contours=[rect(0, 0, 100, 500), rect(0, 600, 100, 700)])
    call(session, "glyph.setOutline", fontId=fid, name="acutecomb", contours=[rect(0, 520, 100, 640)])
    call(session, "glyph.setOutline", fontId=fid, name="uni0302", contours=[rect(0, 520, 200, 620)])
    if anchors:
        call(session, "glyph.setAnchors", fontId=fid, name="A", anchors=[{"name": "top", "type": "base", "x": 300, "y": 700}])
        call(session, "glyph.setAnchors", fontId=fid, name="a", anchors=[{"name": "top", "type": "base", "x": 250, "y": 500}])
        call(session, "glyph.setAnchors", fontId=fid, name="acutecomb", anchors=[{"name": "top", "type": "mark", "x": 50, "y": 500}])
        call(session, "glyph.setAnchors", fontId=fid, name="uni0302", anchors=[
            {"name": "top", "type": "mark", "x": 100, "y": 500}, {"name": "top_mkmk", "type": "basemark", "x": 100, "y": 640}])
    return fid


def test_builds_by_anchor_and_stacks_accents(session):
    fid = _font(session)
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0xC1, 0x1EA5])  # Á, ấ: built as they are added
    a = call(session, "glyph.get", fontId=fid, name="Aacute")
    assert [c["glyph"] for c in a["components"]] == ["A", "acutecomb"]
    assert a["components"][1]["transform"][4:] == [250, 200]  # mark (50, 500) on top (300, 700)
    assert a["width"] == 640
    stacked = call(session, "glyph.get", fontId=fid, name="uni1EA5")
    comps = stacked["components"]
    assert [c["glyph"] for c in comps] == ["a", "uni0302", "acutecomb"]
    assert comps[1]["transform"][4:] == [150, 0]  # circumflex on the a
    assert comps[2]["transform"][4:] == [200, 140]  # acute rides on the circumflex: (250, 640) - (50, 500)


def test_build_command_reports_and_undoes_in_one_step(session):
    # Á, í, É (no E) added before their parts were drawn, so they are still empty.
    fid = _font(session, anchors=False, extra=(0xC1, 0xED, 0xC9))
    r = call(session, "glyph.buildComposites", fontId=fid)
    assert sorted(r["built"]) == ["Aacute", "iacute"]
    assert sorted(r["noAnchor"]) == ["Aacute", "iacute"]
    assert r["missing"] == [{"glyph": "Eacute", "needs": ["U+0045 E"]}]
    assert r["blankAccent"] == []
    i = call(session, "glyph.get", fontId=fid, name="iacute")
    assert i["components"][0]["glyph"] == "dotlessi"  # no dot under the accent
    dx, dy = i["components"][1]["transform"][4:]
    assert dx == 0 and dy == 500 + 40 - 520  # centred, lifted clear of the stem
    call(session, "font.undo", fontId=fid)
    assert call(session, "glyph.get", fontId=fid, name="Aacute")["components"] == []
    call(session, "font.redo", fontId=fid)
    assert len(call(session, "glyph.get", fontId=fid, name="Aacute")["components"]) == 2


def test_blank_accents_and_marks_made_of_marks(session):
    fid = _font(session, extra=(0xC0, 0x344, 0x300))  # À with grave not drawn; U+0344 is a mark, not a letter
    r = call(session, "glyph.buildComposites", fontId=fid)
    assert r["built"] == ["Agrave"]
    assert r["blankAccent"] == [{"glyph": "Agrave", "accents": ["gravecomb"]}]
    assert r["noAnchor"] == []
    # Drawing the accent later and building again places it; nothing else is touched.
    call(session, "glyph.setOutline", fontId=fid, name="gravecomb", contours=[rect(-150, 560, -50, 660)])
    r = call(session, "glyph.buildComposites", fontId=fid)
    assert r["built"] == ["Agrave"] and r["blankAccent"] == []
    refs = {r[0]: r[1] for r in session.get(fid).font["Agrave"].references}
    assert refs["gravecomb"][4] != 0  # moved over the letter
    assert call(session, "glyph.buildComposites", fontId=fid)["built"] == []  # up to date


def test_leaves_drawn_glyphs_alone_and_undo_of_add_removes_built(session):
    fid = _font(session)
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0xE1])
    call(session, "glyph.setOutline", fontId=fid, name="aacute", contours=[rect(0, 0, 10, 10)])
    r = call(session, "glyph.buildComposites", fontId=fid, names=["aacute"])
    assert r["built"] == [] and r["skipped"] == [{"glyph": "aacute", "reason": "has its own outline"}]
    added = call(session, "font.addGlyphs", fontId=fid, unicodes=[0xC2])
    assert added["composites"]["built"] == ["Acircumflex"]
    call(session, "font.undo", fontId=fid)
    assert "Acircumflex" not in [g["name"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"]]
    call(session, "font.redo", fontId=fid)
    assert len(call(session, "glyph.get", fontId=fid, name="Acircumflex")["components"]) == 2
