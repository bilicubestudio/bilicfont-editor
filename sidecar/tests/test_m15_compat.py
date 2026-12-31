"""M15.2: compatibility between masters, and the safe fixes."""

from __future__ import annotations

from bilic_engine.commands.master_compat import match, outline, pattern
from test_m3_commands import avfont, call, session  # noqa: F401

WGHT = [{"tag": "wght", "minimum": 400, "default": 400, "maximum": 700}]


def square(x0, y0, s, start=0, reverse=False):
    pts = [(x0, y0), (x0, y0 + s), (x0 + s, y0 + s), (x0 + s, y0)]
    if reverse:
        pts = pts[::-1]
    pts = pts[start:] + pts[:start]
    return {"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in pts]}


def ring():
    """A round contour with off-curve points: on, off, off, on, ..."""
    return {"closed": True, "points": [
        {"x": 0, "y": 100, "type": "curve"}, {"x": 0, "y": 155}, {"x": 45, "y": 200},
        {"x": 100, "y": 200, "type": "curve"}, {"x": 155, "y": 200}, {"x": 200, "y": 155},
        {"x": 200, "y": 100, "type": "curve"}, {"x": 200, "y": 45}, {"x": 155, "y": 0},
        {"x": 100, "y": 0, "type": "curve"}, {"x": 45, "y": 0}, {"x": 0, "y": 45}]}


def test_match_unit():
    a = [square(0, 0, 100), square(300, 0, 100)]
    b = [square(310, 0, 120, start=2), square(0, 0, 120, reverse=True)]
    fixed, changed = match(a, b)
    assert changed == {"contourOrder", "startPoint", "direction"}
    assert [pattern(c) for c in fixed] == [pattern(c) for c in a]
    assert (fixed[0]["points"][0]["x"], fixed[0]["points"][0]["y"]) == (0, 0)
    assert (fixed[1]["points"][0]["x"], fixed[1]["points"][0]["y"]) == (310, 0)
    assert match(a, a)[1] == set()
    # A curve contour turned to another start keeps on/off runs and its types.
    r = ring()
    turned = {"closed": True, "points": r["points"][3:] + r["points"][:3]}
    f, ch = match([r], [turned])
    assert ch == {"startPoint"} and f[0]["points"][0] == r["points"][0]
    assert match([square(0, 0, 100)], [ring()]) is None


def test_check_and_fix(session, avfont, tmp_path):
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    call(session, "glyph.setOutline", fontId=avfont, name="A", contours=[square(0, 0, 100), square(300, 0, 100)], width=520)
    bold = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700},
                path=str(tmp_path / "B.sfd"))["font"]["id"]
    assert call(session, "family.checkCompatibility", familyId=fam["id"])["compatible"]
    call(session, "glyph.setOutline", fontId=bold, name="A", contours=[square(290, 0, 130, start=1), square(0, 0, 130, reverse=True)], width=600)
    four = [{"x": 0, "y": 0, "type": "line"}, {"x": 250, "y": 700, "type": "line"}, {"x": 300, "y": 700, "type": "line"}, {"x": 500, "y": 0, "type": "line"}]
    call(session, "glyph.setOutline", fontId=bold, name="V", contours=[{"closed": True, "points": four}], width=600)
    call(session, "glyph.delete", fontId=bold, names=["T"])
    rep = call(session, "family.checkCompatibility", familyId=fam["id"])
    assert not rep["compatible"]
    kinds = {(i["glyph"], i["kind"]) for i in rep["masters"][0]["issues"]}
    assert {("A", "contourOrder"), ("A", "startPoint"), ("A", "direction"), ("V", "pointStructure"), ("T", "missing")} <= kinds
    assert rep["incompatible"]["A"] == ["Bold"]
    r = call(session, "family.fixCompatibility", familyId=fam["id"])
    assert r["fixed"] == {"Bold": ["A"]}
    kinds = {(i["glyph"], i["kind"]) for i in r["masters"][0]["issues"]}
    assert not any(g == "A" for g, _ in kinds) and ("V", "pointStructure") in kinds
    # The shape of A in Bold did not change, only its order and start points.
    a = outline(session.get(bold).font["A"])
    assert (a[0]["points"][0]["x"], a[0]["points"][0]["y"]) == (0, 0) and len(a[1]["points"]) == 4
    call(session, "font.undo", fontId=bold)
    assert any(i["glyph"] == "A" for i in call(session, "family.checkCompatibility", familyId=fam["id"])["masters"][0]["issues"])


def test_copy_glyph(session, avfont, tmp_path):
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    bold = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700},
                path=str(tmp_path / "B.sfd"))["font"]["id"]
    call(session, "glyph.setOutline", fontId=avfont, name="A", contours=[square(0, 0, 100), square(300, 0, 100)], width=480)
    call(session, "glyph.create", fontId=avfont, name="B", unicode=0x42)
    call(session, "glyph.setOutline", fontId=avfont, name="B", contours=[square(0, 0, 50)], width=300)
    assert call(session, "family.copyGlyph", familyId=fam["id"], fromFontId=avfont, glyph="A")["copiedTo"] == ["Bold"]
    bf = session.get(bold).font
    assert len(outline(bf["A"])) == 2 and round(bf["A"].width) == 480
    call(session, "family.copyGlyph", familyId=fam["id"], fromFontId=avfont, glyph="B")
    assert "B" in bf and bf["B"].unicode == 0x42
    call(session, "font.undo", fontId=bold)
    assert "B" not in bf
    call(session, "font.undo", fontId=bold)
    assert round(bf["A"].width) == 520
