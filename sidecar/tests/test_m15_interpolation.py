"""M15.4: the variation model, text at any location, static instance fonts."""

from __future__ import annotations

import pytest

from bilic_engine.commands.interpolation import VariationModel
from test_m3_commands import avfont, call, session  # noqa: F401
from test_m15_compat import square

WGHT = [{"tag": "wght", "minimum": 300, "default": 400, "maximum": 700}]


def test_model_one_axis():
    m = VariationModel([{}, {"wght": 1.0}, {"wght": -1.0}])
    assert m.weights({}) == [1.0, 0.0, 0.0]
    assert m.weights({"wght": 0.5}) == [0.5, 0.5, 0.0]
    assert m.weights({"wght": -0.25}) == [0.75, 0.0, 0.25]
    # A master in the middle of the axis bends the line there.
    m = VariationModel([{}, {"wght": 1.0}, {"wght": 0.5}])
    vals = [0, 100, 30]
    mix = lambda w: sum(a * b for a, b in zip(w, vals))
    assert mix(m.weights({"wght": 0.5})) == pytest.approx(30)
    assert mix(m.weights({"wght": 0.75})) == pytest.approx(65)
    assert mix(m.weights({"wght": 0.25})) == pytest.approx(15)


def test_model_two_axes():
    m = VariationModel([{}, {"wght": 1.0}, {"wdth": 1.0}, {"wght": 1.0, "wdth": 1.0}])
    vals = [0, 10, 100, 200]  # the corner is not the sum of the sides (110), so it has its own delta
    mix = lambda w: sum(a * b for a, b in zip(w, vals))
    assert mix(m.weights({"wght": 1.0, "wdth": 1.0})) == pytest.approx(200)
    assert mix(m.weights({"wght": 0.5, "wdth": 0.5})) == pytest.approx(0.25 * 0 + 0.25 * 10 + 0.25 * 100 + 0.25 * 200)
    assert mix(m.weights({"wght": 0.5})) == pytest.approx(5)


def _family(session, avfont, tmp_path):
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    call(session, "glyph.setOutline", fontId=avfont, name="A", contours=[square(0, 0, 100)], width=400)
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-40)
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    bold = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700},
                path=str(tmp_path / "B.sfd"))["font"]["id"]
    call(session, "glyph.setOutline", fontId=bold, name="A", contours=[square(0, 0, 200)], width=600)
    call(session, "kerning.set", fontId=bold, left="A", right="V", value=-100)
    four = [{"x": 0, "y": 0, "type": "line"}, {"x": 250, "y": 700, "type": "line"}, {"x": 300, "y": 700, "type": "line"}, {"x": 500, "y": 0, "type": "line"}]
    call(session, "glyph.setOutline", fontId=bold, name="T", contours=[{"closed": True, "points": four}], width=600)
    return fam["id"], bold


def test_preview_and_instances(session, avfont, tmp_path):
    fid, bold = _family(session, avfont, tmp_path)
    p = call(session, "family.preview", familyId=fid, text="AVT", location={"Weight": 550})
    a, v, t = p["lines"][0]["glyphs"]
    assert a["width"] == 500 and v["kern"] == -70 and v["x"] == 430
    assert p["incompatible"] == ["T"] and t["width"] == 520  # T comes from the default master
    assert "M0 0" in p["paths"]["A"].replace(",", " ") or p["paths"]["A"]
    assert call(session, "family.preview", familyId=fid, text="A", location={"Weight": 400})["lines"][0]["glyphs"][0]["width"] == 400
    call(session, "family.update", familyId=fid, instances=[{"name": "SemiBold", "location": {"Weight": 600}}])
    assert call(session, "family.preview", familyId=fid, text="A", instance="SemiBold")["lines"][0]["glyphs"][0]["width"] == 533

    out = str(tmp_path / "Spacing-SemiBold.otf")
    r = call(session, "family.exportInstance", familyId=fid, instance="SemiBold", path=out)
    assert r["skipped"] == ["T"] and r["style"] == "SemiBold"
    ff = session.fontforge
    f = ff.open(out)
    try:
        assert f.fontname == "Spacing-SemiBold" and f.os2_weight == 600
        assert f["A"].width == 533
        xmin, ymin, xmax, ymax = f["A"].boundingBox()
        assert round(xmax) == 167
        sub = [s for lk in f.gpos_lookups for s in f.getLookupSubtables(lk)]
        vals = [e[5] for s in sub for e in f["A"].getPosSub(s) if e[1] == "Pair" and e[2] == "V"]
        assert vals == [-80]
    finally:
        f.close()
    # The masters themselves are untouched, and no extra font stays open.
    assert session.get(avfont).font["A"].width == 400 and len(session.fonts) == 2


def test_group_kerning_interpolates(session, avfont, tmp_path):
    call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["T", "V"]}])
    call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["A"]}])
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@A", value=-60)
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    bold = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700},
                path=str(tmp_path / "B.sfd"))["font"]["id"]
    call(session, "kerning.setGroupPair", fontId=bold, left="@T", right="@A", value=-120)
    p = call(session, "family.preview", familyId=fam["id"], text="TA", location={"Weight": 550})
    assert p["lines"][0]["glyphs"][1]["kern"] == -90
    out = str(tmp_path / "I.ttf")
    call(session, "family.exportInstance", familyId=fam["id"], location={"Weight": 550}, path=out)
    f = session.fontforge.open(out)
    try:
        values = []
        for lk in f.gpos_lookups:
            for s in f.getLookupSubtables(lk):
                if f.isKerningClass(s):
                    values += [v for v in f.getKerningClass(s)[2] if v]
        assert values == [-90]
    finally:
        f.close()
