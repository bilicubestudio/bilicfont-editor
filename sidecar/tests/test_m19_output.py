"""M19.3 output: TrueType collections and proof PDFs."""

from __future__ import annotations

import re

import pytest
from fontTools.ttLib import TTCollection

from bilic_engine.commands import EngineError
from bilic_engine.commands import output_commands
from test_m8_path_ops import call, session, square  # noqa: F401


def font(session, family, w=100, glyphs="AB"):
    fid = call(session, "font.new", familyName=family)["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(g) for g in glyphs])
    for g in glyphs:
        call(session, "glyph.setOutline", fontId=fid, name=g, contours=[square(50, 0, 50 + w, 700)], width=500)
    return fid


def test_export_ttc(session, tmp_path):
    a, b = font(session, "Ttc Light", 60), font(session, "Ttc Bold", 160)
    path = str(tmp_path / "family.ttc")
    r = call(session, "font.exportTtc", fontIds=[a, b], path=path)
    assert r["fonts"] == ["TtcLight-Regular", "TtcBold-Regular"] and len(r["glyphs"]) == 2
    c = TTCollection(path)
    assert [f["name"].getDebugName(4) for f in c] == ["Ttc Light Regular", "Ttc Bold Regular"]
    assert all({"A", "B"} <= set(f.getGlyphOrder()) for f in c)
    r2 = call(session, "font.exportTtc", fontIds=[a, b], path=str(tmp_path / "apart.ttc"), share=False)
    assert len(TTCollection(r2["path"]).fonts) == 2
    assert call(session, "glyph.get", fontId=a, name="A")["contours"]  # the fonts are left as they were


def test_export_ttc_refusals(session, tmp_path):
    a = font(session, "One")
    for ids, path, code in (([a], "x.ttc", "invalid_params"), ([a, a], "x.ttc", "invalid_params"),
                            ([a, font(session, "Two")], "x.otf", "invalid_params"),
                            ([a, font(session, "One")], "x.ttc", "duplicate_names")):
        with pytest.raises(EngineError) as e:
            call(session, "font.exportTtc", fontIds=ids, path=str(tmp_path / path))
        assert e.value.code == code
    empty = call(session, "font.new", familyName="Empty")["id"]
    with pytest.raises(EngineError) as e:
        call(session, "font.exportTtc", fontIds=[a, empty], path=str(tmp_path / "x.ttc"))
    assert e.value.code == "no_glyphs"


def pdf(path):
    with open(path, "rb") as fh:
        data = fh.read()
    assert data.startswith(b"%PDF-")
    return data


def test_proof_pdf_kinds(session, tmp_path):
    fid = font(session, "Proof")
    glyphs = pdf(call(session, "font.proofPdf", fontId=fid, kind="glyphs", path=str(tmp_path / "g.pdf"))["path"])
    assert b"MediaBox [0 0 595 842]" in glyphs  # A4 by default
    water = call(session, "font.proofPdf", fontId=fid, kind="waterfall", sizes=[12, 24, 48], page="letter",
                 path=str(tmp_path / "w.pdf"))
    assert b"MediaBox [0 0 612 792]" in pdf(water["path"])
    text = call(session, "font.proofPdf", fontId=fid, kind="text", text="AB BA\r\nBAAB é 漢", size=36)
    data = pdf(text["path"])  # a temporary file, for Print
    assert text["path"].endswith(".pdf") and b"/Count 1" in data
    assert data.count(b"/Subtype /Form") == 2  # A and B, each drawn once as a form
    assert b"q 0 g 0.036 0 0 0.036 " in data  # 36 pt at em 1000: the scale keeps its precision
    assert b"Not in the font \\(light boxes\\): \xe9 U+6F22" in data  # PDF strings escape parentheses
    long = call(session, "font.proofPdf", fontId=fid, kind="text", text=("AB BA " * 400).strip(),
                sizes=[12, 48, 96])
    assert b"/Count 1" not in pdf(long["path"])  # wrapped onto more pages
    assert call(session, "glyph.get", fontId=fid, name="A")["contours"]  # the font is left as it was


def test_proof_pdf_refusals(session, tmp_path):
    fid = font(session, "Proof")
    bad = [dict(kind="poster"), dict(kind="glyphs", page="a3"), dict(kind="glyphs", size=2),
           dict(kind="waterfall", sizes=[]), dict(kind="waterfall", sizes=[12, 500]), dict(kind="text"),
           dict(kind="text", text="   "), dict(kind="text", text="x" * 5001),
           dict(kind="glyphs", path=str(tmp_path / "x.png"))]
    for params in bad:
        with pytest.raises(EngineError):
            call(session, "font.proofPdf", fontId=fid, **params)
    empty = call(session, "font.new", familyName="Empty")["id"]
    with pytest.raises(EngineError) as e:
        call(session, "font.proofPdf", fontId=empty, kind="glyphs")
    assert e.value.code == "no_glyphs"


def test_open_pdf_only_opens_proofs(session, tmp_path, monkeypatch):
    fid = font(session, "Proof")
    other = tmp_path / "other.pdf"
    other.write_bytes(b"%PDF-1.4\n")
    with pytest.raises(EngineError):
        call(session, "file.openPdf", path=str(other))
    proof = call(session, "font.proofPdf", fontId=fid, kind="glyphs")["path"]
    opened = []
    monkeypatch.setattr(output_commands.os, "startfile", opened.append, raising=False)
    monkeypatch.setattr(output_commands.subprocess, "Popen", lambda args: opened.append(args[-1]))
    assert call(session, "file.openPdf", path=proof)["opened"] == proof
    assert opened == [proof]
    assert re.search(r"bilic-proof-", proof)
