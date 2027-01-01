"""Overview pictures draw stroked paths as their stroke, with the editor's pen (view.setStrokePen)."""
from bilic_engine import model
from test_m8_path_ops import call, session  # noqa: F401

PATH = {"closed": False, "points": [{"x": 100, "y": 100, "type": "move"}, {"x": 400, "y": 500, "type": "line"}]}


def _bounds(d: str):
    import re
    nums = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", d)]
    xs, ys = nums[0::2], nums[1::2]
    return min(xs), min(ys), max(xs), max(ys)


def test_stroked_path_is_drawn_with_the_pen(session):
    font = call(session, "font.new")["id"]
    call(session, "glyph.create", fontId=font, name="s")
    call(session, "glyph.setOutline", fontId=font, name="s", contours=[PATH, {**PATH, "stroke": False, "points": [
        {"x": 600, "y": 100, "type": "move"}, {"x": 700, "y": 100, "type": "line"}]}])
    try:
        r = call(session, "view.setStrokePen", width=100, cap="round", join="round")
        assert r["changed"] == {font: ["s"]}
        cell = call(session, "font.glyphs", fontId=font, names=["s"])["glyphs"][0]
        assert "Z" in cell["svgPath"]
        x0, y0, x1, y1 = _bounds(cell["svgPath"])
        assert x0 < 60 and y0 < 60 and y1 > 540  # 50 units of pen around the path
        assert "M600 100L700 100" in cell["svgPath"]  # the plain path stays a path
        # The same pen again changes nothing; a wider one widens the picture.
        assert call(session, "view.setStrokePen", width=100, cap="round", join="round")["changed"] == {}
        call(session, "view.setStrokePen", width=200)
        wide = call(session, "font.glyphs", fontId=font, names=["s"])["glyphs"][0]["svgPath"]
        assert _bounds(wide)[0] < x0 - 40
    finally:
        call(session, "view.setStrokePen", width=80)


def test_width_points_and_bad_pens(session):
    font = call(session, "font.new")["id"]
    call(session, "glyph.create", fontId=font, name="w")
    varied = {"closed": False, "points": [{"x": 100, "y": 100, "type": "move", "w": 20}, {"x": 400, "y": 100, "type": "line", "w": 60}]}
    call(session, "glyph.setOutline", fontId=font, name="w", contours=[varied])
    d = call(session, "font.glyphs", fontId=font, names=["w"])["glyphs"][0]["svgPath"]
    y0, y1 = _bounds(d)[1], _bounds(d)[3]
    assert 35 <= y1 - y0 <= 45  # drawn at the average width, 40
    for bad in ({"width": 0}, {"width": 50, "nib": "star"}, {"width": 50, "cap": "bogus"}):
        try:
            call(session, "view.setStrokePen", **bad)
            raise AssertionError(bad)
        except Exception as e:  # noqa: BLE001
            assert "must" in str(e)
    assert model.STROKE_PEN["width"] == 80
