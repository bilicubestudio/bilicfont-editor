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
    assert res["color"] == {"colorGlyphs": 1, "palettes": 2, "colors": 2}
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
