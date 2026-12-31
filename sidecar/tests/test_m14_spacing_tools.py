"""M14.5: center in width, fixed width, spacing from the control glyphs."""

from __future__ import annotations

from test_m3_commands import avfont, call, session  # noqa: F401


def _sb(session, fid, name):
    g = session.get(fid).font[name]
    return round(g.left_side_bearing), round(g.right_side_bearing), round(g.width)


def test_center_and_width_with_undo(session, avfont):
    call(session, "glyph.setSidebearings", fontId=avfont, name="A", left=10, right=50)
    r = call(session, "spacing.center", fontId=avfont, glyphs=["A", "V"])
    assert r["changed"] == ["A", "V"] and _sb(session, avfont, "A") == (30, 30, 560)
    call(session, "font.undo", fontId=avfont)
    assert _sb(session, avfont, "A") == (10, 50, 560)
    call(session, "spacing.setWidth", fontId=avfont, glyphs=["A", "V", "space"], width=600, align="center")
    assert _sb(session, avfont, "A") == (50, 50, 600) and _sb(session, avfont, "V")[2] == 600
    assert round(session.get(avfont).font["space"].width) == 600
    call(session, "spacing.setWidth", fontId=avfont, glyphs=["A"], width=530, align="keep")
    assert _sb(session, avfont, "A") == (15, 15, 530)
    call(session, "font.undo", fontId=avfont)
    call(session, "font.undo", fontId=avfont)
    assert _sb(session, avfont, "A") == (10, 50, 560)


def test_space_from_controls_on_designkit_font():
    from bilic_engine.commands import REGISTRY, Session

    s = Session()
    try:
        c = lambda cmd, **p: REGISTRY.call(s, cmd, p)  # noqa: E731
        fid = c("font.new", familyName="Kit")["id"]
        s.get(fid).font.em = 1000
        c("designkit.start", fontId=fid)
        font = s.get(fid).font
        c("glyph.setSidebearings", fontId=fid, name="H", left=90, right=90)
        c("glyph.setSidebearings", fontId=fid, name="O", left=50, right=50)
        c("glyph.setSidebearings", fontId=fid, name="n", left=70)
        c("glyph.setSidebearings", fontId=fid, name="o", left=40, right=40)
        dry = c("spacing.fromControls", fontId=fid, glyphs=["I", "D", "C", "b", "d", "v"], dryRun=True)
        assert dry["controls"] == {"upper": {"straight": 90, "round": 50}, "lower": {"straight": 70, "round": 40}}
        kinds = {(ch["glyph"], ch["side"]): (ch["kind"], ch["to"]) for ch in dry["changes"]}
        assert kinds.get(("I", "left"), ("straight", 90)) == ("straight", 90)
        assert kinds.get(("D", "right"), ("round", 50)) == ("round", 50)
        assert kinds.get(("b", "right"), ("round", 40)) == ("round", 40)
        assert kinds.get(("d", "left"), ("round", 40)) == ("round", 40)
        assert {("v", "left"), ("v", "right")} <= {(x["glyph"], x["side"]) for x in dry["skipped"]}  # diagonals stay
        assert round(font["I"].left_side_bearing) != 90 or ("I", "left") not in kinds  # dry run changed nothing
        r = c("spacing.fromControls", fontId=fid, glyphs=["I", "D", "b", "d"])
        assert round(font["I"].left_side_bearing) == 90 and round(font["D"].right_side_bearing) == 50
        assert round(font["b"].right_side_bearing) == 40 and round(font["d"].left_side_bearing) == 40
        assert r["applied"]
    finally:
        s.close_all()
