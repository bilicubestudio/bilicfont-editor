"""M17.6: mass rename, namelists and Detach Unicode."""

from __future__ import annotations

import pytest

from bilic_engine.commands.registry import EngineError
from test_m17_find_replace import _font, rect
from test_m8_path_ops import call, session  # noqa: F401


def _names(session, fid):
    return {g["name"]: g["unicode"] for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]}


def _refs(session, fid, name):
    return [c["glyph"] for c in call(session, "glyph.get", fontId=fid, name=name)["components"]]


def _setup(session):
    fid = _font(session, {"a": [rect(0, 0, 100, 100)], "b": [rect(0, 0, 50, 50)]})
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0xE1])  # aacute, built or empty
    call(session, "glyph.create", fontId=fid, name="aaa")
    call(session, "glyph.addComponent", fontId=fid, name="aaa", glyph="a", x=0, y=0)
    call(session, "kerning.set", fontId=fid, left="a", right="b", value=-40)
    return fid


def test_mass_rename_suffix_follows_components_kerning_and_undo(session):
    fid = _setup(session)
    res = call(session, "glyph.massRename", fontId=fid, names=["a", "b"], suffix=".sc")
    assert {r["to"] for r in res["renamed"]} == {"a.sc", "b.sc"}
    names = _names(session, fid)
    assert "a" not in names and names["a.sc"] == ord("a")
    assert _refs(session, fid, "aaa") == ["a.sc"]
    pairs = call(session, "font.kerning", fontId=fid)["pairs"]
    assert any(p["left"] == "a.sc" and p["right"] == "b.sc" for p in pairs)
    call(session, "font.undo", fontId=fid)
    assert "a" in _names(session, fid) and _refs(session, fid, "aaa") == ["a"]
    call(session, "font.redo", fontId=fid)
    assert "a.sc" in _names(session, fid)


def test_mass_rename_find_replace_prefix_detach(session):
    fid = _setup(session)
    call(session, "glyph.massRename", fontId=fid, names=["aaa"], find="aa", replace="x", prefix="p_")
    assert "p_xa" in _names(session, fid)
    res = call(session, "glyph.massRename", fontId=fid, names=["b"], suffix=".alt", detach=True)
    assert res["detached"] == ["b.alt"] and _names(session, fid)["b.alt"] is None
    call(session, "font.undo", fontId=fid)
    assert _names(session, fid)["b"] == ord("b")


def test_mass_rename_refuses_clashes_and_bad_names(session):
    fid = _setup(session)
    with pytest.raises(EngineError):  # aaa exists and keeps its name
        call(session, "glyph.massRename", fontId=fid, names=["a"], suffix="aa")
    with pytest.raises(EngineError):  # both would be called x
        call(session, "glyph.massRename", fontId=fid, names=["a", "aaa"], prefix="x", find="a", replace="")
    with pytest.raises(EngineError):
        call(session, "glyph.massRename", fontId=fid, names=["a"], prefix="1")
    with pytest.raises(EngineError):
        call(session, "glyph.massRename", fontId=fid, names=["a"])
    assert "a" in _names(session, fid)


def test_swap_names(session):
    fid = _setup(session)
    call(session, "glyph.massRename", fontId=fid, names=["a"], suffix=".tmp")
    # a chain through the two-pass rename: aaa → a, a.tmp stays
    call(session, "glyph.massRename", fontId=fid, names=["aaa"], find="aaa", replace="a")
    names = _names(session, fid)
    assert "a" in names and names["a"] is None and _refs(session, fid, "a") == ["a.tmp"]


def test_namelist_uni_and_agl_with_followers(session):
    fid = _setup(session)
    call(session, "glyph.create", fontId=fid, name="a.ss01")
    call(session, "glyph.create", fontId=fid, name="a_b")
    call(session, "glyph.applyNamelist", fontId=fid, namelist="uni")
    names = _names(session, fid)
    assert {"uni0061", "uni0062", "uni00E1", "uni0061.ss01", "uni0061_uni0062", "aaa"} <= set(names)
    assert _refs(session, fid, "aaa") == ["uni0061"]
    call(session, "glyph.applyNamelist", fontId=fid, namelist="agl")
    names = _names(session, fid)
    assert {"a", "b", "aacute", "a.ss01", "a_b"} <= set(names)
    call(session, "font.undo", fontId=fid)
    assert "uni0061.ss01" in _names(session, fid)
    with pytest.raises(EngineError):
        call(session, "glyph.applyNamelist", fontId=fid, namelist="nope")


def test_namelist_only_selected(session):
    fid = _setup(session)
    call(session, "glyph.applyNamelist", fontId=fid, namelist="uni", names=["a"])
    names = _names(session, fid)
    assert "uni0061" in names and "b" in names


def test_detach_unicode(session):
    fid = _setup(session)
    res = call(session, "glyph.detachUnicode", fontId=fid, names=["a", "aaa"])
    assert res["detached"] == ["a"]  # aaa had none
    assert _names(session, fid)["a"] is None
    call(session, "font.undo", fontId=fid)
    assert _names(session, fid)["a"] == ord("a")


def test_rename_keeps_colour_layers_and_metrics_keys(session):
    fid = _setup(session)
    call(session, "color.addLayer", fontId=fid, glyph="a", copyOutline=True)
    call(session, "metrics.setKey", fontId=fid, glyph="b", side="left", key="=a+10")
    layer = call(session, "color.info", fontId=fid)["layers"]["a"][0]["glyph"]
    call(session, "glyph.massRename", fontId=fid, names=["a", layer], suffix=".sc")
    info = call(session, "color.info", fontId=fid)["layers"]
    assert "a" not in info and info["a.sc"][0]["glyph"] == layer + ".sc" and not info["a.sc"][0]["missing"]
    assert call(session, "metrics.keys", fontId=fid)["keys"]["b"]["left"] == "=a.sc+10"
    call(session, "font.undo", fontId=fid)
    assert call(session, "color.info", fontId=fid)["layers"]["a"][0]["glyph"] == layer
    assert call(session, "metrics.keys", fontId=fid)["keys"]["b"]["left"] == "=a+10"
    # a single rename does the same
    call(session, "glyph.rename", fontId=fid, name="b", newName="bee")
    call(session, "glyph.rename", fontId=fid, name="a", newName="ay")
    keys = call(session, "metrics.keys", fontId=fid)["keys"]
    assert keys["bee"]["left"] == "=ay+10"
