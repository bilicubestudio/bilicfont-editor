from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from bilic_engine.cli import dump

SIDECAR_SRC = Path(__file__).resolve().parents[1] / "src"


def on_curve(contour):
    return [p for p in contour["points"] if "type" in p]


def off_curve(contour):
    return [p for p in contour["points"] if "type" not in p]


def test_font_summary(test_font_path):
    doc = dump(str(test_font_path), [], all_glyphs=False)
    font = doc["font"]
    assert font["schemaVersion"] == 1
    assert font["fontName"] == "BilicTest-Regular"
    assert font["familyName"] == "Bilic Test"
    assert font["unitsPerEm"] == 1000
    assert font["isQuadratic"] is False
    assert {"H", "o", "H.sc", "space"} <= set(font["glyphOrder"])
    assert font["glyphCount"] == len(font["glyphOrder"])
    assert "glyphs" not in doc


def test_line_glyph(test_font_path):
    h = dump(str(test_font_path), ["H"], all_glyphs=False)["glyphs"]["H"]
    assert h["unicode"] == ord("H")
    assert h["width"] == 600
    assert h["bbox"] == [60, 0, 540, 700]
    assert h["leftSideBearing"] == 60
    assert h["rightSideBearing"] == 60
    assert len(h["contours"]) == 1
    contour = h["contours"][0]
    assert contour["closed"] is True
    assert len(contour["points"]) == 12
    assert all(p["type"] == "line" and p["smooth"] is False for p in contour["points"])
    assert all(isinstance(p["x"], int) and isinstance(p["y"], int) for p in contour["points"])


def test_cubic_glyph_and_anchor(test_font_path):
    o = dump(str(test_font_path), ["o"], all_glyphs=False)["glyphs"]["o"]
    assert len(o["contours"]) == 2
    for contour in o["contours"]:
        assert contour["closed"] is True
        assert {p["type"] for p in on_curve(contour)} == {"curve"}
        assert all(p["smooth"] for p in on_curve(contour))
        assert len(off_curve(contour)) == 2 * len(on_curve(contour))
    assert o["bbox"][1] == -10 and o["bbox"][3] == 530
    assert o["anchors"] == [{"name": "top", "type": "base", "x": 280, "y": 560}]


def test_component_and_empty_glyph(test_font_path):
    glyphs = dump(str(test_font_path), ["H.sc", "space"], all_glyphs=False)["glyphs"]
    hsc = glyphs["H.sc"]
    assert hsc["unicode"] is None
    assert hsc["contours"] == []
    assert hsc["components"] == [{"glyph": "H", "transform": [0.8, 0, 0, 0.8, 0, 0]}]
    space = glyphs["space"]
    assert space["width"] == 250
    assert space["bbox"] is None and space["leftSideBearing"] is None
    assert space["contours"] == []


def test_quadratic_after_ttf_export(fontforge, test_font_path, tmp_path):
    font = fontforge.open(str(test_font_path))
    ttf = tmp_path / "BilicTest.ttf"
    font.generate(str(ttf))
    font.close()
    o = dump(str(ttf), ["o"], all_glyphs=False)["glyphs"]["o"]
    types = {p["type"] for c in o["contours"] for p in on_curve(c)}
    assert "qcurve" in types and "curve" not in types


def test_all_glyphs_and_missing(test_font_path):
    doc = dump(str(test_font_path), ["nope"], all_glyphs=False)
    assert doc["glyphs"] == {} and doc["missingGlyphs"] == ["nope"]
    doc = dump(str(test_font_path), [], all_glyphs=True)
    assert set(doc["glyphs"]) == set(doc["font"]["glyphOrder"])


def run_cli(*args):
    env = dict(os.environ, PYTHONPATH=str(SIDECAR_SRC))
    return subprocess.run([sys.executable, "-m", "bilic_engine", *args],
                          capture_output=True, text=True, env=env, timeout=60)


def test_cli_outputs_json(test_font_path):
    result = run_cli("dump", str(test_font_path), "--glyph", "H")
    assert result.returncode == 0, result.stderr
    doc = json.loads(result.stdout)
    assert doc["glyphs"]["H"]["width"] == 600


def test_cli_exit_codes(test_font_path, tmp_path):
    assert run_cli("dump", str(test_font_path), "-g", "nope").returncode == 2
    missing = run_cli("dump", str(tmp_path / "does-not-exist.sfd"))
    assert missing.returncode == 1
    assert "error:" in missing.stderr
