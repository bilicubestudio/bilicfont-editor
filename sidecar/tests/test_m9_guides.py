"""M9: guidelines per glyph and per font (guides.set and the guides field of glyph data)."""

from __future__ import annotations

import os

import pytest

from bilic_engine.commands import REGISTRY, EngineError
from test_m8_path_ops import call, session  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65, 66])
    return fid


def guides(session, fid, name="A"):
    return call(session, "glyph.get", fontId=fid, name=name)["guides"]


def test_new_glyphs_have_no_guides(session, font):
    assert guides(session, font) == {"glyph": [], "font": []}


def test_glyph_guides_stay_with_their_glyph_and_are_saved(session, font, tmp_path):
    lines = [{"x": 120, "y": 0, "angle": 90}, {"x": 0, "y": 480, "angle": 0}]
    out = call(session, "guides.set", fontId=font, scope="glyph", name="A", guides=lines)
    assert out["guides"]["glyph"] == lines
    assert guides(session, font, "B")["glyph"] == []
    path = str(tmp_path / "g.sfd")
    call(session, "font.save", fontId=font, path=path)
    again = call(session, "font.open", path=path)["id"]
    assert guides(session, again)["glyph"] == lines


def test_font_guides_show_in_every_glyph_and_export_to_ufo(session, font, tmp_path):
    lines = [{"x": 0, "y": 300, "angle": 0}, {"x": 250, "y": 0, "angle": 90}]
    call(session, "guides.set", fontId=font, scope="font", name="A", guides=lines)
    assert guides(session, font, "B")["font"] == lines
    ufo = str(tmp_path / "g.ufo")
    call(session, "font.export", fontId=font, path=ufo)
    assert open(os.path.join(ufo, "fontinfo.plist"), encoding="utf-8").read().count("<key>guidelines</key>") == 1


def test_angled_guides_keep_their_line(session, font):
    call(session, "guides.set", fontId=font, scope="font", name="A", guides=[{"x": 100, "y": 100, "angle": 45}])
    [g] = guides(session, font)["font"]
    assert round(g["angle"]) % 180 == 45
    # The stored point may move along the line, but it stays on it.
    assert abs((g["y"] - 100) - (g["x"] - 100)) < 0.01


def test_guides_undo_and_reject_bad_input(session, font):
    call(session, "guides.set", fontId=font, scope="glyph", name="A", guides=[{"x": 5, "y": 0, "angle": 90}])
    out = call(session, "guides.set", fontId=font, scope="font", name="A", guides=[{"x": 0, "y": 9, "angle": 0}])
    assert out["history"]["undoLabel"] == "Font guides"
    call(session, "font.undo", fontId=font)
    assert guides(session, font) == {"glyph": [{"x": 5, "y": 0, "angle": 90}], "font": []}
    call(session, "font.undo", fontId=font)
    assert guides(session, font)["glyph"] == []
    for bad in ({"scope": "page", "guides": []}, {"scope": "glyph", "guides": [{"x": 1}]},
                {"scope": "glyph", "guides": [{"x": 1, "y": 2, "angle": "up"}]}):
        with pytest.raises(EngineError):
            call(session, "guides.set", fontId=font, name="A", **bad)
