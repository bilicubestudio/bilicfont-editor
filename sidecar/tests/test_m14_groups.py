"""M14.3: kerning groups as a FontForge kerning class, exceptions, and group suggestions."""

from __future__ import annotations

import pytest

from test_m3_commands import TRIANGLE, avfont, call, session  # noqa: F401


def test_groups_values_exceptions_and_undo(session, avfont):
    font = session.get(avfont).font
    call(session, "font.addGlyphs", fontId=avfont, unicodes=[ord(c) for c in "OC"])
    for name in "OC":
        call(session, "glyph.setOutline", fontId=avfont, name=name, contours=TRIANGLE, width=520)
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-80)  # a plain pair first
    call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["A"]}, {"glyphs": ["T"]}])
    g = call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["O", "C"]}, {"glyphs": ["V"]}])
    assert [x["name"] for x in g["left"]] == ["@A", "@T"] and g["right"][0]["glyphs"] == ["O", "C"]
    # The group subtable comes after the pair subtable, so glyph pairs stay exceptions.
    subs = [s for lk in font.gpos_lookups for s in font.getLookupSubtables(lk)]
    assert subs.index(g["subtable"]) > 0
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@O", value=-60)
    call(session, "kerning.setGroupPair", fontId=avfont, left="@A", right="@V", value=-40)
    pv = call(session, "font.preview", fontId=avfont, text="TOTCAV")["lines"][0]["glyphs"]
    assert [x["kern"] for x in pv] == [0, -60, 0, -60, 0, -80]  # A V keeps its exception
    assert [x["kernSource"] for x in pv][1:] == ["group", None, "group", None, "pair"]
    av = next(p for p in call(session, "font.kerning", fontId=avfont)["pairs"] if p["left"] == "A")
    assert av["exception"] is True
    # The Metrics view edit: group when there is no exception, the pair when there is one.
    r = call(session, "kerning.setAt", fontId=avfont, left="T", right="C", value=-70)
    assert r["target"] == "group"
    assert call(session, "font.preview", fontId=avfont, text="TO")["lines"][0]["glyphs"][1]["kern"] == -70
    r = call(session, "kerning.setAt", fontId=avfont, left="A", right="V", value=-90)
    assert r["target"] == "pair" and r["value"] == -90
    r = call(session, "kerning.setAt", fontId=avfont, left="T", right="O", value=-20, exception=True)
    assert r["target"] == "pair"
    pv = call(session, "font.preview", fontId=avfont, text="TOTC")["lines"][0]["glyphs"]
    assert [x["kern"] for x in pv] == [0, -20, 0, -70]
    # A glyph with a group writes one pair per glyph of the group, in one undo step.
    call(session, "kerning.setGroupPair", fontId=avfont, left="V", right="@O", value=-30)
    pairs = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert pairs[("V", "O")] == -30 and pairs[("V", "C")] == -30
    call(session, "font.undo", fontId=avfont)
    pairs = {(p["left"], p["right"]) for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert ("V", "O") not in pairs and ("V", "C") not in pairs


def test_regrouping_keeps_values_and_survives_save(session, avfont, tmp_path):
    call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["T"]}])
    call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["A", "V"]}])
    call(session, "kerning.setGroupPair", fontId=avfont, left="@T", right="@A", value=-50)
    # Same first glyph keeps the value; a group with a new first glyph but the same glyphs keeps it too.
    g = call(session, "kerning.setGroups", fontId=avfont, side="right", groups=[{"glyphs": ["V", "A"]}])
    assert g["pairs"] == [{"left": "@T", "right": "@V", "value": -50}]
    call(session, "font.undo", fontId=avfont)
    assert call(session, "kerning.groups", fontId=avfont)["right"][0]["name"] == "@A"
    with pytest.raises(Exception):
        call(session, "kerning.setGroups", fontId=avfont, side="left", groups=[{"glyphs": ["T"]}, {"glyphs": ["T"]}])
    path = str(tmp_path / "g.sfd")
    call(session, "font.save", fontId=avfont, path=path)
    fid = call(session, "font.open", path=path)["id"]
    again = call(session, "kerning.groups", fontId=fid)
    assert again["pairs"] == [{"left": "@T", "right": "@A", "value": -50}]


def test_suggestions_from_shape_and_accents():
    from bilic_engine.commands import REGISTRY, Session

    s = Session()
    try:
        c = lambda name, **p: REGISTRY.call(s, name, p)  # noqa: E731
        fid = c("font.new", familyName="Kit")["id"]
        s.get(fid).font.em = 1000
        c("designkit.start", fontId=fid)
        font = s.get(fid).font
        if "Aacute" not in font:
            c("font.addGlyphs", fontId=fid, unicodes=[0xC1])
            c("glyph.buildComposites", fontId=fid, names=["Aacute"])
        left = c("kerning.suggestGroups", fontId=fid, side="left")["groups"]
        by_key = {g["name"]: g["glyphs"] for g in left}
        n = next((g["glyphs"] for g in left if "n" in g["glyphs"]), None)
        assert n is not None and {"h", "m", "r"} & set(n)  # straight left stems group together
        assert "o" not in n
        assert any("Aacute" in g and "A" in g for g in by_key.values())
        assert not c("kerning.groups", fontId=fid)["left"]  # suggestions change nothing
    finally:
        s.close_all()
