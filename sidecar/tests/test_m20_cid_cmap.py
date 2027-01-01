"""CID by CMap (M20.6): reading CMap files, converting to a CID font ordered by one, and flattening by one."""

from __future__ import annotations

import pytest

from bilic_engine.commands.cmap_file import decode, read, unicode_kind
from bilic_engine.commands import EngineError
from test_m8_path_ops import call, session, square  # noqa: F401

HEAD = """%!PS-Adobe-3.0 Resource-CMap
/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo 3 dict dup begin
  /Registry (Adobe) def
  /Ordering (Test) def
  /Supplement 2 def
end def
/CMapName /{name} def
/WMode {wmode} def
1 begincodespacerange
  <00000000> <0010FFFF>
endcodespacerange
"""
TAIL = """endcmap
CMapName currentdict /CMap defineresource pop
end
end
"""


def cmap(tmp_path, name="UniTest-UTF32-H", body="", wmode=0, use=None):
    text = HEAD.format(name=name, wmode=wmode) + (f"/{use} usecmap\n" if use else "") + body + TAIL
    p = tmp_path / name
    p.write_text(text, encoding="latin-1")
    return str(p)


# A B C -> CIDs 10 11 12, a -> 20, and the fullwidth A (U+FF21) -> 10 too
BODY = """1 begincidrange
<00000041> <00000043> 10
endcidrange
2 begincidchar
<00000061> 20
<0000FF21> 10
endcidchar
"""


def test_read_cmap(tmp_path):
    cm = read(cmap(tmp_path, body=BODY))
    assert cm.info() == {"name": "UniTest-UTF32-H", "registry": "Adobe", "ordering": "Test", "supplement": 2,
                         "vertical": False, "unicode": True, "codes": 5, "cids": 4, "maxCid": 20}
    assert cm.by_unicode() == {0x41: 10, 0x42: 11, 0x43: 12, 0x61: 20, 0xFF21: 10}
    assert cm.by_cid()[10] == [0x41, 0xFF21]


def test_read_vertical_builds_on_horizontal(tmp_path):
    cmap(tmp_path, body=BODY)
    v = read(cmap(tmp_path, name="UniTest-UTF32-V", wmode=1, use="UniTest-UTF32-H",
                  body="1 begincidchar\n<00000042> 99\nendcidchar\n"))
    assert v.wmode == 1 and v.by_unicode()[0x42] == 99 and v.by_unicode()[0x41] == 10


def test_unicode_kinds_and_codes():
    assert unicode_kind("UniJIS-UTF32-H") == "utf32"
    assert unicode_kind("UniGB-UTF16-V") == "utf16"
    assert unicode_kind("UniKS-UTF8-H") == "utf8"
    assert unicode_kind("UniCNS-UCS2-H") == "utf32"
    assert unicode_kind("90ms-RKSJ-H") is None
    assert decode(bytes.fromhex("D840DC00"), "utf16") == 0x20000
    assert decode(bytes.fromhex("E38182"), "utf8") == 0x3042
    assert decode(bytes.fromhex("D800"), "utf32") is None


@pytest.mark.parametrize("text,code", [
    ("not a cmap at all", "bad_cmap"),
    (HEAD.format(name="X", wmode=0) + TAIL, "bad_cmap"),  # maps nothing
    (HEAD.format(name="X", wmode=0) + "1 begincidrange\n<0043> <0041> 1\nendcidrange\n" + TAIL, "bad_cmap"),
    (HEAD.format(name="X", wmode=0) + "1 begincidchar\n<0041> 70000\nendcidchar\n" + TAIL, "bad_cmap"),
    (HEAD.format(name="X", wmode=0) + "1 begincidchar\n<041> 1\nendcidchar\n" + TAIL, "bad_cmap"),
    (HEAD.format(name="X", wmode=0) + "1 beginbfchar\n<0041> <0041>\nendbfchar\n" + TAIL, "bad_cmap"),
])
def test_bad_cmaps_are_refused(tmp_path, text, code):
    p = tmp_path / "X"
    p.write_text(text, encoding="latin-1")
    with pytest.raises(EngineError) as e:
        read(str(p))
    assert e.value.code == code


