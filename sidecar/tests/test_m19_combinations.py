"""M19.6: anchored pairs and the ligature list."""

from __future__ import annotations

from test_m8_path_ops import call, session  # noqa: F401


def _font(session):
    fid = call(session, "font.new")["id"]
    call(session, "font.addGlyphs", fontId=fid, unicodes=[ord(c) for c in "aefi"] + [0x301, 0xFB01])
    call(session, "glyph.setAnchors", fontId=fid, name="a", anchors=[{"name": "top", "type": "base", "x": 280, "y": 520}])
    call(session, "glyph.setAnchors", fontId=fid, name="e", anchors=[{"name": "top", "type": "base", "x": 270, "y": 520}])
    call(session, "glyph.setAnchors", fontId=fid, name="acutecomb",
         anchors=[{"name": "top", "type": "mark", "x": 0, "y": 520}])
    return fid


def test_anchored_pairs(session):
    fid = _font(session)
    r = call(session, "font.anchorPairs", fontId=fid)
    top = next(c for c in r["classes"] if c["anchorClass"] == "top")
    assert sorted(b["glyph"] for b in top["bases"]) == ["a", "e"]
    assert top["marks"] == [{"glyph": "acutecomb", "x": 0, "y": 520}]
    assert r["pairs"] == 2
    assert call(session, "font.anchorPairs", fontId=fid, anchorClass="bottom")["classes"] == []


def test_ligatures(session):
    fid = _font(session)
    font = session.get(fid).font
    font.addLookup("liga", "gsub_ligature", (), (("liga", (("latn", ("dflt",)),)),))
    font.addLookupSubtable("liga", "liga-1")
    font["uniFB01"].addPosSub("liga-1", ("f", "i"))
    r = call(session, "font.ligatures", fontId=fid)
    assert r["ligatures"] == [{"glyph": "uniFB01", "components": ["f", "i"], "lookup": "liga", "features": ["liga"]}]
