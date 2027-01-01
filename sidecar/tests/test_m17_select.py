"""M17.5: Edit > Select in the glyph grid (glyph.select)."""

from __future__ import annotations

import pytest

from bilic_engine.commands.registry import EngineError
from test_m17_find_replace import _font, rect
from test_m8_path_ops import call, session  # noqa: F401


def _sel(session, fid, kind, value=None, within=None):
    args = {"fontId": fid, "kind": kind}
    if value is not None:
        args["value"] = value
    if within is not None:
        args["within"] = within
    return sorted(call(session, "glyph.select", **args)["glyphs"])  # font order is A B D C E: D is made first


def _setup(session):
    """A: outline, B: outline, C: only a component, D: outline and a component, E: empty."""
    fid = _font(session, {"A": [rect(0, 0, 100, 100)], "B": [rect(0, 0, 50, 50)], "D": [rect(0, 0, 10, 10)]})
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord("C"), ord("E")])
    call(session, "glyph.addComponent", fontId=fid, name="C", glyph="A", x=0, y=0)
    call(session, "glyph.addComponent", fontId=fid, name="D", glyph="B", x=0, y=0)
    return fid


def _only(names, among="ABCDE"):
    return [n for n in names if n in among]


def test_by_content(session):
    fid = _setup(session)
    assert _only(_sel(session, fid, "empty")) == ["E"]
    assert _only(_sel(session, fid, "components")) == ["C"]
    assert _only(_sel(session, fid, "outlines")) == ["A", "B"]
    assert _only(_sel(session, fid, "both")) == ["D"]
    assert _only(_sel(session, fid, "defined")) == ["A", "B", "C", "D"]
    assert _only(_sel(session, fid, "unhinted")) == ["A", "B", "D"]


def test_by_color(session):
    fid = _setup(session)
    call(session, "glyph.setColor", fontId=fid, names=["A", "C"], color="#e05a4f")
    call(session, "glyph.setColor", fontId=fid, names=["D"], color="#4f86d9")
    assert _sel(session, fid, "color", "#E05A4F") == ["A", "C"]
    assert _sel(session, fid, "color", "any") == ["A", "C", "D"]
    assert _only(_sel(session, fid, "color", "none")) == ["B", "E"]
    with pytest.raises(EngineError):
        _sel(session, fid, "color", "red")


def test_by_name_and_within(session):
    fid = _setup(session)
    call(session, "glyph.rename", fontId=fid, name="B", newName="A.alt")
    assert _sel(session, fid, "name", "A*") == ["A", "A.alt"]
    assert _sel(session, fid, "name", "?.alt, C") == ["A.alt", "C"]
    assert _sel(session, fid, "name", "[CD]") == ["C", "D"]
    assert _sel(session, fid, "name", "A*", within=["A.alt", "C", "gone"]) == ["A.alt"]
    with pytest.raises(EngineError):
        _sel(session, fid, "name", "  ")
    with pytest.raises(EngineError):
        _sel(session, fid, "shiny")


def test_changed_survives_autosave_but_not_save(session, tmp_path):
    fid = _setup(session)
    call(session, "font.save", fontId=fid, path=str(tmp_path / "f.sfd"))
    assert _sel(session, fid, "changed") == []
    call(session, "glyph.setOutline", fontId=fid, name="B", contours=[rect(0, 0, 70, 70)])
    assert _sel(session, fid, "changed") == ["B"]
    call(session, "recovery.save", fontId=fid, folder=str(tmp_path / "rec"), key="k")
    assert _sel(session, fid, "changed") == ["B"]
    call(session, "font.save", fontId=fid)
    assert _sel(session, fid, "changed") == []
