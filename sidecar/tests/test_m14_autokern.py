"""M14.6: auto-kern suggestions from the optical gap, reviewed and applied in one undo step."""

from __future__ import annotations


def test_suggestions_and_apply_on_designkit_font():
    from bilic_engine.commands import REGISTRY, Session

    s = Session()
    try:
        c = lambda cmd, **p: REGISTRY.call(s, cmd, p)  # noqa: E731
        fid = c("font.new", familyName="Kit")["id"]
        s.get(fid).font.em = 1000
        c("designkit.start", fontId=fid)
        r = c("kerning.suggest", fontId=fid, scopes=["upper", "mixed"])
        v = {(p["left"], p["right"]): p["value"] for p in r["pairs"]}
        assert v[("A", "V")] <= -30 and v[("T", "A")] <= -40 and v[("L", "T")] <= -40
        assert v[("T", "o")] <= -50 and v[("Y", "o")] <= -40  # T spaced against capitals, kerned against lowercase
        for quiet in [("H", "H"), ("H", "O"), ("O", "O"), ("H", "o"), ("T", "h"), ("T", "l")]:
            assert quiet not in v, quiet
        assert not c("font.kerning", fontId=fid)["pairs"]  # suggestions change nothing
        # Group pairs are suggested once for the whole group.
        c("kerning.setGroups", fontId=fid, side="left", groups=[{"glyphs": ["T"]}])
        c("kerning.setGroups", fontId=fid, side="right", groups=[{"glyphs": ["o", "e", "c"]}])
        g = c("kerning.suggest", fontId=fid, pairs=[["T", "o"], ["T", "e"], ["T", "c"], ["A", "V"]])["pairs"]
        assert {(p["left"], p["right"], p["group"]) for p in g} == {("@T", "@o", True), ("A", "V", False)}
        # Applying writes group and glyph pairs in one undo step.
        c("kerning.applySuggestions", fontId=fid, pairs=[{"left": p["left"], "right": p["right"], "value": p["value"]} for p in g])
        pv = c("font.preview", fontId=fid, text="TeAV")["lines"][0]["glyphs"]
        assert pv[1]["kern"] == next(p["value"] for p in g if p["group"]) and pv[3]["kern"] == v[("A", "V")]
        assert c("kerning.suggest", fontId=fid, pairs=[["A", "V"]])["pairs"] == []  # nothing left to suggest
        c("font.undo", fontId=fid)
        pv = c("font.preview", fontId=fid, text="TeAV")["lines"][0]["glyphs"]
        assert pv[1]["kern"] == 0 and pv[3]["kern"] == 0
    finally:
        s.close_all()
