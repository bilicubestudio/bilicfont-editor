"""M20.4: MATH, BASE and JSTF tables."""

import zipfile

import pytest

from bilic_engine import jstf
from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x28, 0x66, 0x41, 0x640])
    call(session, "glyph.setOutline", fontId=fid, name="parenleft", contours=[square(50, -100, 130, 700)])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[square(50, 0, 500, 700)])
    call(session, "glyph.setOutline", fontId=fid, name="f", contours=[square(50, 0, 200, 700)])
    return fid


def test_math_constants_and_glyphs_with_undo(session, font):
    m = call(session, "math.get", fontId=font)
    assert not m["exists"] and "AxisHeight" in m["constants"] and m["glyphs"] == []
    out = call(session, "math.set", fontId=font, constants={"AxisHeight": 250}, glyphs=[
        {"name": "f", "italicCorrection": 40, "topAccent": 120},
        {"name": "parenleft", "extendedShape": True, "verticalVariants": ["parenleft", "A"],
         "verticalParts": [{"glyph": "parenleft", "start": 0, "end": 50, "advance": 700},
                           {"glyph": "A", "extender": True, "start": 50, "end": 50, "advance": 500}],
         "kern": {"topRight": [[10, 100], [20, 0]]}},
    ])
    assert out["exists"] and out["constants"]["AxisHeight"] == 250
    g = {x["name"]: x for x in out["glyphs"]}
    assert g["f"]["italicCorrection"] == 40 and g["f"]["topAccent"] == 120
    assert g["parenleft"]["verticalVariants"] == ["parenleft", "A"] and g["parenleft"]["verticalParts"][1]["extender"]
    assert g["parenleft"]["kern"]["topRight"][0] == [10, 100]
    assert out["history"]["undoLabel"] == "Change MATH info"
    call(session, "font.undo", fontId=font)
    m = call(session, "math.get", fontId=font)
    assert m["glyphs"] == [] and m["constants"]["AxisHeight"] != 250
    with pytest.raises(EngineError, match="no glyph named nope among the taller variants"):
        call(session, "math.set", fontId=font, glyphs=[{"name": "f", "verticalVariants": ["nope"]}])
    assert call(session, "math.get", fontId=font)["glyphs"] == []  # a refused change leaves nothing behind


def test_base_set_and_remove(session, font):
    assert call(session, "base.get", fontId=font)["horizontal"] is None
    out = call(session, "base.set", fontId=font, horizontal={
        "tags": ["hang", "ideo", "romn"], "scripts": [{"script": "latn", "default": "romn",
                                                       "positions": {"hang": 1400, "ideo": -200, "romn": 0}}]})
    h = out["horizontal"]
    assert h["tags"] == ["hang", "ideo", "romn"] and h["scripts"][0]["positions"]["hang"] == 1400
    out = call(session, "base.set", fontId=font, remove=["horizontal"])
    assert out["horizontal"] is None
    call(session, "font.undo", fontId=font)
    assert call(session, "base.get", fontId=font)["horizontal"]["scripts"][0]["default"] == "romn"
    with pytest.raises(EngineError, match="default baseline"):
        call(session, "base.set", fontId=font, horizontal={"tags": ["romn"], "scripts": [{"script": "latn", "default": "hang"}]})


def _lookup(session, font):
    f = session.get(font).font
    f.addLookup("shrink-liga", "gsub_ligature", (), ())
    f.addLookupSubtable("shrink-liga", "shrink-liga-1")
    return "shrink-liga"


def test_jstf_set_save_reopen_and_export(session, font, tmp_path):
    from fontTools.ttLib import TTFont

    name = _lookup(session, font)
    assert call(session, "jstf.get", fontId=font)["scripts"] == []
    out = call(session, "jstf.set", fontId=font, scripts=[{
        "script": "arab", "extenders": ["uni0640"],
        "langs": [{"lang": "dflt", "priorities": [{"disableShrink": [name], "enableExtend": [name]}]}]}])
    assert out["scripts"][0]["extenders"] == ["uni0640"] and name in out["lookups"]
    assert out["history"]["undoLabel"] == "Change justification"
    sfd = tmp_path / "j.sfd"
    call(session, "font.save", fontId=font, path=str(sfd))
    assert "JstfExtender: uni0640" in sfd.read_text(encoding="utf-8")
    again = call(session, "font.open", path=str(sfd))["id"]
    back = call(session, "jstf.get", fontId=again)["scripts"][0]
    assert back["script"] == "arab" and back["langs"][0]["priorities"][0]["disableShrink"] == [name]
    bfp = tmp_path / "j.bfp"
    call(session, "font.save", fontId=font, path=str(bfp))
    with zipfile.ZipFile(bfp) as z:
        assert b"JstfExtender: uni0640" in z.read("font.sfd")
    otf = tmp_path / "j.otf"
    call(session, "font.export", fontId=font, path=str(otf))
    t = TTFont(str(otf))
    assert "JSTF" in t and "MATH" not in t
    rec = t["JSTF"].table.JstfScriptRecord[0]
    assert rec.JstfScriptTag == "arab"
    call(session, "font.undo", fontId=font)
    assert call(session, "jstf.get", fontId=font)["scripts"] == []


