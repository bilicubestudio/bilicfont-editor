"""Shared fixtures: a small test font built with the FontForge API at test time,
so no binary font files need to live in the repo."""

from __future__ import annotations

import os
import tempfile

import pytest

from bilic_engine.ffloader import load_fontforge

K = 0.5523  # cubic circle approximation constant


@pytest.fixture(autouse=True, scope="session")
def _isolated_settings():
    """Keep tests (and the engines they start) away from the user's real MCP settings."""
    folder = tempfile.mkdtemp(prefix="bilic-state-")
    previous = os.environ.get("BILIC_STATE_DIR")
    os.environ["BILIC_STATE_DIR"] = folder
    yield
    if previous is None:
        os.environ.pop("BILIC_STATE_DIR", None)
    else:
        os.environ["BILIC_STATE_DIR"] = previous


def _draw_ellipse(pen, cx, cy, rx, ry):
    kx, ky = rx * K, ry * K
    pen.moveTo((cx, cy - ry))
    pen.curveTo((cx - kx, cy - ry), (cx - rx, cy - ky), (cx - rx, cy))
    pen.curveTo((cx - rx, cy + ky), (cx - kx, cy + ry), (cx, cy + ry))
    pen.curveTo((cx + kx, cy + ry), (cx + rx, cy + ky), (cx + rx, cy))
    pen.curveTo((cx + rx, cy - ky), (cx + kx, cy - ry), (cx, cy - ry))
    pen.closePath()


@pytest.fixture(scope="session")
def fontforge():
    return load_fontforge()


@pytest.fixture(scope="session")
def test_font_path(fontforge, tmp_path_factory):
    font = fontforge.font()
    font.fontname = "BilicTest-Regular"
    font.familyname = "Bilic Test"
    font.fullname = "Bilic Test Regular"
    font.em = 1000

    # H: one closed outline made of straight lines only (12 points).
    h = font.createChar(ord("H"), "H")
    pen = h.glyphPen()
    pts = [(60, 0), (60, 700), (150, 700), (150, 395), (450, 395), (450, 700),
           (540, 700), (540, 0), (450, 0), (450, 315), (150, 315), (150, 0)]
    pen.moveTo(pts[0])
    for p in pts[1:]:
        pen.lineTo(p)
    pen.closePath()
    pen = None
    h.width = 600

    # o: cubic outer bowl + counter.
    o = font.createChar(ord("o"), "o")
    pen = o.glyphPen()
    _draw_ellipse(pen, 280, 260, 230, 270)
    _draw_ellipse(pen, 280, 260, 140, 185)
    pen = None
    o.correctDirection()
    o.width = 560

    # Mark anchor on o, so anchors serialize.
    font.addLookup("mark", "gpos_mark2base", (), (("mark", (("latn", ("dflt",)),)),))
    font.addLookupSubtable("mark", "mark-1")
    font.addAnchorClass("mark-1", "top")
    o.addAnchorPoint("top", "base", 280, 560)

    # H.sc: a component glyph referencing H, scaled 80%.
    hsc = font.createChar(-1, "H.sc")
    hsc.addReference("H", (0.8, 0, 0, 0.8, 0, 0))
    hsc.width = 480

    # space: empty glyph.
    space = font.createChar(32, "space")
    space.width = 250

    path = tmp_path_factory.mktemp("fonts") / "BilicTest.sfd"
    font.save(str(path))
    font.close()
    return path
