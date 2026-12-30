"""Pasting SVG: markup becomes contours in font units, one SVG unit per unit, y flipped at the baseline."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError

from test_m8_path_ops import call as _call, session  # noqa: F401


@pytest.fixture
def call(session):
    return lambda name, **kw: _call(session, name, **kw)


def bbox(contours):
    xs = [p["x"] for c in contours for p in c["points"]]
    ys = [p["y"] for c in contours for p in c["points"]]
    return min(xs), min(ys), max(xs), max(ys)


def test_rect_keeps_its_size_whatever_the_svg_size(call):
    for root in ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200">',
                 '<svg xmlns="http://www.w3.org/2000/svg" width="3in" height="2in" viewBox="-50 -50 300 200">'):
        out = call("svg.toContours", svg=root + '<rect x="10" y="-80" width="100" height="50"/></svg>')
        assert len(out["contours"]) == 1
        assert bbox(out["contours"]) == (10, 30, 110, 80)


def test_groups_transforms_and_curves(call):
    svg = ('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
           '<g transform="translate(100,0) scale(2)"><circle cx="20" cy="-20" r="10"/></g>'
           '<path d="M0 0 C0 -50 50 -50 50 0 Z"/></svg>')
    out = call("svg.toContours", svg=svg)
    assert len(out["contours"]) == 2
    circle = max(out["contours"], key=lambda c: bbox([c])[2])
    x0, y0, x1, y1 = bbox([circle])
    assert (abs(x0 - 120) <= 1, abs(x1 - 160) <= 1, abs(y0 - 20) <= 1, abs(y1 - 60) <= 1) == (True,) * 4
    assert any("type" not in p for c in out["contours"] for p in c["points"])  # curves kept as curves


def test_quadratic_and_rejects(call):
    out = call("svg.toContours", svg='<svg xmlns="http://www.w3.org/2000/svg"><circle cx="0" cy="0" r="100"/></svg>',
               quadratic=True)
    assert any(p.get("type") == "qcurve" for p in out["contours"][0]["points"])
    with pytest.raises(EngineError):
        call("svg.toContours", svg="M0 0 L10 10")
