from __future__ import annotations

import pytest

from bilic_engine.commands import REGISTRY, EngineError, Session


@pytest.fixture
def session():
    s = Session()
    yield s
    s.close_all()


@pytest.fixture
def events(session):
    seen = []
    session.subscribe(seen.append)
    return seen


def call(session, name, /, **params):
    return REGISTRY.call(session, name, params)


SQUARE = [{"closed": True, "points": [
    {"x": 100, "y": 0, "type": "line"},
    {"x": 100, "y": 500, "type": "line"},
    {"x": 400, "y": 500, "type": "line"},
    {"x": 400, "y": 0, "type": "line"},
]}]

# Closed cubic contour whose list starts with an on-curve point and ends with the
# two off-curve points leading back to it (the way the pen tool closes a path).
DROP = [{"closed": True, "points": [
    {"x": 250, "y": 0, "type": "curve"},
    {"x": 250, "y": 300, "type": "line"},
    {"x": 400, "y": 300},
    {"x": 400, "y": 0},
]}]


def test_layers_and_glyph_payload(session, test_font_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    layers = call(session, "font.layers", fontId=fid)
    assert [l["name"] for l in layers] == ["Back", "Fore"]
    assert next(l for l in layers if l["name"] == "Back")["background"] is True

    o = call(session, "glyph.get", fontId=fid, name="o")
    assert o["layer"] == "Fore" and o["otherLayers"] == {"Back": []}
    assert o["history"] == {"canUndo": False, "canRedo": False, "undoLabel": None, "redoLabel": None}
    sc = call(session, "glyph.get", fontId=fid, name="H.sc")
    assert sc["contours"] == [] and sc["componentContours"][0]["points"][0] == {"x": 48, "y": 0, "type": "line", "smooth": False}

    info = call(session, "font.info", fontId=fid)
    assert info["capHeight"] == 700 and info["xHeight"] is None  # no "x" glyph, OS/2 empty

    with pytest.raises(EngineError) as e:
        call(session, "glyph.get", fontId=fid, name="o", layer="Nope")
    assert e.value.code == "unknown_layer"


def test_set_outline_undo_redo(session, events, test_font_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    original = call(session, "glyph.get", fontId=fid, name="H")

    edited = call(session, "glyph.setOutline", fontId=fid, name="H", contours=SQUARE, width=520, label="Draw square")
    assert [(p["x"], p["y"]) for p in edited["contours"][0]["points"]] == [(100, 0), (100, 500), (400, 500), (400, 0)]
    assert edited["width"] == 520
    assert edited["history"]["undoLabel"] == "Draw square"
    assert events[-1].pop("history")["canUndo"] is True
    assert events[-1] == {"type": "font.changed", "origin": "app", "fontId": fid, "dirty": True, "glyphs": ["H"]}
    assert call(session, "font.glyphs", fontId=fid, names=["H", "missing"])["glyphs"][0]["svgPath"] == "M100 0L100 500L400 500L400 0Z"

    undone = call(session, "font.undo", fontId=fid)
    assert undone["glyphs"] == ["H"] and undone["history"]["canRedo"] is True
    back = call(session, "glyph.get", fontId=fid, name="H")
    assert back["contours"] == original["contours"] and back["width"] == original["width"]

    call(session, "font.redo", fontId=fid)
    assert call(session, "glyph.get", fontId=fid, name="H")["width"] == 520

    # A new change clears the redo stack.
    call(session, "font.undo", fontId=fid)
    call(session, "glyph.setWidth", fontId=fid, name="H", width=610)
    assert call(session, "font.history", fontId=fid)["canRedo"] is False
    with pytest.raises(EngineError) as e:
        call(session, "font.redo", fontId=fid)
    assert e.value.code == "nothing_to_redo"


def test_background_layer_and_closing_offcurves(session, test_font_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    g = call(session, "glyph.setOutline", fontId=fid, name="o", layer="Back", contours=DROP)
    assert g["layer"] == "Back"
    pts = g["contours"][0]["points"]
    assert pts[0] == {"x": 250, "y": 0, "type": "curve", "smooth": False}
    assert len(pts) == 4 and "type" not in pts[-1]
    # Foreground untouched, background visible from the Fore view.
    fore = call(session, "glyph.get", fontId=fid, name="o")
    assert len(fore["contours"]) == 2 and fore["otherLayers"]["Back"] == g["contours"]


def test_invalid_outlines_change_nothing(session, test_font_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    bad = [
        [{"closed": True, "points": [{"x": 0, "y": 0, "type": "curve"}, {"x": 5, "y": 5}, {"x": 9, "y": 0, "type": "curve"}]}],
        [{"closed": True, "points": [{"x": "a", "y": 0, "type": "line"}]}],
        [{"closed": True, "points": [{"x": 0, "y": 0, "type": "move"}]}],
        ["not a contour"],
    ]
    for contours in bad:
        with pytest.raises(EngineError) as e:
            call(session, "glyph.setOutline", fontId=fid, name="H", contours=contours)
        assert e.value.code == "invalid_outline"
    assert call(session, "font.history", fontId=fid)["canUndo"] is False
    assert len(call(session, "glyph.get", fontId=fid, name="H")["contours"][0]["points"]) == 12


def test_quadratic_layer_converts_cubic_input(session):
    fid = call(session, "font.new", familyName="Quad")["id"]
    session.get(fid).font.is_quadratic = True
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x6F])
    g = call(session, "glyph.setOutline", fontId=fid, name="o", contours=DROP)
    types = {p.get("type") for p in g["contours"][0]["points"]}
    assert "qcurve" in types and "curve" not in types


MIXED = [{"closed": True, "points": [
    {"x": 0, "y": 0, "type": "line"},
    {"x": 150, "y": 300},  # one quadratic control
    {"x": 300, "y": 0, "type": "qcurve"},
    {"x": 300, "y": -100},
    {"x": 0, "y": -100},
    {"x": 0, "y": 0, "type": "curve"},
]}]


@pytest.mark.parametrize("quadratic", [False, True])
def test_mixed_segments_are_accepted(session, quadratic):
    """The pen tool may add cubic segments to a contour the engine converted to quadratic."""
    fid = call(session, "font.new", familyName="Mixed")["id"]
    session.get(fid).font.is_quadratic = quadratic
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41])
    g = call(session, "glyph.setOutline", fontId=fid, name="A", contours=MIXED)
    pts = g["contours"][0]["points"]
    types = {p.get("type") for p in pts} - {None}
    assert types <= ({"line", "qcurve"} if quadratic else {"line", "curve"})
    if not quadratic:
        # Exact elevation of (0,0)-(150,300)-(300,0): controls at 2/3 towards (150,300).
        assert {"x": 100, "y": 200} in pts and {"x": 200, "y": 200} in pts
    assert -80 < g["bbox"][1] < -70 and 140 < g["bbox"][3] <= 150  # curve extrema, not control points


