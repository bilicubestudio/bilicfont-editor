"""M17.3: Revert to saved, Revert glyph, and names on points and contours."""

from __future__ import annotations

import pytest

from bilic_engine.commands.registry import EngineError
from test_m8_path_ops import call, session  # noqa: F401

SQUARE = [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 300, "type": "line"},
          {"x": 300, "y": 300, "type": "line"}, {"x": 300, "y": 0, "type": "line"}]


def _saved_font(session, tmp_path, ext=".sfd"):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65, 66])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[{"closed": True, "points": SQUARE}])
    call(session, "font.save", fontId=fid, path=str(tmp_path / f"T{ext}"))
    return fid


def _a(session, fid, name="A"):
    return call(session, "glyph.get", fontId=fid, name=name)


@pytest.mark.parametrize("ext", [".sfd", ".bfp"])
def test_revert_to_saved_is_one_undo_step(session, tmp_path, ext):
    fid = _saved_font(session, tmp_path, ext)
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[])
    call(session, "glyph.setWidth", fontId=fid, name="B", width=123)
    call(session, "glyph.create", fontId=fid, name="new")
    out = call(session, "font.revert", fontId=fid)
    assert out["history"]["undoLabel"] == "Revert to saved"
    assert len(_a(session, fid)["contours"]) == 1 and _a(session, fid, "B")["width"] != 123
    names = {g["name"] for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]}
    assert "new" not in names
    assert not call(session, "font.list")[-1]["dirty"]
    # Undo brings every change back; the reverted font can be edited and saved again.
    call(session, "font.undo", fontId=fid)
    assert _a(session, fid)["contours"] == [] and _a(session, fid, "B")["width"] == 123
    call(session, "font.redo", fontId=fid)
    call(session, "glyph.setWidth", fontId=fid, name="B", width=456)
    call(session, "font.save", fontId=fid, path=str(tmp_path / f"T{ext}"))
    call(session, "font.revert", fontId=fid)
    assert _a(session, fid, "B")["width"] == 456


def test_revert_needs_a_saved_file(session):
    fid = call(session, "font.new")["id"]
    with pytest.raises(EngineError, match="never been saved"):
        call(session, "font.revert", fontId=fid)


def test_revert_glyph_puts_back_the_saved_glyph_only(session, tmp_path):
    fid = _saved_font(session, tmp_path)
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[])
    call(session, "glyph.setWidth", fontId=fid, name="A", width=50)
    call(session, "glyph.setWidth", fontId=fid, name="B", width=77)
    call(session, "glyph.create", fontId=fid, name="new")
    out = call(session, "glyph.revert", fontId=fid, names=["A", "new"])
    assert out["reverted"] == ["A"] and out["skipped"] == ["new"]
    a = _a(session, fid)
    assert len(a["contours"]) == 1 and a["width"] != 50
    assert _a(session, fid, "B")["width"] == 77  # other glyphs keep their changes
    assert out["history"]["undoLabel"] == "Revert A"
    call(session, "font.undo", fontId=fid)
    assert _a(session, fid)["contours"] == [] and _a(session, fid)["width"] == 50
    with pytest.raises(EngineError, match="none of these glyphs"):
        call(session, "glyph.revert", fontId=fid, names=["new"])


def test_points_and_contours_keep_their_names(session, tmp_path):
    fid = _saved_font(session, tmp_path)
    pts = [dict(p) for p in SQUARE]
    pts[1]["name"] = "top"
    pts[2].update(name="corner", w=30, cornerJoin=True)
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[{"closed": True, "name": "bowl", "points": pts}])
    c = _a(session, fid)["contours"][0]
    assert c["name"] == "bowl"
    assert [p.get("name") for p in c["points"]] == [None, "top", "corner", None]
    assert c["points"][2]["w"] == 30 and c["points"][2]["cornerJoin"] is True
    # Names survive saving and opening again.
    call(session, "font.save", fontId=fid, path=str(tmp_path / "N.sfd"))
    again = call(session, "font.open", path=str(tmp_path / "N.sfd"))
    assert _a(session, again["id"])["contours"][0]["name"] == "bowl"


@pytest.mark.parametrize("bad", ["two words", 'quo"te', "sk", "w:5", "x" * 64])
def test_bad_point_names_are_refused(session, bad):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    pts = [dict(p) for p in SQUARE]
    pts[0]["name"] = bad
    with pytest.raises(EngineError):
        call(session, "glyph.setOutline", fontId=fid, name="A", contours=[{"closed": True, "points": pts}])
