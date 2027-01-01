"""Layer tools (M18.6): copy layer to layer, clear background, compare layers."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401

SQ = {"closed": True, "points": [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 100, "type": "line"},
                                 {"x": 100, "y": 100, "type": "line"}, {"x": 100, "y": 0, "type": "line"}]}
ARC = {"closed": True, "points": [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 50}, {"x": 50, "y": 100},
                                  {"x": 100, "y": 100, "type": "curve"}, {"x": 100, "y": 0, "type": "line"}]}


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x43])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[SQ])
    call(session, "glyph.setOutline", fontId=fid, name="B", contours=[ARC])
    return fid


def _layer(session, font, name, layer):
    return call(session, "glyph.get", fontId=font, name=name, layer=layer)["contours"]


def test_copy_layer_replace_add_and_undo(session, font):
    r = call(session, "glyphs.copyLayer", fontId=font, source="Fore", target="Back")
    assert r["changed"] == ["A", "B"]  # C has nothing to copy
    assert len(_layer(session, font, "A", "Back")) == 1
    call(session, "glyphs.copyLayer", fontId=font, source="Fore", target="Back", glyphs=["A"], mode="add")
    assert len(_layer(session, font, "A", "Back")) == 2
    call(session, "font.undo", fontId=font)
    call(session, "font.undo", fontId=font)
    assert _layer(session, font, "B", "Back") == []
    with pytest.raises(EngineError, match="different"):
        call(session, "glyphs.copyLayer", fontId=font, source="Fore", target="Fore")


def test_clear_background(session, font):
    call(session, "glyphs.copyLayer", fontId=font, source="Fore", target="Back")
    r = call(session, "glyphs.clearLayer", fontId=font, glyphs=["A"])
    assert r["changed"] == ["A"]
    assert _layer(session, font, "A", "Back") == [] and _layer(session, font, "B", "Back")
    assert len(_layer(session, font, "A", "Fore")) == 1


def test_compare_layers(session, font):
    call(session, "glyphs.copyLayer", fontId=font, source="Fore", target="Back")
    r = call(session, "glyphs.compareLayers", fontId=font, a="Fore", b="Back")
    assert r == {"differ": [], "same": 2, "compared": 2}
    moved = {**SQ, "points": [{**p, "x": p["x"] + (3 if i == 0 else 0)} for i, p in enumerate(SQ["points"])]}
    call(session, "glyph.setOutline", fontId=font, name="A", contours=[moved])
    call(session, "glyph.setOutline", fontId=font, name="C", contours=[SQ])
    r = call(session, "glyphs.compareLayers", fontId=font, a="Fore", b="Back")
    assert r["differ"] == [{"glyph": "A", "why": "points moved up to 3 units"}, {"glyph": "C", "why": "empty in Back"}]
    r = call(session, "glyphs.compareLayers", fontId=font, a="Fore", b="Back", tolerance=5)
    assert [d["glyph"] for d in r["differ"]] == ["C"]
