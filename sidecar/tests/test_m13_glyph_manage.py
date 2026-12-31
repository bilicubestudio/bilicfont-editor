"""M13: managing glyphs: create with any name, rename, set the Unicode value, duplicate and delete."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x301])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[square(0, 0, 100, 700)])
    call(session, "glyph.setWidth", fontId=fid, name="A", width=600)
    return fid


def names(session, fid):
    return [g["name"] for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]]


def glyph(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)


def undo(session, fid):
    return call(session, "font.undo", fontId=fid)


def redo(session, fid):
    return call(session, "font.redo", fontId=fid)


def test_create_named_glyph(session, font):
    r = call(session, "glyph.create", fontId=font, name="a.alt")
    assert r["name"] == "a.alt" and "a.alt" in names(session, font)
    assert glyph(session, font, "a.alt")["unicode"] is None
    call(session, "glyph.create", fontId=font, name="f_i", unicode=0xFB01)
    assert glyph(session, font, "f_i")["unicode"] == 0xFB01
    undo(session, font)
    assert "f_i" not in names(session, font)
    redo(session, font)
    assert "f_i" in names(session, font)


@pytest.mark.parametrize("bad", ["", "1abc", "a b", "é", "a/b", "x" * 64])
def test_create_rejects_bad_names(session, font, bad):
    with pytest.raises(EngineError) as e:
        call(session, "glyph.create", fontId=font, name=bad)
    assert e.value.code == "invalid_glyph_name"


def test_create_rejects_taken_name_and_unicode(session, font):
    with pytest.raises(EngineError) as e:
        call(session, "glyph.create", fontId=font, name="A")
    assert e.value.code == "glyph_exists"
    with pytest.raises(EngineError) as e:
        call(session, "glyph.create", fontId=font, name="A.alt", unicode=0x41)
    assert e.value.code == "unicode_in_use" and e.value.data["glyph"] == "A"


def test_rename_follows_components_and_kerning(session, font):
    call(session, "glyph.create", fontId=font, name="Aacute", unicode=0xC1)
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    call(session, "kerning.set", fontId=font, left="A", right="B", value=-40)
    r = call(session, "glyph.rename", fontId=font, name="A", newName="A.ss01")
    assert r["name"] == "A.ss01"
    assert "A" not in names(session, font) and "A.ss01" in names(session, font)
    assert glyph(session, font, "A.ss01")["unicode"] == 0x41  # the Unicode value stays with the glyph
    assert [c["glyph"] for c in glyph(session, font, "Aacute")["components"]] == ["A.ss01"]
    assert [(p["left"], p["right"], p["value"]) for p in call(session, "font.kerning", fontId=font)["pairs"]] == [
        ("A.ss01", "B", -40)]
    undo(session, font)
    assert "A" in names(session, font) and "A.ss01" not in names(session, font)
    assert [c["glyph"] for c in glyph(session, font, "Aacute")["components"]] == ["A"]
    redo(session, font)
    assert "A.ss01" in names(session, font)


def test_rename_errors(session, font):
    with pytest.raises(EngineError) as e:
        call(session, "glyph.rename", fontId=font, name="A", newName="B")
    assert e.value.code == "glyph_exists"
    with pytest.raises(EngineError) as e:
        call(session, "glyph.rename", fontId=font, name="A", newName="no good")
    assert e.value.code == "invalid_glyph_name"
    with pytest.raises(EngineError) as e:
        call(session, "glyph.rename", fontId=font, name="missing", newName="x")
    assert e.value.code == "unknown_glyph"
    assert call(session, "glyph.rename", fontId=font, name="A", newName="A")["changed"] is False


def test_set_unicode(session, font):
    call(session, "glyph.create", fontId=font, name="A.alt")
    with pytest.raises(EngineError) as e:
        call(session, "glyph.setUnicode", fontId=font, name="A.alt", unicode=0x41)
    assert e.value.code == "unicode_in_use" and e.value.data["glyph"] == "A"
    # Taking it over moves the value: the other glyph is left without one.
    call(session, "glyph.setUnicode", fontId=font, name="A.alt", unicode=0x41, takeOver=True)
    assert glyph(session, font, "A.alt")["unicode"] == 0x41
    assert glyph(session, font, "A")["unicode"] is None
    undo(session, font)
    assert glyph(session, font, "A")["unicode"] == 0x41 and glyph(session, font, "A.alt")["unicode"] is None
    call(session, "glyph.setUnicode", fontId=font, name="A", unicode=None)
    assert glyph(session, font, "A")["unicode"] is None
    with pytest.raises(EngineError) as e:
        call(session, "glyph.setUnicode", fontId=font, name="A", unicode=0x110000)
    assert e.value.code == "invalid_params"


def test_duplicate(session, font):
    r = call(session, "glyph.duplicate", fontId=font, name="A")
    assert r["name"] == "A.001"
    copy = glyph(session, font, "A.001")
    assert copy["unicode"] is None and copy["width"] == 600 and len(copy["contours"]) == 1
    assert call(session, "glyph.duplicate", fontId=font, name="A")["name"] == "A.002"
    assert call(session, "glyph.duplicate", fontId=font, name="A", newName="A.ss01")["name"] == "A.ss01"
    undo(session, font)
    assert "A.ss01" not in names(session, font)


def test_delete_and_undo_restores_everything(session, font):
    call(session, "kerning.set", fontId=font, left="A", right="B", value=-40)
    call(session, "kerning.set", fontId=font, left="B", right="A", value=-30)
    call(session, "glyph.setAnchors", fontId=font, name="A", anchors=[{"name": "top", "type": "base", "x": 50, "y": 720}])
    r = call(session, "glyph.delete", fontId=font, names=["A"])
    assert r["deleted"] == ["A"] and "A" not in names(session, font)
    assert call(session, "font.kerning", fontId=font)["pairs"] == []
    undo(session, font)
    a = glyph(session, font, "A")
    assert a["unicode"] == 0x41 and a["width"] == 600 and len(a["contours"]) == 1
    assert [x["name"] for x in a["anchors"]] == ["top"]
    pairs = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=font)["pairs"]}
    assert pairs == {("A", "B"): -40, ("B", "A"): -30}
    redo(session, font)
    assert "A" not in names(session, font)


def test_delete_glyph_used_as_component(session, font):
    call(session, "glyph.create", fontId=font, name="Aacute", unicode=0xC1)
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    with pytest.raises(EngineError) as e:
        call(session, "glyph.delete", fontId=font, names=["A"])
    assert e.value.code == "glyph_in_use" and e.value.data["usedBy"] == {"A": ["Aacute"]}
    assert "A" in names(session, font)
    # Deleting both at once is fine: nothing is left pointing at A.
    call(session, "glyph.delete", fontId=font, names=["A", "Aacute"])
    assert "A" not in names(session, font) and "Aacute" not in names(session, font)
    undo(session, font)
    assert [c["glyph"] for c in glyph(session, font, "Aacute")["components"]] == ["A"]
    # Decompose, then delete: Aacute keeps the outline as its own contours.
    call(session, "glyph.delete", fontId=font, names=["A"], decompose=True)
    left = glyph(session, font, "Aacute")
    assert left["components"] == [] and len(left["contours"]) == 1
    undo(session, font)
    assert [c["glyph"] for c in glyph(session, font, "Aacute")["components"]] == ["A"]
    assert glyph(session, font, "Aacute")["contours"] == []


def test_delete_unknown_glyph(session, font):
    with pytest.raises(EngineError) as e:
        call(session, "glyph.delete", fontId=font, names=["nope"])
    assert e.value.code == "unknown_glyph"


# -- M13.2: acting on several glyphs -------------------------------------------------

def cells(session, fid):
    return {g["name"]: g for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]}


def test_mark_colors(session, font):
    r = call(session, "glyph.setColor", fontId=font, names=["A", "B"], color="#E05050")
    assert r["changed"] == ["A", "B"]
    assert cells(session, font)["A"]["color"] == "#e05050" and cells(session, font)["B"]["color"] == "#e05050"
    assert [g["color"] for g in cells(session, font).values() if g["unicode"] == 0x301] == [None]
    call(session, "glyph.setColor", fontId=font, names=["A"])  # no colour clears it
    assert cells(session, font)["A"]["color"] is None
    undo(session, font)
    assert cells(session, font)["A"]["color"] == "#e05050"
    undo(session, font)
    assert cells(session, font)["B"]["color"] is None
    with pytest.raises(EngineError) as e:
        call(session, "glyph.setColor", fontId=font, names=["A"], color="red")
    assert e.value.code == "invalid_params"


def test_duplicate_several_in_one_step(session, font):
    r = call(session, "glyph.duplicate", fontId=font, names=["A", "B"])
    assert r["names"] == ["A.001", "B.001"]
    undo(session, font)
    assert "A.001" not in names(session, font) and "B.001" not in names(session, font)


def test_paste_outline_into_several_glyphs(session, font):
    call(session, "glyph.create", fontId=font, name="Aacute", unicode=0xC1)
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    shape = [square(0, 0, 50, 50), square(100, 0, 150, 50)]
    r = call(session, "glyph.pasteOutline", fontId=font, names=["B", "Aacute"], contours=shape)
    assert r["names"] == ["B", "Aacute"]
    for n in ("B", "Aacute"):
        g = glyph(session, font, n)
        assert len(g["contours"]) == 2 and g["components"] == []
    undo(session, font)
    assert glyph(session, font, "B")["contours"] == []
    assert [c["glyph"] for c in glyph(session, font, "Aacute")["components"]] == ["A"]
    # Adding keeps what is there.
    call(session, "glyph.pasteOutline", fontId=font, names=["A"], contours=[square(200, 0, 250, 50)], replace=False)
    assert len(glyph(session, font, "A")["contours"]) == 2
