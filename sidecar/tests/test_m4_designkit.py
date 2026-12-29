from __future__ import annotations

import base64

import pytest

from bilic_engine.commands import REGISTRY, EngineError, Session
from bilic_engine.designkit import geometry as geo
from bilic_engine.designkit.expr import ExprError, evaluate
from bilic_engine.designkit.starter import STARTER

PS_MASK = 0x3FE | 0x40000 | 0x100000 | 0x200000 | 0x400000 | 0x800000


@pytest.fixture
def session():
    s = Session()
    yield s
    s.close_all()


def call(session, name, /, **params):
    return REGISTRY.call(session, name, params)


@pytest.fixture
def designed(session):
    fid = call(session, "font.new", familyName="Kit")["id"]
    session.get(fid).font.em = 1000
    result = call(session, "designkit.start", fontId=fid)
    return fid, result


def stems(session, fid, name):
    return call(session, "qa.measureGlyph", fontId=fid, name=name)["stems"]


def test_expressions():
    names = {"xheight": 500, "stem": 80}
    assert evaluate("xheight + stem * 0.5", names) == 540
    assert evaluate("max(stem, 100) / 2", names) == 50
    assert evaluate(12, names) == 12
    for bad in ("__import__('os')", "stem.real", "unknown + 1", "1/0", "[1, 2]", "2 ** 99"):
        with pytest.raises(ExprError):
            evaluate(bad, names)


def test_booleans_subtract_and_intersect(session):
    b = geo.Booleans(session.fontforge, 1000)
    try:
        square = [geo.rect(0, 0, 500, 500)]
        cut = [geo.rect(250, -10, 600, 250)]
        assert geo.bounds(b.subtract(square, cut)) == (0, 0, 500, 500)
        rest = b.subtract(square, cut)
        # The lower right quarter is gone: an L shape of six corners.
        assert len({seg[-2:] for c in rest for seg in c}) == 6
        assert geo.bounds(b.intersect(square, cut)) == (250, 0, 500, 250)
        ring = [geo.ellipse(250, 250, 250, 250), geo.ellipse(250, 250, 150, 150, clockwise=False)]
        c_shape = b.subtract(ring, [geo.rect(260, 150, 600, 350)])
        assert len(c_shape) == 1  # the cut opens the ring into one contour
    finally:
        b.close()


def test_start_builds_a_clean_starter_set(session, designed):
    fid, result = designed
    assert result["errors"] == []
    assert sorted(result["built"]) == sorted(STARTER)
    assert set(result["created"]) == set(STARTER)
    font = session.get(fid).font
    for name in STARTER:
        assert font[name].validate(True) & PS_MASK == 0, name
    assert font["u"].unicode == ord("u")
    dk = result["designkit"]
    assert dk["enabled"] and dk["order"].index("n") < dk["order"].index("u")
    assert dk["order"].index("b") < dk["order"].index("d")
    report = call(session, "qa.report", fontId=fid)
    assert report["source"] == "spec" and report["score"] >= 99, report["counts"]
    serious = [(g["name"], i["code"]) for g in report["glyphs"] for i in g["issues"] if i["severity"] != "info"]
    assert serious == []
    # x-height and cap height follow the spec.
    info = call(session, "font.info", fontId=fid)
    assert info["xHeight"] == 520 and info["capHeight"] == 700


def test_start_is_one_undo_step(session, designed):
    fid, _ = designed
    call(session, "font.undo", fontId=fid)
    font = session.get(fid).font
    assert "n" not in font
    assert call(session, "designkit.get", fontId=fid)["enabled"] is False
    call(session, "font.redo", fontId=fid)
    assert "n" in font and font["n"].foreground
    assert call(session, "designkit.get", fontId=fid)["enabled"] is True


