"""M16.2: palettes and colour layers, kept in the font comment, each layer a glyph of its own."""

from __future__ import annotations

import pytest

from bilic_engine.commands.registry import EngineError
from test_m8_path_ops import call, session  # noqa: F401

SQUARE = [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 300, "type": "line"},
          {"x": 300, "y": 300, "type": "line"}, {"x": 300, "y": 0, "type": "line"}]


def _font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65, 66])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[{"closed": True, "points": SQUARE}])
    return fid


def _names(session, fid):
    return {g["name"] for g in call(session, "font.glyphs", fontId=fid, outlines=False)["glyphs"]}


def test_a_font_starts_with_no_colours(session):
    fid = _font(session)
    assert call(session, "color.info", fontId=fid) == {"palettes": [], "layers": {}, "colorGlyphs": []}


def test_palettes_are_normalised_and_must_match_in_length(session):
    fid = _font(session)
    r = call(session, "color.setPalettes", fontId=fid, palettes=[["#ff0000", "00ff0080"], ["#110000", "#001100"]])
    assert r["palettes"] == [["#FF0000FF", "#00FF0080"], ["#110000FF", "#001100FF"]]
    with pytest.raises(EngineError) as e:
        call(session, "color.setPalettes", fontId=fid, palettes=[["#ff0000"], ["#00ff00", "#0000ff"]])
    assert e.value.code == "palette_sizes"
    with pytest.raises(EngineError) as e:
        call(session, "color.setPalettes", fontId=fid, palettes=[["red"]])
    assert e.value.code == "bad_color"


def test_a_layer_is_a_new_glyph_as_wide_as_its_base(session):
    fid = _font(session)
    width = call(session, "glyph.get", fontId=fid, name="A")["width"]
    r = call(session, "color.addLayer", fontId=fid, glyph="A", copyOutline=True)
    assert r["layer"] == "A.color0"
    assert r["palettes"] == [["#000000FF"]]  # the first layer starts a palette
    assert r["layers"]["A"] == [{"glyph": "A.color0", "color": 0, "missing": False}]
    assert r["colorGlyphs"] == ["A"]
    layer = call(session, "glyph.get", fontId=fid, name="A.color0")
    assert layer["width"] == width and len(layer["contours"]) == 1
    second = call(session, "color.addLayer", fontId=fid, glyph="A")
    assert second["layer"] == "A.color1"
    assert second["layers"]["A"][1]["color"] is None  # later layers start with the text colour
    assert call(session, "glyph.get", fontId=fid, name="A.color1")["contours"] == []


def test_undo_takes_the_layer_glyph_away_and_redo_brings_it_back(session):
    fid = _font(session)
    call(session, "color.addLayer", fontId=fid, glyph="A", copyOutline=True)
    call(session, "font.undo", fontId=fid)
    assert "A.color0" not in _names(session, fid)
    assert call(session, "color.info", fontId=fid)["layers"] == {}
    call(session, "font.redo", fontId=fid)
    assert "A.color0" in _names(session, fid)
    assert call(session, "color.info", fontId=fid)["layers"]["A"][0]["glyph"] == "A.color0"


