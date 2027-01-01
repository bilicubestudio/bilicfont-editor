"""Hints menu: AutoHint, AutoInstr, clearing them, and the PostScript Private dictionary, all undoable."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401

H = [square(50, 0, 130, 700), square(370, 0, 450, 700), square(130, 320, 370, 400)]


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48, 0x49, 0x20])
    call(session, "glyph.setOutline", fontId=fid, name="H", contours=H)
    call(session, "glyph.setOutline", fontId=fid, name="I", contours=[square(200, 0, 280, 700)])
    call(session, "glyph.pathOp", fontId=fid, name="H", op="removeOverlap")
    return fid


def hints(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)["hints"]


def test_autohint_all_and_undo(session, font):
    r = call(session, "hints.auto", fontId=font)
    assert r["glyphs"] == 2 and r["hinted"] == 2  # the empty space glyph is left out
    h = hints(session, font, "H")
    assert [50, 80] in h["v"] and [370, 80] in h["v"]
    assert any(start == 320 and width == 80 for start, width in h["h"])
    call(session, "font.undo", fontId=font)
    assert hints(session, font, "H") == {"h": [], "v": [], "d": [], "manual": False, "instructions": 0}
    call(session, "font.redo", fontId=font)
    assert hints(session, font, "H")["v"]


def test_clear_hints_on_chosen_glyphs(session, font):
    call(session, "hints.auto", fontId=font)
    r = call(session, "hints.clear", fontId=font, names=["I"])
    assert r["changed"] == ["I"]
    assert hints(session, font, "I")["v"] == [] and hints(session, font, "H")["v"]
    call(session, "font.undo", fontId=font)
    assert hints(session, font, "I")["v"]


def test_autoinstruct_needs_truetype_outlines(session, font):
    with pytest.raises(EngineError) as e:
        call(session, "hints.autoInstruct", fontId=font)
    assert e.value.code == "not_truetype"


def test_autoinstruct_and_clear_on_quadratic_font(session, font):
    session.get(font).font.is_quadratic = True  # as a font opened from a .ttf is
    r = call(session, "hints.autoInstruct", fontId=font, names=["H"])
    assert r["instructed"] == 1 and hints(session, font, "H")["instructions"] > 0
    call(session, "hints.clearInstructions", fontId=font, names=["H"])
    assert hints(session, font, "H")["instructions"] == 0
    call(session, "font.undo", fontId=font)
    assert hints(session, font, "H")["instructions"] > 0


def test_private_dictionary(session, font):
    p = call(session, "hints.private", fontId=font)["private"]
    assert p["BlueValues"] == [] and p["BlueScale"] is None
    r = call(session, "hints.setPrivate", fontId=font,
             values={"BlueValues": [-12, 0, 700, 712], "StdVW": [80], "StdHW": [80], "BlueScale": 0.05})
    assert r["private"]["BlueValues"] == [-12, 0, 700, 712] and r["private"]["StdVW"] == [80]
    call(session, "hints.setPrivate", fontId=font, values={"StdHW": []})
    assert call(session, "hints.private", fontId=font)["private"]["StdHW"] == []
    call(session, "font.undo", fontId=font)
    assert call(session, "hints.private", fontId=font)["private"]["StdHW"] == [80]
    call(session, "font.undo", fontId=font)
    p = call(session, "hints.private", fontId=font)["private"]
    assert p["BlueValues"] == [] and p["BlueScale"] == pytest.approx(0.039625)


@pytest.mark.parametrize("values", [
    {"BlueValues": [0, 10, 700]},          # not pairs
    {"BlueValues": [10, 0]},               # bottom above top
    {"StdVW": [0]},                        # stem width must be positive
    {"BlueScale": -1},
    {"ForceBold": 1},                      # not a key this command sets
])
def test_private_rejects_bad_values(session, font, values):
    with pytest.raises(EngineError) as e:
        call(session, "hints.setPrivate", fontId=font, values=values)
    assert e.value.code == "invalid_params"


def test_hints_survive_saving(session, font, tmp_path):
    call(session, "hints.auto", fontId=font)
    call(session, "hints.setPrivate", fontId=font, values={"BlueValues": [-12, 0, 700, 712]})
    path = str(tmp_path / "h.sfd")
    call(session, "font.save", fontId=font, path=path)
    fid2 = call(session, "font.open", path=path)["id"]
    assert hints(session, fid2, "H")["v"]
    assert call(session, "hints.private", fontId=fid2)["private"]["BlueValues"] == [-12, 0, 700, 712]


def test_guess_private_leaves_the_font_alone(session, font):
    g = call(session, "hints.guessPrivate", fontId=font)["guess"]
    assert set(g) == {"BlueValues", "OtherBlues", "StdHW", "StdVW", "StemSnapH", "StemSnapV"}
    assert 700 in g["BlueValues"]  # the tops of H and I
    assert call(session, "hints.private", fontId=font)["private"]["BlueValues"] == []
    assert not call(session, "font.history", fontId=font)["undoLabel"].startswith("Change hinting")
