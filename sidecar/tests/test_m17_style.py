"""Element → Style (M17.1): weight, condense/extend, oblique, italic, x-height and generic glyph change."""

from __future__ import annotations

import pytest

from bilic_engine.commands import EngineError
from bilic_engine.commands.style_commands import xheight_map
from test_m8_path_ops import call, session, square  # noqa: F401

H = [square(50, 0, 130, 700), square(370, 0, 450, 700), square(130, 320, 370, 400)]
N = [square(50, 0, 130, 500), square(370, 0, 450, 500), square(50, 420, 450, 500)]


def hole(x0, y0, x1, y1):
    s = square(x0, y0, x1, y1)
    return {**s, "points": s["points"][::-1]}


O = [square(50, 0, 450, 500), hole(130, 80, 370, 420)]
B = [square(50, 0, 130, 740), square(50, 0, 450, 80), square(370, 0, 450, 500), square(50, 420, 450, 500)]


@pytest.fixture
def font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[0x48, 0x6E, 0x6F, 0x62, 0x2E])
    for name, contours in (("H", H), ("n", N), ("o", O), ("b", B), ("period", [square(200, 0, 300, 100)])):
        call(session, "glyph.setOutline", fontId=fid, name=name, contours=contours)
        call(session, "glyph.pathOp", fontId=fid, name=name, op="removeOverlap")
        call(session, "glyph.setWidth", fontId=fid, name=name, width=500)
    call(session, "fontInfo.set", fontId=fid, changes={"xHeight": 500, "capHeight": 700})
    return fid


def box(session, fid, name):
    g = call(session, "glyph.get", fontId=fid, name=name)
    pts = [(p["x"], p["y"]) for c in g["contours"] for p in c["points"]]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys), g["width"]


def outline(session, fid, name):
    return call(session, "glyph.get", fontId=fid, name=name)["contours"]


def test_change_weight_thickens_and_undoes(session, font):
    before = box(session, font, "H")
    r = call(session, "style.changeWeight", fontId=font, amount=40, names=["H", "n"])
    assert r["changed"] == 2
    after = box(session, font, "H")
    assert after[2] - after[0] > before[2] - before[0]  # wider stems make a wider glyph
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Change weight"
    call(session, "font.undo", fontId=font)
    assert box(session, font, "H") == before
    call(session, "font.redo", fontId=font)
    assert box(session, font, "H") == after


def test_condense_narrows_the_glyph(session, font):
    before = box(session, font, "H")
    call(session, "style.condenseExtend", fontId=font, names=["H"], counterScale=70)
    after = box(session, font, "H")
    assert after[4] < before[4]  # narrower advance
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Condense"


def test_oblique_skews_and_sets_the_italic_angle(session, font):
    call(session, "style.oblique", fontId=font, angle=12)
    x0, _, x1, _, _ = box(session, font, "H")
    assert x1 > 450 + 100  # the top of a 700-high H leans right by about 149
    assert call(session, "fontInfo.get", fontId=font)["italicAngle"] == -12
    call(session, "font.undo", fontId=font)
    assert call(session, "fontInfo.get", fontId=font)["italicAngle"] == 0
    assert box(session, font, "H")[2] == 450


def test_italic_slants_and_sets_the_angle(session, font):
    before = outline(session, font, "n")
    r = call(session, "style.italic", fontId=font, angle=10, names=["n", "o"])
    assert "n" in r["glyphs"] and "n" not in r["skipped"]
    # A glyph FontForge's italic cannot handle is put back unchanged and reported.
    for name in r["skipped"]:
        assert all(isinstance(p["x"], (int, float)) for c in outline(session, font, name) for p in c["points"])
    assert outline(session, font, "n") != before
    assert call(session, "fontInfo.get", fontId=font)["italicAngle"] == -10
    call(session, "font.undo", fontId=font)
    assert outline(session, font, "n") == before


def test_change_x_height_moves_lowercase_and_keeps_ascenders(session, font):
    r = call(session, "style.changeXHeight", fontId=font, xHeight=550)
    assert "period" not in r["glyphs"]  # low glyphs keep their shape
    n = box(session, font, "n")
    assert n[3] == 550 and n[1] == 0
    b = box(session, font, "b")
    assert b[3] == 740  # the ascender top stays
    # The bar at the x-height keeps its thickness: points at 420 move with it to 470.
    ys = sorted({p["y"] for c in outline(session, font, "n") for p in c["points"]})
    assert 470 in ys and 420 not in ys
    assert call(session, "fontInfo.get", fontId=font)["xHeight"] == 550
    call(session, "font.undo", fontId=font)
    assert box(session, font, "n")[3] == 500 and call(session, "fontInfo.get", fontId=font)["xHeight"] == 500