def test_layers_reorder_change_colour_and_go(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#00FF00", "#0000FF"]])
    for c in (0, 1, 2):
        call(session, "color.addLayer", fontId=fid, glyph="A", color=c)
    r = call(session, "color.moveLayer", fontId=fid, glyph="A", index=2, to=0)
    assert [l["glyph"] for l in r["layers"]["A"]] == ["A.color2", "A.color0", "A.color1"]
    r = call(session, "color.setLayerColor", fontId=fid, glyph="A", index=0, color=1)
    assert r["layers"]["A"][0]["color"] == 1
    with pytest.raises(EngineError) as e:
        call(session, "color.setLayerColor", fontId=fid, glyph="A", index=0, color=7)
    assert e.value.code == "bad_color_index"
    r = call(session, "color.removeLayer", fontId=fid, glyph="A", index=0)
    assert r["deleted"] == "A.color2" and "A.color2" not in _names(session, fid)
    call(session, "font.undo", fontId=fid)
    assert "A.color2" in _names(session, fid)
    assert call(session, "color.info", fontId=fid)["layers"]["A"][0]["glyph"] == "A.color2"


def test_a_colour_in_use_cannot_be_dropped_from_the_palettes(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#00FF00"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=1)
    with pytest.raises(EngineError) as e:
        call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000"]])
    assert e.value.code == "color_in_use"


def test_a_layer_cannot_have_layers(session):
    fid = _font(session)
    call(session, "color.addLayer", fontId=fid, glyph="A")
    with pytest.raises(EngineError) as e:
        call(session, "color.addLayer", fontId=fid, glyph="A.color0")
    assert e.value.code == "layer_of_layer"


def test_colours_live_beside_metrics_keys_and_survive_sfd_and_bfp(session, tmp_path):
    fid = _font(session)
    call(session, "glyph.setOutline", fontId=fid, name="B", contours=[{"closed": True, "points": SQUARE}])
    call(session, "metrics.setKey", fontId=fid, glyph="B", side="left", key="=A")
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000"], ["#00FFFF"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", copyOutline=True)
    for ext in ("sfd", "bfp"):
        path = str(tmp_path / f"Warna.{ext}")
        call(session, "font.save", fontId=fid, path=path)
        call(session, "font.close", fontId=fid)
        fid = call(session, "font.open", path=path)["id"]
        info = call(session, "color.info", fontId=fid)
        assert info["palettes"] == [["#FF0000FF"], ["#00FFFFFF"]]
        assert info["layers"]["A"] == [{"glyph": "A.color0", "color": 0, "missing": False}]
        assert len(call(session, "glyph.get", fontId=fid, name="A.color0")["contours"]) == 1
        assert call(session, "metrics.keys", fontId=fid)["keys"]["B"] == {"left": "=A"}


def test_a_deleted_layer_glyph_shows_as_missing(session):
    fid = _font(session)
    call(session, "color.addLayer", fontId=fid, glyph="A")
    call(session, "glyph.delete", fontId=fid, names=["A.color0"])
    assert call(session, "color.info", fontId=fid)["layers"]["A"][0]["missing"] is True


def test_removing_a_colour_keeps_later_layers_on_their_colour(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#00FF00", "#0000FF"], ["#110000", "#001100", "#000011"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=2)
    with pytest.raises(EngineError) as e:
        call(session, "color.removeColor", fontId=fid, index=2)
    assert e.value.code == "color_in_use"
    r = call(session, "color.removeColor", fontId=fid, index=1)
    assert r["palettes"] == [["#FF0000FF", "#0000FFFF"], ["#110000FF", "#000011FF"]]
    assert r["layers"]["A"][0]["color"] == 1  # still blue
    call(session, "font.undo", fontId=fid)
    info = call(session, "color.info", fontId=fid)
    assert len(info["palettes"][0]) == 3 and info["layers"]["A"][0]["color"] == 2


def test_the_preview_carries_colour_layers_and_their_outlines(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#00FF00"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=1, copyOutline=True)
    p = call(session, "font.preview", fontId=fid, text="AB")
    assert p["colors"]["palettes"] == [["#FF0000FF", "#00FF00FF"]]
    assert p["colors"]["layers"] == {"A": [{"glyph": "A.color0", "color": 1}]}
    assert p["paths"]["A.color0"].startswith("M")
    plain = call(session, "font.preview", fontId=fid, text="B")
    assert plain["colors"]["layers"] == {}


@pytest.mark.parametrize("ext", [".otf", ".ttf", ".woff2"])
def test_export_writes_cpal_and_colr_v0(session, tmp_path, ext):
    from fontTools.ttLib import TTFont

    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF000080", "#00FF00"], ["#0000FF", "#FFFFFF"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=1, copyOutline=True)
    call(session, "color.addLayer", fontId=fid, glyph="A", copyOutline=True)  # no colour: the text colour
    out = tmp_path / f"color{ext}"
    res = call(session, "font.export", fontId=fid, path=str(out))
    assert {k: res["color"][k] for k in ("colorGlyphs", "palettes", "colors", "format")} == {"colorGlyphs": 1, "palettes": 2, "colors": 2, "format": "colr0"}
    tt = TTFont(str(out))
    assert tt["COLR"].version == 0
    layers = [(l.name, l.colorID) for l in tt["COLR"].ColorLayers["A"]]
    assert layers == [("A.color0", 1), ("A.color1", 0xFFFF)]
    cpal = tt["CPAL"]
    assert [(c.red, c.green, c.blue, c.alpha) for c in cpal.palettes[0]] == [(255, 0, 0, 128), (0, 255, 0, 255)]
    assert (cpal.palettes[1][0].blue, cpal.numPaletteEntries) == (255, 2)
    # The colour glyph keeps its outline as the plain fallback, and the font itself is unchanged.
    assert tt.getGlyphSet()["A"] is not None and "A" in tt.getBestCmap().values()
    assert call(session, "color.info", fontId=fid)["colorGlyphs"] == ["A"]


def test_export_without_colour_glyphs_adds_no_colour_tables(session, tmp_path):
    from fontTools.ttLib import TTFont

    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000"]])
    out = tmp_path / "plain.otf"
    assert call(session, "font.export", fontId=fid, path=str(out))["color"] is None
    tt = TTFont(str(out))
    assert "COLR" not in tt and "CPAL" not in tt


def test_a_layer_takes_a_gradient_and_gives_it_back(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#0000FF", "#00FF00"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=1, copyOutline=True)
    info = call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=0, paint={"type": "linear"})
    paint = info["layers"]["A"][0]["paint"]
    assert paint["type"] == "linear" and paint["start"][1] < paint["end"][1]
    assert [s["color"] for s in paint["stops"]] == [1, 2]
    radial = {"type": "radial", "center": [300, 300], "radius": 200,
              "stops": [{"offset": 1, "color": None}, {"offset": 0, "color": 2}]}
    paint = call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=0, paint=radial)["layers"]["A"][0]["paint"]
    assert paint == {"type": "radial", "center": [300.0, 300.0], "radius": 200.0,
                     "stops": [{"offset": 0.0, "color": 2}, {"offset": 1.0, "color": None}]}
    # A stop's colour is in use: removing a colour before it shifts the stop, and the stop's own colour is refused.
    with pytest.raises(EngineError) as e:
        call(session, "color.removeColor", fontId=fid, index=2)
    assert e.value.code == "color_in_use"
    call(session, "color.removeColor", fontId=fid, index=0)
    assert call(session, "color.info", fontId=fid)["layers"]["A"][0]["paint"]["stops"][0]["color"] == 1
    call(session, "font.undo", fontId=fid)
    with pytest.raises(EngineError):
        call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=0,
             paint={"type": "linear", "start": [0, 0], "end": [0, 0], "stops": radial["stops"]})
    with pytest.raises(EngineError):
        call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=0,
             paint={"type": "radial", "stops": [{"offset": 0, "color": 9}, {"offset": 1, "color": 0}]})
    assert "paint" not in call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=0)["layers"]["A"][0]