def test_add_glyphs_and_undo(session):
    fid = call(session, "font.new", familyName="Blank")["id"]
    added = call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41, 0x20, 0x41, 0x61])
    assert added["added"] == ["A", "space", "a"]
    by_name = {g["name"]: g for g in call(session, "font.glyphs", fontId=fid)["glyphs"]}
    assert by_name["A"]["unicode"] == 0x41 and by_name["A"]["width"] == 500 and by_name["space"]["width"] == 250
    assert call(session, "font.addGlyphs", fontId=fid, unicodes=[0x41])["added"] == []

    call(session, "font.undo", fontId=fid)
    assert call(session, "font.info", fontId=fid)["glyphCount"] == 0
    call(session, "font.redo", fontId=fid)
    assert call(session, "font.info", fontId=fid)["glyphCount"] == 3
    with pytest.raises(EngineError):
        call(session, "font.addGlyphs", fontId=fid, unicodes=[-1])


def test_add_glyphs_names_and_zero_width_marks(session):
    fid = call(session, "font.new", familyName="Blank")["id"]
    added = call(session, "font.addGlyphs", fontId=fid, unicodes=[0xC1, 0x301, 0x1EA0, 0x20AB])["added"]
    assert added[:2] == ["Aacute", "acutecomb"] and added[3] == "dong"
    assert added[2] in ("Adotbelow", "uni1EA0")
    by_name = {g["name"]: g for g in call(session, "font.glyphs", fontId=fid)["glyphs"]}
    assert by_name["acutecomb"]["width"] == 0 and by_name["Aacute"]["width"] == 500


def test_set_info_is_undoable(session, test_font_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    before = call(session, "font.info", fontId=fid)["familyName"]
    call(session, "font.setInfo", fontId=fid, familyName="Other")
    call(session, "font.undo", fontId=fid)
    assert call(session, "font.info", fontId=fid)["familyName"] == before
