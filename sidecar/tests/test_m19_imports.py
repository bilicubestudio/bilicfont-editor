"""M19.2 imports: feature files, artwork into many glyphs, and a font as a new CID subfont."""

from __future__ import annotations

import os

import pytest

from bilic_engine.commands import EngineError
from bilic_engine.commands.quality_commands import feature_code
from test_m8_path_ops import call, session, square  # noqa: F401

SVG = ('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">'
       '<rect x="100" y="100" width="300" height="700"/></svg>')
EPS = ("%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 400 700\n%%EndComments\n"
       "newpath 50 0 moveto 50 700 lineto 350 700 lineto 350 0 lineto closepath fill\n%%EOF\n")


def font(session, glyphs=("A", "V"), family="Imp"):
    fid = call(session, "font.new", familyName=family)["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(g) for g in glyphs])
    for g in glyphs:
        call(session, "glyph.setOutline", fontId=fid, name=g, contours=[square(50, 0, 130, 700)], width=500)
    return fid


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    return str(path)


def contours(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)["contours"]


def names(session, fid):
    return {g["name"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"]}


# -- merge feature file -----------------------------------------------------------------

def test_merge_afm_kerning_and_fea_with_undo(session, tmp_path):
    fid = font(session)
    afm = write(tmp_path / "k.afm", "StartFontMetrics 2.0\nFontName Imp\nStartKernData\nStartKernPairs 2\n"
                "KPX A V -80\nKPX V A -60\nEndKernPairs\nEndKernData\nEndFontMetrics\n")
    before = feature_code(session.get(fid).font)
    r = call(session, "font.mergeFeatureFile", fontId=fid, path=afm)
    assert r["lookups"]
    k = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=fid)["pairs"]}
    assert k[("A", "V")] == -80 and k[("V", "A")] == -60
    call(session, "font.undo", fontId=fid)
    assert feature_code(session.get(fid).font) == before
    call(session, "font.redo", fontId=fid)
    assert "-80" in feature_code(session.get(fid).font)

    fea = write(tmp_path / "f.fea", "feature ss01 { sub A by V; } ss01;\n")
    call(session, "font.mergeFeatureFile", fontId=fid, path=fea)
    code = feature_code(session.get(fid).font)
    assert "ss01" in code and "-80" in code  # merged, the kerning stays


def test_merge_feature_file_refusals(session, tmp_path):
    fid = font(session)
    before = feature_code(session.get(fid).font)
    bad = write(tmp_path / "bad.fea", "feature liga { sub A V by Nope; } liga;\n")
    with pytest.raises(EngineError) as e:
        call(session, "font.mergeFeatureFile", fontId=fid, path=bad)
    assert e.value.code == "invalid_feature_code" and "bad.fea" in str(e.value) and "Temp" not in str(e.value)
    empty = write(tmp_path / "none.afm", "StartFontMetrics 2.0\nStartKernData\nStartKernPairs 1\nKPX X Y -5\n"
                  "EndKernPairs\nEndKernData\nEndFontMetrics\n")
    with pytest.raises(EngineError) as e:
        call(session, "font.mergeFeatureFile", fontId=fid, path=empty)
    assert e.value.code == "nothing_merged"
    with pytest.raises(EngineError):
        call(session, "font.mergeFeatureFile", fontId=fid, path=write(tmp_path / "x.txt", "hi"))
    with pytest.raises(EngineError):
        call(session, "font.mergeFeatureFile", fontId=fid, path=str(tmp_path / "missing.fea"))
    assert feature_code(session.get(fid).font) == before
    assert session.get(fid).history()["undoLabel"] != "Merge bad.fea"


# -- import outlines --------------------------------------------------------------------

def test_import_plan_matches_file_names(session, tmp_path):
    fid = font(session)
    files = [write(tmp_path / n, SVG) for n in ("A.svg", "uni00C9.svg", "ß.svg", "f_i.svg", "bad name.svg",
                                                "U+0041.eps")]
    files += [write(tmp_path / "x.pdf", "%PDF"), write(tmp_path / "x.png", "png"), str(tmp_path / "gone.svg")]
    plan = call(session, "glyphs.importOutlines", fontId=fid, paths=files, dryRun=True)["files"]
    by = {os.path.basename(r["path"]): r for r in plan}
    assert by["A.svg"] == {"path": files[0], "glyph": "A", "unicode": None, "create": False}
    assert (by["uni00C9.svg"]["glyph"], by["uni00C9.svg"]["unicode"], by["uni00C9.svg"]["create"]) == ("Eacute", 0xC9, True)
    assert (by["ß.svg"]["glyph"], by["ß.svg"]["unicode"]) == ("germandbls", 0xDF)
    assert by["f_i.svg"]["glyph"] == "f_i" and by["f_i.svg"]["create"]
    assert "not a glyph name" in by["bad name.svg"]["why"]
    assert "A.svg goes to A already" == by["U+0041.eps"]["why"]
    assert "PDF" in by["x.pdf"]["why"] and "not an SVG" in by["x.png"]["why"] and by["gone.svg"]["why"] == "file not found"
    assert names(session, fid) == {".notdef", "A", "V"} or "Eacute" not in names(session, fid)  # a dry run changes nothing

    plan = call(session, "glyphs.importOutlines", fontId=fid, paths=files[:2], dryRun=True, create=False)["files"]
    assert plan[1]["why"] == "the font has no glyph Eacute"


def test_import_outlines_with_undo_redo(session, tmp_path):
    fid = font(session)
    a = write(tmp_path / "A.svg", SVG)
    v = write(tmp_path / "V.eps", EPS)
    e = write(tmp_path / "uni00C9.svg", SVG)
    junk = write(tmp_path / "f_i.svg", "hello")
    old_a = contours(session, fid, "A")
    r = call(session, "glyphs.importOutlines", fontId=fid, paths=[a, v, e, junk])
    assert r["imported"] == ["A", "V", "Eacute"] and r["created"] == ["Eacute"]
    assert "no outlines" in next(f for f in r["files"] if f["path"] == junk)["why"]
    xs = sorted({p["x"] for p in contours(session, fid, "A")[0]["points"]})
    ys = sorted({p["y"] for p in contours(session, fid, "A")[0]["points"]})
    assert (xs, ys) == ([100, 400], [0, 700])  # artboard top at the ascent (800): y 100..800 in SVG is 700..0
    assert len(contours(session, fid, "V")) == 1
    eacute = next(g for g in call(session, "font.glyphs", fontId=fid)["glyphs"] if g["name"] == "Eacute")
    assert eacute["unicode"] == 0xC9
    assert call(session, "glyph.get", fontId=fid, name="A")["width"] == 500  # widths stay

    call(session, "font.undo", fontId=fid)
    assert contours(session, fid, "A") == old_a and "Eacute" not in names(session, fid)
    call(session, "font.redo", fontId=fid)
    assert "Eacute" in names(session, fid) and len(contours(session, fid, "A")) == 1

    call(session, "glyphs.importOutlines", fontId=fid, paths=[a], replace=False)
    assert len(contours(session, fid, "A")) == 2  # added to the outline
    back = call(session, "glyphs.importOutlines", fontId=fid, paths=[v], layer="Back")
    assert back["imported"] == ["V"] and len(contours(session, fid, "V")) == 1
    assert len(call(session, "glyph.get", fontId=fid, name="V", layer="Back")["contours"]) == 1


def test_import_nothing_readable_makes_no_step(session, tmp_path):
    fid = font(session)
    steps = len(session.get(fid).undo_stack)
    r = call(session, "glyphs.importOutlines", fontId=fid, paths=[write(tmp_path / "A.svg", "hello")])
    assert r["imported"] == [] and len(session.get(fid).undo_stack) == steps
    with pytest.raises(EngineError):
        call(session, "glyphs.importOutlines", fontId=fid, paths=[])


# -- CID insert font ----------------------------------------------------------------------

def test_cid_insert_font(session, tmp_path):
    cid = font(session, ("A", "V"), family="Cid Base")
    call(session, "cid.convert", fontId=cid)
    f0 = session.get(cid).font
    f0.addLookup("kern", "gpos_pair", (), (("kern", (("latn", ("dflt",)),)),))
    f0.addLookupSubtable("kern", "kern 1")
    f0["A"].addPosSub("kern 1", "V", -80)
    lookups = call(session, "font.features", fontId=cid)["lookups"]

    src = font(session, ("A", "B"), family="Extra Sans")
    f = session.get(src).font
    f.createChar(-1, "B.ref").addReference("B")
    f.em = 2000  # FontForge scales the outlines with it: B is 1400 high now, and is scaled back to em 1000
    path = str(tmp_path / "extra.sfd")
    f.save(path)

    r = call(session, "cid.insertFont", fontId=cid, path=path)
    info = r["cid"]
    assert [s["name"] for s in info["subfonts"]] == ["CidBase-Regular", "ExtraSans-Regular"]
    assert info["current"] == 1 and info["subfonts"][1]["glyphs"] == 3 and r["added"] == 3
    assert r["renamed"] == {"A": "A.2"}  # A is taken in the first subfont
    glyphs = {g["name"]: g for g in call(session, "font.glyphs", fontId=cid)["glyphs"]}
    assert set(glyphs) == {"A.2", "B", "B.ref"}
    pts = contours(session, cid, "B")[0]["points"]
    assert max(p["y"] for p in pts) == 700
    assert [c["glyph"] for c in call(session, "glyph.get", fontId=cid, name="B.ref")["components"]] == ["B"]
    assert call(session, "font.features", fontId=cid)["lookups"] == lookups  # its features are not brought
    saved = str(tmp_path / "out.sfd")
    session.get(cid).font.save(saved)
    with open(saved, encoding="utf-8") as fh:
        assert 'Kerns2: 2 -80 "kern 1"' in fh.read()  # A V kerning of the first subfont stays

    call(session, "font.undo", fontId=cid)
    assert len(call(session, "cid.info", fontId=cid)["subfonts"]) == 1
    call(session, "font.redo", fontId=cid)
    assert len(call(session, "cid.info", fontId=cid)["subfonts"]) == 2

    # the source font, open in the app, is left as it was
    assert session.get(src).font.em == 2000 and "B.ref" in session.get(src).font


def test_cid_insert_refusals(session, tmp_path):
    plain = font(session)
    with pytest.raises(EngineError) as e:
        call(session, "cid.insertFont", fontId=plain, path=str(tmp_path / "x.sfd"))
    assert e.value.code == "not_cid"
    cid = font(session, family="Cid Two")
    call(session, "cid.convert", fontId=cid)
    with pytest.raises(EngineError) as e:
        call(session, "cid.insertFont", fontId=cid, path=str(tmp_path / "missing.sfd"))
    assert e.value.code == "not_found"
    other = font(session, family="Cid Three")
    call(session, "cid.convert", fontId=other)
    p = str(tmp_path / "cid.sfd")
    session.get(other).font.save(p)
    with pytest.raises(EngineError) as e:
        call(session, "cid.insertFont", fontId=cid, path=p)
    assert e.value.code == "source_is_cid"
