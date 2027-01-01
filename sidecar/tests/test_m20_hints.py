"""Manual hints (M20.1): stems set by hand, diagonal stems, clearing one direction, Don't autohint."""

from __future__ import annotations

import pytest
from fontTools.ttLib import TTFont

from bilic_engine.commands import EngineError
from test_m17_hints import font, hints  # noqa: F401
from test_m8_path_ops import call, session, square  # noqa: F401

V = [[0, 0], [80, 0], [330, 700], [250, 700]]  # a slanted stem for a diagonal hint


def test_set_hints_by_hand_and_undo(session, font):
    r = call(session, "hints.set", fontId=font, name="H", h=[[320, 80]], v=[[450, -80], [50, 80]])
    assert r["changed"] == ["H"]
    h = hints(session, font, "H")
    # a stem given from its far edge is stored from its near one; stems are kept in order
    assert h["h"] == [[320, 80]] and h["v"] == [[50, 80], [370, 80]] and h["manual"] is True
    call(session, "font.undo", fontId=font)
    h = hints(session, font, "H")
    assert h["h"] == [] and h["v"] == [] and h["manual"] is False


def test_ghost_hints_and_refusals(session, font):
    call(session, "hints.set", fontId=font, name="I", h=[[700, -20], [0, -21]])
    assert hints(session, font, "I")["h"] == [[0, -21], [700, -20]]
    for bad in ({"h": [[10, 0]]}, {"h": [[1, 2, 3]]}, {"v": "x"}, {"h": [[True, 20]]}, {}):
        with pytest.raises(EngineError) as e:
            call(session, "hints.set", fontId=font, name="I", **bad)
        assert e.value.code == "invalid_params"


def test_diagonal_hints(session, font):
    call(session, "font.addGlyphs", fontId=font, unicodes=[0x2F])
    call(session, "glyph.setOutline", fontId=font, name="slash",
         contours=[{"closed": True, "points": [{"x": x, "y": y, "type": "line"} for x, y in V]}])
    call(session, "hints.set", fontId=font, name="slash", d=[[0, 0, 80, 0, 250, 700]])
    d = hints(session, font, "slash")["d"]
    assert len(d) == 1 and d[0][4] > 0 and d[0][5] > 0  # the unit vector points up and right
    assert abs(d[0][4] ** 2 + d[0][5] ** 2 - 1) < 1e-3
    for bad in ([[0, 0, 80, 0, 0, 1]], [[0, 0, 250, 700, 250, 700]]):  # straight; both points on one edge
        with pytest.raises(EngineError):
            call(session, "hints.set", fontId=font, name="slash", d=bad)
    call(session, "hints.clear", fontId=font, names=["slash"], directions=["d"])
    assert hints(session, font, "slash")["d"] == []


def test_clear_one_direction(session, font):
    call(session, "hints.auto", fontId=font)
    before = hints(session, font, "H")
    assert before["h"] and before["v"]
    r = call(session, "hints.clear", fontId=font, names=["H"], directions=["v"])
    after = hints(session, font, "H")
    assert after["v"] == [] and after["h"] == before["h"]
    assert r["history"]["undoLabel"] == "Clear vertical hints"
    with pytest.raises(EngineError):
        call(session, "hints.clear", fontId=font, directions=["x"])


def test_dont_autohint(session, font):
    call(session, "hints.set", fontId=font, name="H", h=[[320, 80]], v=[])
    r = call(session, "hints.auto", fontId=font)
    assert r["skipped"] == ["H"] and hints(session, font, "H")["v"] == []  # left as set by hand
    call(session, "hints.setManual", fontId=font, names=["H"], manual=False)
    assert hints(session, font, "H")["manual"] is False
    r = call(session, "hints.auto", fontId=font, names=["H"])
    assert r["skipped"] == [] and hints(session, font, "H")["v"]
    call(session, "font.undo", fontId=font)
    call(session, "font.undo", fontId=font)
    assert hints(session, font, "H")["manual"] is True


def test_manual_hints_survive_saving_and_export(session, font, tmp_path):
    call(session, "hints.set", fontId=font, name="H", h=[[320, 80]], v=[[50, 80], [370, 80]])
    path = str(tmp_path / "m.sfd")
    call(session, "font.save", fontId=font, path=path)
    fid2 = call(session, "font.open", path=path)["id"]
    h = hints(session, fid2, "H")
    assert h["h"] == [[320, 80]] and h["v"] == [[50, 80], [370, 80]] and h["manual"] is True
    otf = str(tmp_path / "m.otf")
    call(session, "font.export", fontId=font, path=otf)
    cs = TTFont(otf)["CFF "].cff.topDictIndex[0].CharStrings["H"]
    cs.decompile()
    assert any(op in cs.program for op in ("hstem", "hstemhm")) and any(op in cs.program for op in ("vstem", "vstemhm"))


def test_hint_tools_reach_the_ai(session, font):
    from bilic_engine.agent.tools import DESIGN, READ, run_engine_tool

    assert {"hints.get", "hints.private"} <= set(READ)
    assert {"hints.auto", "hints.set", "hints.clear", "hints.setManual"} <= set(DESIGN)
    _, is_error, _ = run_engine_tool(session, font, "hints.set", {"name": "I", "v": [[200, 80]]})
    assert not is_error
    assert hints(session, font, "I")["v"] == [[200, 80]]