def _graded(session):
    fid = _font(session)
    call(session, "color.setPalettes", fontId=fid, palettes=[["#FF0000", "#0000FF80"], ["#00FF00", "#FFFFFF"]])
    call(session, "color.addLayer", fontId=fid, glyph="A", color=0, copyOutline=True)
    call(session, "color.addLayer", fontId=fid, glyph="A", copyOutline=True)
    call(session, "color.setLayerPaint", fontId=fid, glyph="A", index=1, paint={
        "type": "linear", "start": [0, 0], "end": [0, 500],
        "stops": [{"offset": 0, "color": 1}, {"offset": 1, "color": None}]})
    return fid


def test_a_gradient_exports_as_colr_v1(session, tmp_path):
    from fontTools.ttLib import TTFont

    fid = _graded(session)
    out = tmp_path / "grad.ttf"
    res = call(session, "font.export", fontId=fid, path=str(out))["color"]
    assert (res["format"], res["gradients"]) == ("colr1", 1)
    colr = TTFont(str(out))["COLR"]
    assert colr.version == 1
    rec = {r.BaseGlyph: r.Paint for r in colr.table.BaseGlyphList.BaseGlyphPaintRecord}["A"]
    layers = colr.table.LayerList.Paint[rec.FirstLayerIndex:rec.FirstLayerIndex + rec.NumLayers]
    assert [p.Glyph for p in layers] == ["A.color0", "A.color1"]
    assert layers[0].Paint.Format == 2 and layers[0].Paint.PaletteIndex == 0
    grad = layers[1].Paint
    assert grad.Format == 4 and (grad.x0, grad.y0, grad.x1, grad.y1) == (0, 0, 0, 500)
    assert [(s.StopOffset, s.PaletteIndex) for s in grad.ColorLine.ColorStop] == [(0, 1), (1, 0xFFFF)]