def test_jstf_refusals_and_text_round_trip():
    data = {"scripts": [{"script": "arab", "extenders": ["uni0640"], "langs": [
        {"lang": "dflt", "priorities": [{k: (["lig"] if k == "maxExtend" else []) for k in jstf.LISTS}]}]}]}
    assert jstf.parse("SplineFontDB: 3.2\n" + jstf.block(data) + "BeginChars: 1 1\n") == data
    with pytest.raises(ValueError, match="no lookup named"):
        jstf.check({"scripts": [{"script": "arab", "langs": [{"lang": "dflt", "priorities": [{"enableShrink": ["x"]}]}]}]},
                   set(), set())
    with pytest.raises(ValueError, match="own tag"):
        jstf.check({"scripts": [{"script": "toolong"}]}, set(), set())


def test_math_and_base_are_exported(session, font, tmp_path):
    from fontTools.ttLib import TTFont

    call(session, "math.set", fontId=font, constants={"AxisHeight": 250}, glyphs=[{"name": "f", "italicCorrection": 40}])
    call(session, "base.set", fontId=font, horizontal={"tags": ["romn"], "scripts": [{"script": "latn", "default": "romn"}]})
    otf = tmp_path / "m.otf"
    call(session, "font.export", fontId=font, path=str(otf))
    t = TTFont(str(otf))
    assert t["MATH"].table.MathConstants.AxisHeight.Value == 250 and "BASE" in t


def test_table_tools_reach_the_ai():
    from bilic_engine.agent.tools import DESIGN, READ
    assert {"math.get", "base.get", "jstf.get"} <= set(READ)
    assert {"math.set", "base.set", "jstf.set"} <= set(DESIGN)


_OPEN_CHILD = r"""
import sys
sys.path.insert(0, sys.argv[1])
from bilic_engine.ffloader import load_fontforge
ff = load_fontforge()
f = ff.open(sys.argv[2])
g = f.save  # the font is usable
# FontForge saves with \r\n on Windows: saving and opening again must not hang either
f.save(sys.argv[3])
with open(sys.argv[3], "rb") as fh:
    data = fh.read()
with open(sys.argv[3], "wb") as fh:
    fh.write(data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
h = ff.open(sys.argv[3])
print("opened", f.fontname, h.fontname, len(list(h.glyphs())))
"""


def test_old_sfd_with_jstf_and_windows_line_ends_opens(session, font, tmp_path):
    """FontForge's .sfd reader hangs on a JSTF block with \\r\\n line ends, which FontForge itself writes on Windows;
    the engine opens such a file from a copy with plain ends (M20.7)."""
    import os
    import subprocess
    import sys

    name = _lookup(session, font)
    call(session, "jstf.set", fontId=font, scripts=[{
        "script": "arab", "langs": [{"lang": "dflt", "priorities": [{"disableShrink": [name]}]}]}])
    sfd = tmp_path / "old.sfd"
    call(session, "font.save", fontId=font, path=str(sfd))
    sfd.write_bytes(sfd.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))  # as FontForge writes it
    assert b"Justify:" in sfd.read_bytes()
    src = os.path.join(os.path.dirname(__file__), "..", "src")
    r = subprocess.run([sys.executable, "-c", _OPEN_CHILD, src, str(sfd), str(tmp_path / "again.sfd")],
                       capture_output=True, text=True, timeout=90)
    assert r.returncode == 0, r.stderr[-500:]
    assert "opened" in r.stdout
    # and through the app's own open, with the justification read back
    fid = call(session, "font.open", path=str(sfd))["id"]
    assert call(session, "jstf.get", fontId=fid)["scripts"][0]["script"] == "arab"
