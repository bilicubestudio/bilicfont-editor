"""Background images: only a reference is saved with the glyph, found again relative to the font."""

from __future__ import annotations

import shutil

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session  # noqa: F401

PLACE = {"x": -20, "y": -200, "height": 1000, "opacity": 0.35, "threshold": 128}


def _font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def test_set_move_remove_and_undo(session, tmp_path):
    img = tmp_path / "a.png"
    img.write_bytes(b"\x89PNG fake")
    fid = _font(session)
    assert call(session, "glyph.get", fontId=fid, name="A")["background"] is None
    g = call(session, "glyph.setBackground", fontId=fid, name="A", background={"path": str(img), **PLACE})
    bg = g["background"]
    assert bg["file"] == str(img) and bg["height"] == 1000 and bg["opacity"] == 0.35
    g = call(session, "glyph.setBackground", fontId=fid, name="A", background={"path": str(img), **PLACE, "x": 30})
    assert g["background"]["x"] == 30
    call(session, "font.undo", fontId=fid)
    assert call(session, "glyph.get", fontId=fid, name="A")["background"]["x"] == -20
    g = call(session, "glyph.setBackground", fontId=fid, name="A", background=None)
    assert g["background"] is None
    with pytest.raises(EngineError):
        call(session, "glyph.setBackground", fontId=fid, name="A", background={"path": str(img), **PLACE, "height": 0})


def test_saved_with_the_font_and_found_after_moving_the_folder(session, tmp_path):
    work = tmp_path / "work"
    (work / "scans").mkdir(parents=True)
    (work / "scans" / "a.png").write_bytes(b"\x89PNG fake")
    fid = _font(session)
    call(session, "font.save", fontId=fid, path=str(work / "t.sfd"))
    call(session, "glyph.setBackground", fontId=fid, name="A",
         background={"path": str(work / "scans" / "a.png"), **PLACE})
    call(session, "font.save", fontId=fid)
    moved = tmp_path / "moved"
    shutil.move(str(work), str(moved))
    fid2 = call(session, "font.open", path=str(moved / "t.sfd"))["id"]
    bg = call(session, "glyph.get", fontId=fid2, name="A")["background"]
    assert bg["file"] == str(moved / "scans" / "a.png")
    assert bg["threshold"] == 128
    (moved / "scans" / "a.png").unlink()
    assert call(session, "glyph.get", fontId=fid2, name="A")["background"]["file"] is None  # missing: kept, not found
