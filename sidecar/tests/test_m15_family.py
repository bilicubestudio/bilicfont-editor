"""M15.1: families of masters kept as .designspace, a new master copied from an open font."""

from __future__ import annotations

import os

import pytest

from bilic_engine.commands import REGISTRY, EngineError, Session
from test_m3_commands import avfont, call, session  # noqa: F401

WGHT = [{"tag": "wght", "minimum": 300, "default": 400, "maximum": 700}]


def test_family_masters_and_designspace(session, avfont, tmp_path):
    regular = str(tmp_path / "Spacing-Regular.sfd")
    call(session, "font.save", fontId=avfont, path=regular)
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    assert fam["axes"][0]["name"] == "Weight" and fam["masters"][0]["name"] == "Regular"
    assert fam["masters"][0]["isDefault"] and fam["defaultFontId"] == avfont
    assert call(session, "family.ofFont", fontId=avfont)["id"] == fam["id"]
    bold_path = str(tmp_path / "Spacing-Bold.sfd")
    r = call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold", location={"Weight": 700}, path=bold_path)
    bold = r["font"]["id"]
    assert bold != avfont and os.path.exists(bold_path)
    bf = session.get(bold).font
    assert bf.fontname == "Spacing-Bold" and bf.os2_weight == 700 and "A" in bf
    # The copy is its own font: changing it leaves the source alone, and the source still saves to its own file.
    call(session, "glyph.setWidth", fontId=bold, name="A", width=600)
    assert round(session.get(avfont).font["A"].width) == 520
    call(session, "font.save", fontId=avfont)
    assert session.get(avfont).save_path == regular
    with pytest.raises(EngineError, match="already"):
        call(session, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="X", location={"Weight": 700}, path=str(tmp_path / "x.sfd"))
    with pytest.raises(EngineError, match="outside"):
        call(session, "family.update", familyId=fam["id"], masters=[{"fontId": bold, "location": {"Weight": 900}}])
    call(session, "family.update", familyId=fam["id"], instances=[{"name": "Medium", "location": {"Weight": 500}}])
    ds = str(tmp_path / "Spacing.designspace")
    call(session, "family.save", familyId=fam["id"], path=ds)
    assert not session.get(bold).dirty  # masters are saved with the family
    text = open(ds, encoding="utf-8").read()
    assert 'filename="Spacing-Bold.sfd"' in text and 'tag="wght"' in text and 'stylename="Medium"' in text

    # A new session opens the family and its masters from the .designspace file (FontForge is shared, so close ours).
    for fid in (avfont, bold):
        call(session, "font.close", fontId=fid, force=True)
    s2 = Session()
    try:
        got = REGISTRY.call(s2, "family.open", {"path": ds})
        assert len(got["fonts"]) == 2
        assert [(m["name"], m["location"]["Weight"], m["isDefault"]) for m in got["masters"]] == [("Regular", 400.0, True), ("Bold", 700.0, False)]
        assert got["instances"] == [{"name": "Medium", "location": {"Weight": 500.0}}]
        assert round(s2.get(got["masters"][1]["fontId"]).font["A"].width) == 600
        assert REGISTRY.call(s2, "family.open", {"path": ds})["alreadyOpen"]
    finally:
        s2.close_all()


def test_link_remove_and_rules(session, avfont):
    other = call(session, "font.new", familyName="Spacing")["id"]
    fam = call(session, "family.create", fontId=avfont, axes=WGHT)
    with pytest.raises(EngineError, match="axis"):
        call(session, "family.create", fontId=other, axes=[{"tag": "wg", "minimum": 1, "default": 1, "maximum": 2}])
    fam = call(session, "family.linkMaster", familyId=fam["id"], fontId=other, location={"Weight": 300})
    assert fam["masters"][1]["name"] == "Light"
    with pytest.raises(EngineError, match="default master stays"):
        call(session, "family.removeMaster", familyId=fam["id"], fontId=avfont)
    with pytest.raises(EngineError, match="needs_path|save master"):
        call(session, "family.save", familyId=fam["id"], path="C:/nowhere/x.designspace")
    fam = call(session, "family.removeMaster", familyId=fam["id"], fontId=other)
    assert len(fam["masters"]) == 1 and call(session, "family.ofFont", fontId=other) is None