def test_xheight_map_bands():
    args = dict(xh=500, new=550, top=740, band=100, overshoot=20)
    assert xheight_map(0, **args) == 0 and xheight_map(100, **args) == 100
    assert xheight_map(400, **args) == 450 and xheight_map(520, **args) == 570
    assert xheight_map(740, **args) == 740 and xheight_map(-200, **args) == -200
    assert 100 < xheight_map(250, **args) < 300


def test_change_glyph_scales_counters(session, font):
    before = box(session, font, "o")
    call(session, "style.changeGlyph", fontId=font, names=["o"], counters=150)
    assert box(session, font, "o")[4] > before[4]


def test_component_only_glyphs_are_skipped(session, font):
    call(session, "font.addGlyphs", fontId=font, unicodes=[0x41])
    call(session, "glyph.setComponents", fontId=font, name="A", components=[{"glyph": "H"}])
    r = call(session, "style.changeWeight", fontId=font, amount=20)
    assert "A" not in r["glyphs"] and "H" in r["glyphs"]


@pytest.mark.parametrize("cmd,args", [
    ("style.changeWeight", {"amount": 0}), ("style.changeWeight", {"amount": 500}),
    ("style.changeWeight", {"amount": 10, "counters": "wide"}), ("style.oblique", {"angle": 60}),
    ("style.italic", {"angle": 0}), ("style.italic", {"angle": 10, "serifs": "round"}),
    ("style.condenseExtend", {"counterScale": 100}), ("style.changeXHeight", {"xHeight": 100}),
    ("style.changeGlyph", {}), ("style.changeWeight", {"amount": 10, "names": ["nope"]}),
])
def test_rejects_bad_values(session, font, cmd, args):
    with pytest.raises(EngineError):
        call(session, cmd, fontId=font, **args)


# -- small capitals and sub/superscripts -------------------------------------------------------------------------

def names_of(session, fid):
    return {g["name"] for g in call(session, "font.glyphs", fontId=fid)["glyphs"]}


def subs_of(session, fid, glyph):
    font = session.get(fid).font
    return [p for p in font[glyph].getPosSub("*") if p[1] == "Substitution"]


def test_small_caps_makes_glyphs_and_features_and_undoes(session, font):
    before_names = names_of(session, font)
    r = call(session, "style.smallCaps", fontId=font, names=["H", "n", "o", "period"])
    assert r["created"] == ["h.sc"]  # drawn from the capitals: n and o have none in this font
    f = session.get(font).font
    top = f["h.sc"].boundingBox()[3]
    assert 300 < top < 700  # smaller than the capital
    tags = {tag for lk in f.gsub_lookups for tag, _ in f.getLookupInfo(lk)[2]}
    assert {"smcp", "c2sc"} <= tags
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Small capitals"
    call(session, "font.undo", fontId=font)
    assert names_of(session, font) == before_names
    assert not f.gsub_lookups
    assert subs_of(session, font, "H") == []
    call(session, "font.redo", fontId=font)
    assert "h.sc" in names_of(session, font)


def test_small_caps_needs_letters(session, font):
    with pytest.raises(EngineError):
        call(session, "style.smallCaps", fontId=font, names=["period"])


def test_superscript_is_smaller_raised_and_substituted(session, font):
    f = session.get(font).font
    f.os2_supysize, f.os2_supyoff = 650, 350
    r = call(session, "style.subSuper", fontId=font, names=["n", "o"])
    assert r["created"] == ["n.sups", "o.sups"]
    x0, y0, x1, y1 = f["n.sups"].boundingBox()
    assert 340 <= y0 <= 360 and y1 - y0 < 450  # raised by the OS/2 offset, smaller than 500
    assert f["n.sups"].width < 500
    assert subs_of(session, font, "n")[0][2] == "n.sups"
    # Made again: replaced, not duplicated, and undo puts the first copies back.
    first = f["n.sups"].boundingBox()
    call(session, "style.subSuper", fontId=font, names=["n"], size=50, offset=400)
    assert f["n.sups"].boundingBox() != first
    call(session, "font.undo", fontId=font)
    assert f["n.sups"].boundingBox() == first
    assert subs_of(session, font, "n")[0][2] == "n.sups"
    call(session, "font.undo", fontId=font)
    assert "n.sups" not in f and subs_of(session, font, "n") == []
    assert not f.gsub_lookups


