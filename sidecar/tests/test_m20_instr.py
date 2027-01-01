"""M20.2: TrueType instructions by hand: a glyph's instructions, fpgm/prep/cvt/maxp, Remove instruction tables."""

import pytest

from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401

CODE = "SVTCA[y-axis]\nPUSHB_1\n 0\nMDAP[rnd]\nIUP[y]"


@pytest.fixture
def tt(session):
    fid = call(session, "font.new")["id"]
    session.get(fid).font.is_quadratic = True
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48, 0x49])
    call(session, "glyph.setOutline", fontId=fid, name="H", contours=[square(50, 0, 130, 700)])
    call(session, "glyph.setOutline", fontId=fid, name="I", contours=[square(60, 0, 140, 700)])
    return fid


def test_glyph_instructions_text_round_trip_and_undo(session, tt):
    assert call(session, "instr.get", fontId=tt, name="H")["text"] == ""
    out = call(session, "instr.set", fontId=tt, name="H", text=CODE)
    assert out["bytes"] == 5 and out["history"]["undoLabel"] == "Instructions of H"
    text = call(session, "instr.get", fontId=tt, name="H")["text"]
    assert "MDAP[rnd]" in text and text.startswith("SVTCA[y-axis]")
    call(session, "font.undo", fontId=tt)
    assert call(session, "instr.get", fontId=tt, name="H")["text"] == ""
    call(session, "font.redo", fontId=tt)
    assert call(session, "instr.get", fontId=tt, name="H")["bytes"] == 5


def test_bad_instructions_and_cubic_fonts_are_refused(session, tt):
    with pytest.raises(EngineError, match="'BOGUS' is not a TrueType instruction"):
        call(session, "instr.set", fontId=tt, name="H", text="SVTCA[x-axis]\nBOGUS")
    with pytest.raises(EngineError, match="could not be read"):
        call(session, "instr.set", fontId=tt, name="H", text="PUSHB_1\n 300")
    with pytest.raises(EngineError, match="could not be read"):
        call(session, "instr.setTables", fontId=tt, prep="MDAP[rndx]")
    cubic = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=cubic, unicodes=[0x48])
    with pytest.raises(EngineError, match="quadratic"):
        call(session, "instr.set", fontId=cubic, name="H", text=CODE)


def test_font_tables_set_change_and_undo(session, tt):
    t = call(session, "instr.tables", fontId=tt)
    assert t["fpgm"] is None and t["prep"] is None and t["cvt"] is None and t["quadratic"]
    out = call(session, "instr.setTables", fontId=tt, prep="SVTCA[x-axis]", fpgm="PUSHB_1\n 0\nFDEF\nENDF",
               cvt=[0, 88, -12], maxp={"functionDefs": 4, "stackDepth": 300})
    assert out["prep"] == "SVTCA[x-axis]" and "FDEF" in out["fpgm"] and out["cvt"] == [0, 88, -12]
    assert out["maxp"]["functionDefs"] == 4 and out["maxp"]["stackDepth"] == 300
    assert out["history"]["undoLabel"] == "Change instruction tables"
    out = call(session, "instr.setTables", fontId=tt, remove=["cvt"])
    assert out["cvt"] is None and out["prep"] == "SVTCA[x-axis]"
    call(session, "font.undo", fontId=tt)
    assert call(session, "instr.tables", fontId=tt)["cvt"] == [0, 88, -12]
    call(session, "font.undo", fontId=tt)
    t = call(session, "instr.tables", fontId=tt)
    assert t["prep"] is None and t["cvt"] is None and t["maxp"]["functionDefs"] != 4
    with pytest.raises(EngineError, match="cvt values"):
        call(session, "instr.setTables", fontId=tt, cvt=[1, 40000])
    with pytest.raises(EngineError, match="zones"):
        call(session, "instr.setTables", fontId=tt, maxp={"zones": 3})


def test_autoinstr_then_remove_instruction_tables(session, tt):
    call(session, "hints.auto", fontId=tt)
    call(session, "hints.autoInstruct", fontId=tt)
    t = call(session, "instr.tables", fontId=tt)
    assert t["instructedGlyphs"] == 2 and t["fpgm"] and t["prep"]
    out = call(session, "instr.removeTables", fontId=tt)
    assert sorted(out["changed"]) == ["H", "I"] and out["fpgm"] is None and out["instructedGlyphs"] == 0
    assert out["history"]["undoLabel"] == "Remove instruction tables"
    call(session, "font.undo", fontId=tt)
    t = call(session, "instr.tables", fontId=tt)
    assert t["instructedGlyphs"] == 2 and t["fpgm"]


def test_instructions_are_saved_and_exported(session, tt, tmp_path):
    from fontTools.ttLib import TTFont

    call(session, "instr.set", fontId=tt, name="H", text=CODE)
    call(session, "instr.setTables", fontId=tt, prep="SVTCA[x-axis]", cvt=[0, 88])
    sfd = tmp_path / "t.sfd"
    call(session, "font.save", fontId=tt, path=str(sfd))
    again = call(session, "font.open", path=str(sfd))["id"]
    assert call(session, "instr.get", fontId=again, name="H")["bytes"] == 5
    assert call(session, "instr.tables", fontId=again)["cvt"] == [0, 88]
    ttf = tmp_path / "t.ttf"
    call(session, "font.export", fontId=tt, path=str(ttf))
    f = TTFont(str(ttf))
    assert list(f["cvt "].values)[:2] == [0, 88]  # FontForge may add its own values after ours
    assert f["glyf"]["H"].program.getBytecode() == bytes(session.fontforge.parseTTInstrs(CODE))
    # exporting leaves the open font's instructions alone
    assert call(session, "instr.get", fontId=tt, name="H")["bytes"] == 5


def test_instruction_tools_reach_the_ai():
    from bilic_engine.agent.tools import DESIGN, READ

    assert {"instr.get", "instr.tables"} <= set(READ)
    assert {"instr.set", "instr.setTables", "instr.removeTables"} <= set(DESIGN)
