"""M13.9: recovery copies of unsaved fonts."""

from __future__ import annotations

import os
import tempfile

from bilic_engine.commands import REGISTRY, Session


def call(session, name, /, **params):
    return REGISTRY.call(session, name, params)


def _font_with_a(session):
    fid = call(session, "font.new", familyName="Rescue")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[65])
    return fid


def test_copy_is_listed_reopened_unsaved_and_points_at_the_original():
    s = Session()
    folder = tempfile.mkdtemp(prefix="bilic-rec-")
    work = os.path.join(tempfile.mkdtemp(), "mine.sfd")
    fid = _font_with_a(s)
    call(s, "font.save", fontId=fid, path=work)
    call(s, "font.addGlyphs", fontId=fid, unicodes=[66])
    call(s, "recovery.save", fontId=fid, folder=folder, key="run1-f1")
    # The user's own file is untouched and the summary still names it.
    assert call(s, "font.info", fontId=fid)["path"] == work
    items = call(s, "recovery.list", folder=folder)
    assert [i["key"] for i in items] == ["run1-f1"]
    assert items[0]["familyName"] == "Rescue" and items[0]["savePath"] == work
    # Opening the original again finds the open font, not a second copy.
    assert call(s, "font.open", path=work).get("alreadyOpen")

    s2 = Session()  # the next launch
    got = call(s2, "recovery.open", folder=folder, key="run1-f1")
    assert got["dirty"] is True and got["savePath"] == work
    assert "B" in s2.get(got["id"]).font
    call(s2, "recovery.discard", folder=folder, key="run1-f1")
    assert call(s2, "recovery.list", folder=folder) == []
    assert not [n for n in os.listdir(folder) if n.startswith("run1-f1")]
    s.close_all()
    s2.close_all()


def test_bad_keys_and_missing_folders():
    s = Session()
    fid = _font_with_a(s)
    folder = tempfile.mkdtemp(prefix="bilic-rec-")
    assert call(s, "recovery.list", folder=os.path.join(folder, "none")) == []
    try:
        call(s, "recovery.save", fontId=fid, folder=folder, key="../evil")
    except Exception as exc:
        assert "recovery key" in str(exc)
    else:
        raise AssertionError("a key with a path in it was accepted")
