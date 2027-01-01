"""M19.4: non-linear transform, perspective and text outlines."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from bilic_engine.commands import distort_commands
from test_m8_path_ops import call, session, square  # noqa: F401


def font(session, family, glyphs="AB", w=400):
    fid = call(session, "font.new", familyName=family)["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(g) for g in glyphs])
    for g in glyphs:
        call(session, "glyph.setOutline", fontId=fid, name=g, contours=[square(100, 0, 100 + w, 700)], width=600)
    return fid


def box(session, fid, name):
    return tuple(round(v) for v in session.get(fid).font[name].boundingBox())


def test_nonlinear_slant_undo_and_components(session):
    fid = font(session, "Nl One")
    f = session.get(fid).font
    f.createChar(-1, "AB").addReference("A", (1, 0, 0, 1, 0, 0))
    f["AB"].width = 600
    dry = call(session, "glyphs.nonlinear", fontId=fid, glyphs=["A", "AB"], x="x + y/5", dryRun=True)
    assert box(session, fid, "A") == (100, 0, 500, 700) and f["AB"].references  # dry run changes nothing
    assert dry["components"] == ["AB"] and [p["name"] for p in dry["preview"]] == ["A", "AB"]
    assert dry["preview"][0]["before"] and dry["preview"][0]["after"] != dry["preview"][0]["before"]

    r = call(session, "glyphs.nonlinear", fontId=fid, glyphs=["A", "AB"], x="x + y/5")
    assert box(session, fid, "A") == (100, 0, 640, 700)
    assert box(session, fid, "AB") == (100, 0, 640, 700) and not f["AB"].references  # component became outline
    assert r["history"]["undoLabel"] == "Non-linear transform 2 glyphs"
    call(session, "font.undo", fontId=fid)
    assert box(session, fid, "A") == (100, 0, 500, 700)
    assert [x[0] for x in f["AB"].references] == ["A"] and len(f["AB"].foreground) == 0
    call(session, "font.redo", fontId=fid)
    assert box(session, fid, "A") == (100, 0, 640, 700)


def test_nonlinear_refusals(session):
    fid = font(session, "Nl Two")
    for kw, code in ((dict(x="x+"), "invalid_params"), (dict(x="x", y="y"), "nothing_to_do"),
                     (dict(x="log(x-x)"), "invalid_params"), (dict(x="x/0"), "invalid_params"),
                     (dict(x=""), "invalid_params"), (dict(x="x" * 501), "invalid_params")):
        with pytest.raises(EngineError) as e:
            call(session, "glyphs.nonlinear", fontId=fid, glyphs=["A"], **kw)
        assert e.value.code == code, kw
        assert box(session, fid, "A") == (100, 0, 500, 700), kw  # left as it was
    with pytest.raises(EngineError):
        call(session, "glyphs.nonlinear", fontId=fid, glyphs=["nope"], x="x*2")


def test_perspective(session):
    fid = font(session, "Persp")
    f = session.get(fid).font
    x0, y0, x1, y1 = box(session, fid, "A")
    call(session, "glyphs.perspective", fontId=fid, glyphs=["A"], tilt=40)
    top = sorted(p.x for c in f["A"].foreground for p in c if p.on_curve and p.y > 300)
    bottom = sorted(p.x for c in f["A"].foreground for p in c if p.on_curve and p.y < 300)
    # tilted back: the top gets narrower than the bottom and the glyph shorter, around its centre
    assert top[-1] - top[0] < bottom[-1] - bottom[0]
    nb = box(session, fid, "A")
    assert nb[3] - nb[1] < y1 - y0 and nb[1] > y0 and nb[3] < y1
    call(session, "font.undo", fontId=fid)
    call(session, "glyphs.perspective", fontId=fid, glyphs=["A"], turn=40, origin="baseline")
    right = [p.y for c in f["A"].foreground for p in c if p.on_curve and p.x > 300]
    left = [p.y for c in f["A"].foreground for p in c if p.on_curve and p.x < 300]
    assert max(right) - min(right) < max(left) - min(left)  # right side goes back: shorter
    assert min(p.y for c in f["A"].foreground for p in c) == 0  # baseline stays put
    call(session, "font.undo", fontId=fid)
    for kw in (dict(tilt=0, turn=0), dict(tilt=85), dict(tilt=80, distance=300), dict(tilt=10, distance=100),
               dict(tilt=10, origin="top")):
        with pytest.raises(EngineError):
            call(session, "glyphs.perspective", fontId=fid, glyphs=["A"], **kw)
    assert box(session, fid, "A") == (x0, y0, x1, y1)


def test_perspective_formula_numbers():
    xe, ye = distort_commands.perspective_formula(-30, 20, 2000, -50.5, 0)
    assert "e" not in xe.replace("(0-", "") and "(0-50.5)" in xe and ye.startswith("0+")


def test_insert_text(session):
    src = font(session, "Text Source", "Hi", w=300)
    dst = font(session, "Text Target", "Z")
    f = session.get(dst).font
    dry = call(session, "glyph.insertText", fontId=dst, glyph="Z", text="Hi€", source={"fontId": src}, dryRun=True)
    assert dry["missing"] == ["€"] and dry["contours"] == 2 and len(f["Z"].foreground) == 1
    r = call(session, "glyph.insertText", fontId=dst, glyph="Z", text="Hi", source={"fontId": src}, size=500,
             x=20, y=10, tracking=10)
    assert len(f["Z"].foreground) == 3 and r["history"]["undoLabel"] == "Insert text in Z"
    added = sorted((round(c.boundingBox()[0]), round(c.boundingBox()[1])) for c in list(f["Z"].foreground)[1:])
    assert added == [(70, 10), (380, 10)]  # 20 + 100·0.5 ; 20 + 600·0.5 + 10 + 50, baseline at 10
    assert f["Z"].width == 600
    call(session, "font.undo", fontId=dst)
    assert len(f["Z"].foreground) == 1
    call(session, "glyph.insertText", fontId=dst, glyph="Z", text="H\nH", source={"fontId": src}, replace=True,
         width="fit", lineGap=800)
    boxes = sorted(round(c.boundingBox()[1]) for c in f["Z"].foreground)
    assert boxes == [-800, 0] and f["Z"].width == 600
    for kw in (dict(text=" "), dict(text="€"), dict(source={"fontId": dst}), dict(size=0), dict(width="wide"),
               dict(source={"path": "C:/nope/none.ttf"}), dict(source={})):
        args = {"text": "H", "source": {"fontId": src}, **kw}
        with pytest.raises(EngineError):
            call(session, "glyph.insertText", fontId=dst, glyph="Z", **args)


def test_insert_text_from_file_and_font_list(session, tmp_path, monkeypatch):
    src = font(session, "File Source", "Hi", w=300)
    path = tmp_path / "FileSource.ttf"
    session.get(src).font.generate(str(path))
    dst = font(session, "File Target", "Z")
    r = call(session, "glyph.insertText", fontId=dst, glyph="Z", text="iH", source={"path": str(path)}, dryRun=True)
    assert r["contours"] == 2 and r["missing"] == []
    monkeypatch.setattr(distort_commands, "_font_dirs", lambda: [tmp_path])
    fonts = call(session, "system.fonts", refresh=True)["fonts"]
    assert [(x["family"], x["index"], x["path"]) for x in fonts] == [("File Source", None, str(path))]
    monkeypatch.setattr(distort_commands, "_FONT_LIST", None)


def test_insert_text_from_the_file_of_an_open_font(session, tmp_path):
    """Setting text from a font file that is open in the app uses that font and never closes it (M19.8)."""
    path = tmp_path / "OpenSource.sfd"
    src = font(session, "Open Source", "Hi", w=300)
    session.get(src).font.save(str(path))
    opened = call(session, "font.open", path=str(path))["id"]
    dst = font(session, "Open Target", "Z")
    for _ in range(2):  # the second run would close a cached copy if the cache had taken the open font
        r = call(session, "glyph.insertText", fontId=dst, glyph="Z", text="Hi", source={"path": str(path)}, dryRun=True)
        assert r["contours"] == 2
    f = session.get(opened).font
    assert "H" in f and f.familyname  # still open and readable
    assert distort_commands._SOURCES == {} or all(v is not f for v in distort_commands._SOURCES.values())
