"""M15.5: variable font export, read back with fontTools and compared with the engine's interpolation."""

from __future__ import annotations

import pytest

pytest.importorskip("fontTools")

from fontTools.ttLib import TTFont  # noqa: E402
from fontTools.varLib.instancer import instantiateVariableFont  # noqa: E402

from test_m3_commands import avfont, call, session  # noqa: F401,E402
from test_m15_compat import ring, square  # noqa: E402

WGHT = [{"tag": "wght", "minimum": 400, "default": 400, "maximum": 700}]


def kern_value(font, left, right):
    """The kerning a shaper applies between two glyphs (first subtable that covers the pair)."""
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for st in lookup.SubTable:
            if st.Format == 1:
                if left in st.Coverage.glyphs:
                    ps = st.PairSet[st.Coverage.glyphs.index(left)]
                    for rec in ps.PairValueRecord:
                        if rec.SecondGlyph == right:
                            return getattr(rec.Value1, "XAdvance", 0) or 0
            elif st.Format == 2 and left in st.Coverage.glyphs:
                c1 = st.ClassDef1.classDefs.get(left, 0)
                c2 = st.ClassDef2.classDefs.get(right, 0)
                return getattr(st.Class1Record[c1].Class2Record[c2].Value1, "XAdvance", 0) or 0
    return 0


def _family(session, avfont, tmp_path):
    call(session, "font.addGlyphs", fontId=avfont, unicodes=[ord("O")])
    call(session, "glyph.setOutline", fontId=avfont, name="A", contours=[square(0, 0, 100)], width=400)
    outer = ring()
    inner = {"closed": True, "points": [dict(p, x=p["x"] * 0.5 + 50, y=p["y"] * 0.5 + 50) for p in ring()["points"]]}
    call(session, "glyph.setOutline", fontId=avfont, name="O", contours=[outer, inner], width=300)
    # the counter runs the other way, as a counter is drawn; the same way it would fill, as in Illustrator
    call(session, "glyph.pathOp", fontId=avfont, name="O", op="reverse", contours=[1])
    call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["T", "V"]}])
    call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["A"]}])
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@A", value=-60)
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-40)
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    bold = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700},
                path=str(tmp_path / "B.sfd"))["font"]["id"]
    call(session, "glyph.setOutline", fontId=bold, name="A", contours=[square(0, 0, 200)], width=600)
    thick = {"closed": True, "points": [dict(p, x=p["x"] * 0.3 + 70, y=p["y"] * 0.3 + 70) for p in ring()["points"]]}
    call(session, "glyph.setOutline", fontId=bold, name="O", contours=[ring(), thick], width=360)
    call(session, "kerning.setGroupPair", fontId=bold, left="@T", right="@A", value=-120)
    call(session, "kerning.set", fontId=bold, left="A", right="V", value=-100)
    four = [{"x": 0, "y": 0, "type": "line"}, {"x": 250, "y": 700, "type": "line"}, {"x": 300, "y": 700, "type": "line"}, {"x": 500, "y": 0, "type": "line"}]
    call(session, "glyph.setOutline", fontId=bold, name="V", contours=[{"closed": True, "points": four}], width=600)
    call(session, "family.update", familyId=fam["id"], instances=[{"name": "SemiBold", "location": {"Weight": 600}}])
    return fam["id"], bold


@pytest.mark.parametrize("ext", ["ttf", "woff2"])
def test_variable_font(session, avfont, tmp_path, ext):
    fid, _bold = _family(session, avfont, tmp_path)
    out = str(tmp_path / f"Spacing-VF.{ext}")
    r = call(session, "family.exportVariable", familyId=fid, path=out)
    assert r["static"] == ["V"] and r["axes"] == ["wght"]
    assert r["instances"] == ["Regular", "SemiBold", "Bold"]
    vf = TTFont(out)
    assert {"fvar", "gvar", "HVAR", "STAT", "GPOS"} <= set(vf.keys())
    axis = vf["fvar"].axes[0]
    assert (axis.axisTag, axis.minValue, axis.defaultValue, axis.maxValue) == ("wght", 400, 400, 700)
    assert len(vf["fvar"].instances) == 3
    # Each place on the axis matches the engine's interpolation: widths, outlines (bounds), kerning.
    for w, adv_a, adv_o, kern_ta, kern_av in [(400, 400, 300, -60, -40), (550, 500, 330, -90, -70), (700, 600, 360, -120, -100)]:
        inst = instantiateVariableFont(TTFont(out), {"wght": w})
        assert inst["hmtx"]["A"][0] == adv_a and inst["hmtx"]["O"][0] == adv_o
        a = inst["glyf"]["A"]
        a.recalcBounds(inst["glyf"])
        side = 100 + (adv_a - 400) // 2
        assert (a.xMin, a.yMin, a.xMax, a.yMax) == (0, 0, side, side)
        assert kern_value(inst, "T", "A") == kern_ta and kern_value(inst, "A", "V") == kern_av
        p = call(session, "family.preview", familyId=fid, text="AO", location={"Weight": w})
        assert [g["width"] for g in p["lines"][0]["glyphs"]] == [adv_a, adv_o]
    # O keeps matching point counts in both masters (one cu2qu pass for all), and its counter runs the other way.
    o = vf["glyf"]["O"]
    assert o.numberOfContours == 2
    coords, ends, _flags = o.getCoordinates(vf["glyf"])
    def area(pts):
        return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
    outer, inner = list(coords[: ends[0] + 1]), list(coords[ends[0] + 1:])
    assert area(outer) < 0 < area(inner)


def test_variable_needs_two_masters(session, avfont, tmp_path):
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    with pytest.raises(Exception, match="two masters"):
        call(session, "family.exportVariable", familyId=fam["id"], path=str(tmp_path / "x.ttf"))
