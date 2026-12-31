"""M16.1: the .bfp project file, one zip with the font as .sfd and the project's settings."""

from __future__ import annotations

import json
import zipfile

import pytest

from bilic_engine import bfp
from test_m8_path_ops import call, session  # noqa: F401

SQUARE = [{"x": 0, "y": 0, "type": "line"}, {"x": 0, "y": 300, "type": "line"},
          {"x": 300, "y": 300, "type": "line"}, {"x": 300, "y": 0, "type": "line"}]


def _font_with_a(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    call(session, "glyph.setOutline", fontId=fid, name="A", contours=[{"closed": True, "points": SQUARE}])
    return fid


def test_save_writes_a_marked_zip_with_the_font_and_settings(session, tmp_path):
    fid = _font_with_a(session)
    path = str(tmp_path / "Masa.bfp")
    r = call(session, "font.save", fontId=fid, path=path)
    assert r["savePath"] == path and not r["dirty"]
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        assert names[0] == bfp.MARKER
        assert {"project.json", "font.sfd"} <= set(names)
        meta = json.loads(z.read("project.json"))
        assert meta["format"] == "bilicfont-project" and meta["version"] == 1
        assert z.read("font.sfd").startswith(b"SplineFontDB")
    assert not (tmp_path / "Masa.bfp.part").exists()


def test_a_project_opens_with_its_outlines_and_saves_back_to_itself(session, tmp_path):
    path = str(tmp_path / "Masa.bfp")
    fid = _font_with_a(session)
    call(session, "font.save", fontId=fid, path=path)
    call(session, "font.close", fontId=fid)
    opened = call(session, "font.open", path=path)
    assert opened["savePath"] == path and opened["sourcePath"] == path
    g = call(session, "glyph.get", fontId=opened["id"], name="A")
    assert len(g["contours"]) == 1 and len(g["contours"][0]["points"]) == 4
    # Without a path, Save goes back to the project, not to a stray .sfd.
    call(session, "glyph.setWidth", fontId=opened["id"], name="A", width=640)
    again = call(session, "font.save", fontId=opened["id"])
    assert again["savePath"] == path
    reopened = call(session, "font.open", path=str(tmp_path / "Masa.bfp"))
    assert reopened["id"] == opened["id"] and reopened.get("alreadyOpen")


def test_opening_the_same_project_twice_gives_the_open_font(session, tmp_path):
    path = str(tmp_path / "Masa.bfp")
    call(session, "font.save", fontId=_font_with_a(session), path=path)
    first = call(session, "font.open", path=path)
    assert call(session, "font.open", path=path)["id"] == first["id"]


def test_project_settings_survive_a_save(session, tmp_path):
    path = str(tmp_path / "Masa.bfp")
    fid = _font_with_a(session)
    session.fonts[fid].project = {"palettes": [["#ff0000"]]}
    call(session, "font.save", fontId=fid, path=path)
    sfd, project, folder = bfp.read(path)
    assert project == {"palettes": [["#ff0000"]]}


def test_another_programs_bfp_is_refused(session, tmp_path):
    other = tmp_path / "bench.bfp"
    other.write_bytes(b"<BenchmarkFactoryProject/>")
    with pytest.raises(Exception, match="not a BilicFont project"):
        call(session, "font.open", path=str(other))
    zipped = tmp_path / "zip.bfp"
    with zipfile.ZipFile(zipped, "w") as z:
        z.writestr("readme.txt", "hello")
    with pytest.raises(Exception, match="not a BilicFont project"):
        call(session, "font.open", path=str(zipped))


def test_a_project_from_a_newer_app_is_refused(session, tmp_path):
    path = tmp_path / "new.bfp"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(bfp.MARKER, "")
        z.writestr("project.json", json.dumps({"format": "bilicfont-project", "version": 99}))
        z.writestr("font.sfd", "SplineFontDB: 3.0\n")
    with pytest.raises(Exception, match="newer BilicFont Editor"):
        call(session, "font.open", path=str(path))


def test_sfd_still_saves_as_before(session, tmp_path):
    path = str(tmp_path / "Masa.sfd")
    r = call(session, "font.save", fontId=_font_with_a(session), path=path)
    assert r["savePath"] == path
    assert open(path, "rb").read().startswith(b"SplineFontDB")


def test_a_family_master_kept_as_bfp_must_be_saved_as_sfd(session, tmp_path):
    fid = _font_with_a(session)
    call(session, "font.save", fontId=fid, path=str(tmp_path / "Regular.bfp"))
    fam = call(session, "family.create", fontId=fid, axes=[{"tag": "wght", "name": "Weight", "minimum": 100, "default": 400, "maximum": 900}], name="Regular")
    with pytest.raises(Exception, match=r"save master Regular as \.sfd"):
        call(session, "family.save", familyId=fam["id"], path=str(tmp_path / "Masa.designspace"))
