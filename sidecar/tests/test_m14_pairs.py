"""M14.1: the kerning pair list, removing pairs, and edits that stay in a pair's own subtable."""

from __future__ import annotations

from test_m3_commands import avfont, call, session  # noqa: F401


def _subs(font):
    return [s for lk in font.gpos_lookups for s in font.getLookupSubtables(lk)]


def test_list_marks_pairs_and_removal_undoes(session, avfont):
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-80)
    call(session, "kerning.set", fontId=avfont, left="T", right="A", value=-60)
    call(session, "kerning.set", fontId=avfont, left="V", right="A", value=-70)
    pairs = call(session, "font.kerning", fontId=avfont)["pairs"]
    av = next(p for p in pairs if (p["left"], p["right"]) == ("A", "V"))
    assert av["value"] == -80 and av["active"] and av["leftUnicode"] == 65 and av["rightUnicode"] == 86
    r = call(session, "kerning.remove", fontId=avfont, pairs=[{"left": "A", "right": "V"}, {"left": "T", "right": "A"}])
    assert r["removed"] == 2
    left = {(p["left"], p["right"]) for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert left == {("V", "A")}
    call(session, "font.undo", fontId=avfont)
    left = {(p["left"], p["right"]): p["value"] for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert left == {("A", "V"): -80, ("T", "A"): -60, ("V", "A"): -70}
    assert call(session, "kerning.remove", fontId=avfont, pairs=[{"left": "A", "right": "T"}])["removed"] == 0


def test_shadowed_pair_and_edit_in_place(session, avfont):
    font = session.get(avfont).font
    call(session, "kerning.set", fontId=avfont, left="A", right="V", value=-80)
    lookup = font.gpos_lookups[0]
    # A second pair subtable after the first, as an imported font may have: its A V never reaches the shaper.
    first = _subs(font)[0]
    font.addLookupSubtable(lookup, "old", first)
    font["A"].addPosSub("old", "V", 0, 0, -30, 0, 0, 0, 0, 0)
    font["A"].addPosSub("old", "T", 0, 0, -40, 0, 0, 0, 0, 0)
    pairs = {(p["left"], p["right"], p["subtable"]): p["active"] for p in call(session, "font.kerning", fontId=avfont)["pairs"]}
    assert pairs[("A", "V", "old")] is False and pairs[("A", "V", first)] is True and pairs[("A", "T", "old")] is True
    # Editing A T changes it where it lives instead of adding a copy to the edit subtable.
    call(session, "kerning.set", fontId=avfont, left="A", right="T", value=-55)
    found = [(p["subtable"], p["value"]) for p in call(session, "font.kerning", fontId=avfont)["pairs"] if p["right"] == "T"]
    assert found == [("old", -55)]