def test_missing_files(tmp_path):
    with pytest.raises(EngineError) as e:
        read(str(tmp_path / "nope"))
    assert e.value.code == "not_found"
    with pytest.raises(EngineError) as e:
        read(cmap(tmp_path, name="UniTest-UTF32-V", use="UniTest-UTF32-H", body=BODY))
    assert e.value.code == "cmap_missing"
    p = tmp_path / "Loop"
    p.write_text(HEAD.format(name="Loop", wmode=0) + "/Loop usecmap\n" + BODY + TAIL, encoding="latin-1")
    with pytest.raises(EngineError):
        read(str(p))


@pytest.fixture
def font(session):
    """A B a z, a component glyph and a kerning pair, in a font encoded in its own order (Custom)."""
    fid = call(session, "font.new", familyName="Cmap Test")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x42, 0x61, 0x7A])
    for n in ("A", "B", "a", "z"):
        call(session, "glyph.setOutline", fontId=fid, name=n, contours=[square(50, 0, 130, 700)], width=500)
    f = session.get(fid).font
    f.encoding = "Custom"
    g = f.createChar(-1, "A.alt")
    g.addReference("A")
    g.width = 500
    f.addLookup("kern", "gpos_pair", (), (("kern", (("latn", ("dflt",)),)),))
    f.addLookupSubtable("kern", "kern 1")
    f["A"].addPosSub("kern 1", "B", -60)
    return fid


def cids(session, fid):
    f = session.get(fid).font
    f.cidsubfont = 0
    return {g.glyphname: g.encoding for g in f.glyphs()}


def test_convert_by_cmap_places_glyphs_by_unicode(session, font, tmp_path):
    p = cmap(tmp_path, body=BODY)
    dry = call(session, "cid.convertByCMap", fontId=font, path=p, dryRun=True)
    assert dry["dryRun"] and dry["mapped"] == 3 and sorted(dry["unmappedNames"]) == ["A.alt", "z"]
    assert not session.get(font).font.is_cid
    r = call(session, "cid.convertByCMap", fontId=font, path=p)
    assert (r["cid"]["registry"], r["cid"]["ordering"], r["cid"]["supplement"]) == ("Adobe", "Test", 2)
    c = cids(session, font)
    assert (c[".notdef"], c["A"], c["B"], c["a"]) == (0, 10, 11, 20)
    assert sorted([c["z"], c["A.alt"]]) == [21, 22]  # kept, after the highest CID
    f = session.get(font).font
    assert f["A.alt"].references[0][0] == "A"
    assert f["A"].getPosSub("kern 1")[0][2:6] == ("B", 0, 0, -60)
    call(session, "font.undo", fontId=font)
    assert not session.get(font).font.is_cid


def test_convert_by_cmap_refuses_legacy_and_bad_files(session, font, tmp_path):
    with pytest.raises(EngineError) as e:
        call(session, "cid.convertByCMap", fontId=font, path=cmap(tmp_path, name="90ms-RKSJ-H", body=BODY))
    assert e.value.code == "not_unicode_cmap"
    bad = tmp_path / "bad"
    bad.write_text("not a cmap", encoding="latin-1")
    with pytest.raises(EngineError):
        call(session, "cid.convertByCMap", fontId=font, path=str(bad))
    assert not session.get(font).font.is_cid  # untouched, and the engine still runs


def test_flatten_by_cmap_gives_codes_by_cid(session, font, tmp_path):
    call(session, "cid.convert", fontId=font)  # Identity: CIDs in the font's order
    c = cids(session, font)
    # a CMap that gives A's CID the code U+0041 and U+FF21, B's CID U+0042; the rest are unmapped
    body = f"2 begincidchar\n<00000041> {c['A']}\n<0000FF21> {c['A']}\nendcidchar\n" \
           f"1 begincidrange\n<00000042> <00000042> {c['B']}\nendcidrange\n"
    p = cmap(tmp_path, body=body)
    dry = call(session, "cid.flattenByCMap", fontId=font, path=p, dryRun=True)
    assert dry["mapped"] == 2 and dry["unmapped"] == 3 and dry["rosMismatch"] == "Adobe-Test"
    call(session, "cid.flattenByCMap", fontId=font, path=p)
    f = session.get(font).font
    assert not f.is_cid
    assert f["A"].unicode == 0x41 and f["A"].altuni == ((0xFF21, -1, 0),)
    assert f["B"].unicode == 0x42
    # glyphs the CMap doesn't map keep their codes, and no two glyphs share one
    assert f["z"].unicode == 0x7A
    codes = [g.unicode for g in f.glyphs() if g.unicode >= 0]
    assert len(codes) == len(set(codes))
    call(session, "font.undo", fontId=font)
    assert session.get(font).font.is_cid