def test_subscript_moves_down(session, font):
    call(session, "style.subSuper", fontId=font, names=["H"], kind="subs", size=60, offset=-140)
    f = session.get(font).font
    assert f["H.subs"].boundingBox()[1] == pytest.approx(-140, abs=2)
    assert any(tag == "subs" for lk in f.gsub_lookups for tag, _ in f.getLookupInfo(lk)[2])


@pytest.mark.parametrize("args", [{"kind": "ordn"}, {"size": 10}, {"stems": 0}])
def test_subsuper_rejects_bad_values(session, font, args):
    with pytest.raises(EngineError):
        call(session, "style.subSuper", fontId=font, names=["n"], **args)


# -- effects: outline, inline, shadow -----------------------------------------------------------------------------

def filled(session, fid, name, x, y):
    """Whether (x, y) is inside the glyph (nonzero winding over the on-curve points: the test shapes are straight)."""
    wind = 0
    for c in call(session, "glyph.get", fontId=fid, name=name)["contours"]:
        pts = [(p["x"], p["y"]) for p in c["points"] if p.get("type")]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
            if (y0 <= y < y1) or (y1 <= y < y0):
                if x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
                    wind += 1 if y1 > y0 else -1
    return wind != 0


def test_outline_makes_the_glyph_hollow(session, font):
    call(session, "style.outline", fontId=font, names=["H", "o"], width=20)
    # H's left stem runs from x 50 to 130 (the bar joins it at y 320-400): walls of 20, empty between.
    assert filled(session, font, "H", 60, 200) and filled(session, font, "H", 120, 200)
    assert not filled(session, font, "H", 90, 200)
    # o keeps its counter and gets a wall inside it too.
    assert not filled(session, font, "o", 250, 250)
    assert filled(session, font, "o", 125, 250) and not filled(session, font, "o", 90, 250)
    assert call(session, "font.history", fontId=font)["undoLabel"] == "Outline"
    call(session, "font.undo", fontId=font)
    assert filled(session, font, "H", 90, 200)


def test_inline_has_an_outline_a_gap_and_a_core(session, font):
    call(session, "style.inline", fontId=font, names=["H"], width=10, gap=10)
    assert filled(session, font, "H", 55, 200)       # outline
    assert not filled(session, font, "H", 65, 200)   # gap
    assert filled(session, font, "H", 90, 200)       # core
    assert not filled(session, font, "H", 115, 200)  # gap
    assert filled(session, font, "H", 125, 200)      # outline


def test_too_thin_for_the_effect_is_skipped(session, font):
    r = call(session, "style.outline", fontId=font, names=["H", "period"], width=60)
    # A wall of 60 on each side does not fit in the 80-wide stem... nor in the 100-wide period: both skipped or kept.
    assert "period" in r["skipped"] or "period" not in r["glyphs"]


def test_shadow_extends_the_glyph_and_widens_it(session, font):
    call(session, "style.shadow", fontId=font, names=["H"], length=50, angle=-45, faceWidth=0)
    f = session.get(font).font
    assert f["H"].width == 500 + 35
    assert filled(session, font, "H", 150, 200)  # right of the stem, inside its shadow
    assert filled(session, font, "H", 90, 200)   # solid face
    x0, y0, x1, y1 = f["H"].boundingBox()
    assert (x0, y0, x1, y1) == pytest.approx((50, -35, 485, 700), abs=1)
    call(session, "font.undo", fontId=font)
    assert f["H"].width == 500 and f["H"].boundingBox() == pytest.approx((50, 0, 450, 700))


def test_shadow_keeps_the_face_as_an_outline(session, font):
    call(session, "style.shadow", fontId=font, names=["H", "o"], length=40, faceWidth=10)
    assert not filled(session, font, "H", 90, 200)  # inside the face
    assert filled(session, font, "H", 55, 200)       # the face's outline
    assert filled(session, font, "H", 150, 200)      # the shadow


def test_shadow_to_the_left_moves_the_glyph_right(session, font):
    call(session, "style.shadow", fontId=font, names=["H"], length=40, angle=180, faceWidth=0)
    f = session.get(font).font
    assert f["H"].width == 540
    assert f["H"].boundingBox()[0] == pytest.approx(50, abs=1)


@pytest.mark.parametrize("cmd,args", [("style.outline", {"width": 0}), ("style.inline", {"width": 10, "gap": 0}),
                                      ("style.shadow", {"length": 0})])
def test_effects_reject_bad_values(session, font, cmd, args):
    with pytest.raises(EngineError):
        call(session, cmd, fontId=font, names=["H"], **args)
