"""Components and anchors: add, attach by anchor, move, decompose, undo."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401
from test_m10_shape_builder import rect


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65, 0xB4, 0xC1])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[rect(0, 0, 500, 700)])
    call(session, "glyph.setOutline", fontId=fid, name="acute", contours=[rect(0, 0, 100, 150)])
    return fid


def test_add_move_and_remove(session, font):
    g = call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    assert g["components"] == [{"glyph": "A", "transform": [1, 0, 0, 1, 0, 0]}]
    assert len(g["componentParts"]) == 1 and len(g["componentContours"]) == 1
    g = call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="acute", x=200, y=750)
    assert [c["glyph"] for c in g["components"]] == ["A", "acute"]  # order kept
    assert g["components"][1]["transform"][4:] == [200, 750]
    moved = [dict(c) for c in g["components"]]
    moved[1]["transform"] = [1, 0, 0, 1, 210, 760]
    g = call(session, "glyph.setComponents", fontId=font, name="Aacute", components=moved)
    assert g["components"][1]["transform"][4:] == [210, 760]
    g = call(session, "glyph.setComponents", fontId=font, name="Aacute", components=moved[:1])
    assert len(g["components"]) == 1
    call(session, "font.undo", fontId=font)
    assert len(call(session, "glyph.get", fontId=font, name="Aacute")["components"]) == 2


def test_attach_by_anchor(session, font):
    call(session, "glyph.setAnchors", fontId=font, name="A", anchors=[{"name": "top", "type": "base", "x": 250, "y": 720}])
    g = call(session, "glyph.setAnchors", fontId=font, name="acute", anchors=[{"name": "top", "type": "mark", "x": 50, "y": 0}])
    assert g["anchors"] == [{"name": "top", "type": "mark", "x": 50, "y": 0}]
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    g = call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="acute")
    assert g["attachedTo"] == "top"
    assert g["components"][1]["transform"][4:] == [200, 720]  # the mark anchor (50, 0) lands on (250, 720)


def test_decompose_and_undo(session, font):
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="acute", x=200, y=750)
    g = call(session, "glyph.decompose", fontId=font, name="Aacute", components=[1])
    assert [c["glyph"] for c in g["components"]] == ["A"]
    xs = [p["x"] for p in g["contours"][0]["points"]]
    assert min(xs) == 200 and max(xs) == 300
    g = call(session, "glyph.decompose", fontId=font, name="Aacute")
    assert g["components"] == [] and len(g["contours"]) == 2
    call(session, "font.undo", fontId=font)
    call(session, "font.undo", fontId=font)
    g = call(session, "glyph.get", fontId=font, name="Aacute")
    assert len(g["components"]) == 2 and g["contours"] == []


def test_refuses_cycles_and_bad_input(session, font):
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    with pytest.raises(EngineError):
        call(session, "glyph.addComponent", fontId=font, name="A", glyph="Aacute")  # A would contain itself
    with pytest.raises(EngineError):
        call(session, "glyph.addComponent", fontId=font, name="A", glyph="A")
    with pytest.raises(EngineError):
        call(session, "glyph.addComponent", fontId=font, name="A", glyph="nosuch")
    with pytest.raises(EngineError):
        call(session, "glyph.setAnchors", fontId=font, name="A", anchors=[{"name": "top", "type": "side", "x": 0, "y": 0}])
    with pytest.raises(EngineError):
        call(session, "glyph.decompose", fontId=font, name="A")


def test_saves_and_exports_with_anchors(session, font, tmp_path):
    call(session, "glyph.setAnchors", fontId=font, name="A", anchors=[{"name": "top", "type": "base", "x": 250, "y": 720}])
    call(session, "glyph.setAnchors", fontId=font, name="acute", anchors=[{"name": "top", "type": "mark", "x": 50, "y": 0}])
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="A")
    call(session, "glyph.addComponent", fontId=font, name="Aacute", glyph="acute")
    call(session, "font.save", fontId=font, path=str(tmp_path / "t.sfd"))
    fid = call(session, "font.open", path=str(tmp_path / "t.sfd"))["id"]
    g = call(session, "glyph.get", fontId=fid, name="Aacute")
    assert [c["glyph"] for c in g["components"]] == ["A", "acute"]
    assert call(session, "glyph.get", fontId=fid, name="A")["anchors"][0]["name"] == "top"


def test_image_read(session, tmp_path):
    p = tmp_path / "a.svg"
    p.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>')
    r = call(session, "image.read", path=str(p))
    assert r["dataUrl"].startswith("data:image/svg+xml;base64,") and r["name"] == "a.svg"
    (tmp_path / "x.txt").write_text("no")
    with pytest.raises(EngineError):
        call(session, "image.read", path=str(tmp_path / "x.txt"))