def test_spec_change_rebuilds_and_respects_locks(session, designed):
    fid, _ = designed
    font = session.get(fid).font
    call(session, "designkit.lock", fontId=fid, glyphs=["H"])
    h_before = font["H"].boundingBox()
    r = call(session, "designkit.setSpec", fontId=fid, change={"stems": {"vertical": 110}, "metrics.xheight": 540})
    assert "n" in r["built"] and "H" not in r["built"]
    assert stems(session, fid, "n") == [110.0, 110.0]
    assert font["n"].boundingBox()[3] == 552  # x-height + overshoot of the arch
    assert font["H"].boundingBox() == h_before
    call(session, "font.undo", fontId=fid)
    assert stems(session, fid, "n") == [88.0, 88.0]
    with pytest.raises(EngineError) as e:
        call(session, "designkit.setSpec", fontId=fid, change={"stems": {"vertical": 999}})
    assert e.value.code == "invalid_spec"
    with pytest.raises(EngineError):
        call(session, "designkit.setSpec", fontId=fid, change={"nonsense": 1})


def test_recipes_dependencies_and_errors(session, designed):
    fid, _ = designed
    font = session.get(fid).font
    u_before = font["u"].boundingBox()
    recipe = dict(STARTER["n"])
    recipe["parts"] = [{"part": "stem"}, {"part": "arch", "width": "n_width * 1.2"}]
    r = call(session, "designkit.setRecipe", fontId=fid, glyph="n", recipe=recipe)
    assert set(r["built"]) == {"n", "u"}  # u is n rotated, so it follows
    assert font["u"].boundingBox() != u_before

    state_before = call(session, "designkit.get", fontId=fid)["recipes"]["n"]
    with pytest.raises(EngineError) as e:
        call(session, "designkit.setRecipe", fontId=fid, glyph="n",
             recipe={"parts": [{"part": "stem", "top": "xheigth"}]})
    assert e.value.code == "invalid_recipe" and "xheigth" in str(e.value)
    assert call(session, "designkit.get", fontId=fid)["recipes"]["n"] == state_before
    with pytest.raises(EngineError):
        call(session, "designkit.setRecipe", fontId=fid, glyph="n", recipe={"parts": [{"part": "spline"}]})
    with pytest.raises(EngineError) as e:  # n -> u -> n
        call(session, "designkit.setRecipe", fontId=fid, glyph="n",
             recipe={"parts": [{"part": "glyph", "name": "u", "transform": "rotate180"}]})
    assert "circular" in str(e.value)

    # Text recipes (JSON) and a new glyph with its own code point.
    r = call(session, "designkit.setRecipe", fontId=fid, glyph="dotlessj", recipe=(
        '{"unicode": 567, "class": "lower", "shape": "straight", "parts": ['
        '{"part": "glyph", "name": "l"}, {"part": "stem", "bottom": "descender", "top": "xheight"}]}'))
    assert r["created"] == ["dotlessj"] and font["dotlessj"].unicode == 567
    assert font["dotlessj"].boundingBox()[1] == -210


def test_defined_parts(session, designed):
    fid, _ = designed
    call(session, "designkit.definePart", fontId=fid, name="post", definition={
        "params": {"top": "xheight", "w": "stem"},
        "parts": [{"part": "stem", "top": "top", "width": "w"}],
    })
    call(session, "designkit.setRecipe", fontId=fid, glyph="l", recipe={
        "unicode": 0x6C, "class": "lower", "shape": "straight",
        "parts": [{"part": "post", "top": "ascender", "w": "stem * 1.5"}],
    })
    assert stems(session, fid, "l") == [132.0]
    # Changing the part rebuilds the glyphs that use it.
    r = call(session, "designkit.definePart", fontId=fid, name="post", definition={
        "params": {"top": "xheight", "w": "stem"},
        "parts": [{"part": "stem", "top": "top", "width": "w * 0.5"}],
    })
    assert r["built"] == ["l"] and stems(session, fid, "l") == [66.0]
    with pytest.raises(EngineError):
        call(session, "designkit.definePart", fontId=fid, name="stem", definition={"parts": []})


