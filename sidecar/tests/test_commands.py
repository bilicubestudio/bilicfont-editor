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


def test_registry_describes_commands():
    names = REGISTRY.names()
    for expected in ["engine.info", "font.new", "font.open", "font.glyphs", "glyph.get",
                     "font.save", "font.export", "font.close", "font.setInfo"]:
        assert expected in names
    desc = {d["name"]: d for d in REGISTRY.describe()}
    assert desc["font.open"]["params"]["required"] == ["path"]
    assert desc["font.open"]["params"]["properties"]["path"]["type"] == "string"
    assert desc["font.setInfo"]["mutates"] is True


def test_validation_errors(session):
    with pytest.raises(EngineError) as e:
        call(session, "font.open")
    assert e.value.code == "invalid_params"
    with pytest.raises(EngineError) as e:
        call(session, "font.open", path=123)
    assert e.value.code == "invalid_params"
    with pytest.raises(EngineError) as e:
        call(session, "font.open", path="x", bogus=1)
    assert e.value.code == "invalid_params"
    with pytest.raises(EngineError) as e:
        call(session, "no.such.command")
    assert e.value.code == "method_not_found"


def test_open_glyphs_and_get(session, events, test_font_path):
    info = call(session, "font.open", path=str(test_font_path))
    assert info["id"] == "f1" and info["dirty"] is False
    assert info["savePath"] == str(test_font_path)
    assert events == [{"type": "font.opened", "origin": "app", "fontId": "f1"}]

    grid = call(session, "font.glyphs", fontId="f1")
    by_name = {g["name"]: g for g in grid["glyphs"]}
    assert grid["unitsPerEm"] == 1000
    assert by_name["H"]["svgPath"].startswith("M60 0L60 700") and by_name["H"]["svgPath"].endswith("Z")
    assert "C" in by_name["o"]["svgPath"]
    # Component glyph is decomposed for display: H scaled by 0.8.
    assert by_name["H.sc"]["hasComponents"] is True
    assert by_name["H.sc"]["svgPath"].startswith("M48 0L48 560")
    assert by_name["space"]["svgPath"] == ""

    no_outlines = call(session, "font.glyphs", fontId="f1", outlines=False)
    assert "svgPath" not in no_outlines["glyphs"][0]

    assert call(session, "glyph.get", fontId="f1", name="H")["width"] == 600
    with pytest.raises(EngineError) as e:
        call(session, "glyph.get", fontId="f1", name="nope")
    assert e.value.code == "unknown_glyph"


def test_edit_save_close_flow(session, events, test_font_path, tmp_path):
    fid = call(session, "font.open", path=str(test_font_path))["id"]
    call(session, "font.setInfo", fontId=fid, familyName="Renamed")
    assert events[-1].pop("history")["undoLabel"] == "Change font info"
    assert events[-1] == {"type": "font.changed", "origin": "app", "fontId": fid, "dirty": True, "fields": ["familyname"]}

    with pytest.raises(EngineError) as e:
        call(session, "font.close", fontId=fid)
    assert e.value.code == "unsaved_changes"

    out = tmp_path / "Renamed.sfd"
    saved = call(session, "font.save", fontId=fid, path=str(out))
    assert saved["dirty"] is False and saved["savePath"] == str(out)
    assert events[-1]["type"] == "font.saved"

    otf = tmp_path / "Renamed.otf"
    assert call(session, "font.export", fontId=fid, path=str(otf))["format"] == "otf"
    assert otf.stat().st_size > 0
    with pytest.raises(EngineError):
        call(session, "font.export", fontId=fid, path=str(tmp_path / "x.doc"))

    call(session, "font.close", fontId=fid)
    assert session.fonts == {}

    reopened = call(session, "font.open", path=str(out))
    assert reopened["familyName"] == "Renamed"


def test_new_font_needs_path_and_sfd(session, tmp_path):
    info = call(session, "font.new", familyName="Bilic Sans", unitsPerEm=2048)
    assert info["unitsPerEm"] == 2048 and info["fontName"] == "BilicSans-Regular" and info["dirty"] is True
    with pytest.raises(EngineError) as e:
        call(session, "font.save", fontId=info["id"])
    assert e.value.code == "needs_path"
    with pytest.raises(EngineError) as e:
        call(session, "font.save", fontId=info["id"], path=str(tmp_path / "a.otf"))
    assert e.value.code == "invalid_params"
    call(session, "font.close", fontId=info["id"], force=True)


def test_open_missing_file(session, tmp_path):
    with pytest.raises(EngineError) as e:
        call(session, "font.open", path=str(tmp_path / "missing.otf"))
    assert e.value.code == "not_found"


def test_reopening_a_loaded_file_reuses_its_entry(session, test_font_path):
    """FontForge returns the loaded font for a file that is already open; no second entry may share it."""
    first = REGISTRY.call(session, "font.open", {"path": str(test_font_path)})
    again = REGISTRY.call(session, "font.open", {"path": str(test_font_path)})
    assert again["id"] == first["id"] and again.get("alreadyOpen") is True
    assert len(session.fonts) == 1


def test_new_font_has_x_height_and_cap_height(session):
    info = call(session, "font.new", unitsPerEm=1000)
    assert info["xHeight"] == 500
    assert info["capHeight"] == 700
    info = call(session, "font.new", unitsPerEm=2048)
    assert (info["xHeight"], info["capHeight"]) == (1024, 1434)