def test_colr_v0_flattens_gradients_and_warns(session, tmp_path):
    from fontTools.ttLib import TTFont

    fid = _graded(session)
    out = tmp_path / "flat.otf"
    res = call(session, "font.export", fontId=fid, path=str(out), colorFormat="colr0")["color"]
    assert res["format"] == "colr0" and "no gradients" in res["warnings"][0]
    assert [(l.name, l.colorID) for l in TTFont(str(out))["COLR"].ColorLayers["A"]] == [("A.color0", 0), ("A.color1", 1)]


def test_svg_glyphs_are_built_from_the_layers(session, tmp_path):
    from fontTools.ttLib import TTFont

    fid = _graded(session)
    out = tmp_path / "svg.woff2"
    res = call(session, "font.export", fontId=fid, path=str(out), colorFormat="none", svgGlyphs=True)["color"]
    assert res["format"] is None and res["svg"] and any("first palette" in w for w in res["warnings"])
    tt = TTFont(str(out))
    assert "COLR" not in tt
    gid = tt.getGlyphID("A")
    (doc,) = tt["SVG "].docList
    assert (doc.startGlyphID, doc.endGlyphID) == (gid, gid)
    assert f'id="glyph{gid}"' in doc.data and 'fill="#FF0000"' in doc.data
    assert "<linearGradient" in doc.data and 'stop-color="#0000FF" stop-opacity="0.502"' in doc.data
    assert 'stop-color="currentColor"' in doc.data
    import xml.dom.minidom

    xml.dom.minidom.parseString(doc.data)  # well-formed


def test_ai_designer_and_mcp_offer_the_colour_commands(session):
    from bilic_engine.agent.tools import DESIGN, READ, run_engine_tool
    from bilic_engine.commands import REGISTRY
    from bilic_engine.mcp.protocol import McpServer
    from test_m5_mcp import Client

    colour = {n for n in REGISTRY.names() if n.startswith("color.")}
    assert "color.info" in READ and colour <= set(DESIGN)
    # The AI works on its own font: a palette, a layer with the glyph's outline, a gradient on it.
    fid = _font(session)
    assert not run_engine_tool(session, fid, "color.setPalettes", {"palettes": [["#202020", "#d4a017"]]})[1]
    assert not run_engine_tool(session, fid, "color.addLayer", {"glyph": "A", "color": 0, "copyOutline": True})[1]
    assert not run_engine_tool(session, fid, "color.setLayerPaint", {"glyph": "A", "index": 0, "paint": {"type": "linear"}})[1]
    _blocks, err, info = run_engine_tool(session, fid, "color.info", {})
    assert not err and info["layers"]["A"][0]["paint"]["type"] == "linear"

    c = Client(McpServer(session))
    c.result("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "pytest"}})
    tools = {t["name"] for t in c.result("tools/list")["tools"]}
    assert {n.replace(".", "_") for n in colour} <= tools
    assert "skill://color-fonts" in {r["uri"] for r in c.result("resources/list")["resources"]}
    msg = c.result("prompts/get", {"name": "color_glyphs", "arguments": {"fontId": fid, "goal": "gold capitals"}})
    text = msg["messages"][0]["content"]["text"]
    assert "gold capitals" in text and "skill://color-fonts" in text and "color_addLayer" in text