def test_qa_finds_problems(session, designed):
    fid, _ = designed
    # Make the left stem of n heavier by hand.
    g = call(session, "glyph.get", fontId=fid, name="n")
    for c in g["contours"]:
        for p in c["points"]:
            if p["x"] <= 80:
                p["x"] -= 30
    call(session, "glyph.setOutline", fontId=fid, name="n", contours=g["contours"])
    # Flatten the overshoot of o.
    o = call(session, "glyph.get", fontId=fid, name="o")
    for c in o["contours"]:
        for p in c["points"]:
            p["y"] = min(max(p["y"], 0), 520)
    call(session, "glyph.setOutline", fontId=fid, name="o", contours=o["contours"])
    report = call(session, "qa.report", fontId=fid, glyphs=["n", "o", "H"])
    issues = {g["name"]: {i["code"] for i in g["issues"]} for g in report["glyphs"]}
    assert "stem" in issues["n"]
    assert {"overshootTop", "overshootBottom"} <= issues["o"]
    assert issues["H"] == set()
    assert report["score"] < 100


def test_qa_without_spec_uses_reference_glyphs(session, designed):
    fid, _ = designed
    path_font = session.get(fid).font
    path_font.comment = ""  # drop the spec
    report = call(session, "qa.report", fontId=fid, glyphs=["n", "m", "h"])
    assert report["source"] == "reference glyphs"
    assert report["expected"]["stem"] == 88.0


def test_proof_png(session, designed):
    fid, _ = designed
    r = call(session, "render.proof", fontId=fid, strings=["HOHOH nonon", "xyz\u00e9"], width=800)
    png = base64.b64decode(r["png"])
    assert png[:8] == b"\x89PNG\r\n\x1a\n" and r["width"] == 800 and r["height"] > 300
    assert "\u00e9" in r["missing"]
    assert [s["name"] for s in r["sections"]][:3] == ["control", "string", "string"]


def test_design_is_saved_with_the_font(session, designed, tmp_path):
    fid, _ = designed
    call(session, "designkit.setSpec", fontId=fid, change={"contrast": 0.3})
    path = tmp_path / "Kit.sfd"
    call(session, "font.save", fontId=fid, path=str(path))
    # FontForge may hand back the loaded font for a file that is open, so close it first.
    call(session, "font.close", fontId=fid, force=True)
    fid2 = call(session, "font.open", path=str(path))["id"]
    assert fid2 != fid
    dk = call(session, "designkit.get", fontId=fid2)
    assert dk["enabled"] and dk["spec"]["contrast"] == 0.3 and "n" in dk["recipes"]
    otf = tmp_path / "Kit.otf"
    call(session, "font.export", fontId=fid2, path=str(otf))
    assert b"bilic-designkit" not in otf.read_bytes()


@pytest.mark.parametrize("archetype", ["geometric-sans", "grotesque", "light-extended"])
@pytest.mark.parametrize("change", [
    {"stems": {"vertical": 130, "horizontal": 110}, "contrast": 0.05},
    {"stems": {"vertical": 40, "horizontal": 30}, "contrast": 0.4},
    {"width": 0.8, "aperture": 0.2},
])
def test_spec_extremes_stay_clean(session, archetype, change):
    """Rounding must not leave zero-length segments (FontForge reports them as self-intersections)."""
    fid = call(session, "font.new")["id"]
    call(session, "designkit.start", fontId=fid, archetype=archetype)
    call(session, "designkit.setSpec", fontId=fid, change=change)
    font = session.get(fid).font
    bad = {n: hex(font[n].validate(True) & PS_MASK) for n in STARTER if font[n].validate(True) & PS_MASK}
    assert bad == {}


def test_quadratic_font(session):
    fid = call(session, "font.new", familyName="Quad")["id"]
    font = session.get(fid).font
    font.is_quadratic = True
    r = call(session, "designkit.start", fontId=fid, archetype="grotesque")
    assert r["errors"] == []
    assert font["o"].layers["Fore"].is_quadratic
    assert call(session, "qa.report", fontId=fid)["score"] >= 95
