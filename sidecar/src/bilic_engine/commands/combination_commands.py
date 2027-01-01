"""Combinations (M19.6): what the font's anchors and ligatures put together, read-only.

- font.anchorPairs: for each anchor class, the glyphs that hold a base anchor and the marks that attach to it, so
  the app can preview every mark on every base (FontForge's View > Combinations > Anchored pairs).
- font.ligatures: every ligature substitution, components in order, with its lookup and feature tags.
"""

from __future__ import annotations

from typing import Any

from .registry import Param, command
from .session import Session

# Anchor types that a mark attaches to, and the mark's own type. Cursive entry/exit anchors join letters to each
# other, not marks to letters, so they are left out.
_BASE_TYPES = {"base", "basemark", "ligature"}


def _num(v: float) -> float:
    r = round(v, 1)
    return int(r) if r == int(r) else r


@command(
    "font.anchorPairs",
    "Anchored pairs: for each anchor class (or one), the base glyphs with that anchor and the mark glyphs that "
    "attach to it, with anchor positions, so every mark can be previewed on every base",
    fontId=Param(str), anchorClass=Param(str, False, "only this anchor class"),
)
def font_anchor_pairs(session: Session, fontId: str, anchorClass: str | None = None) -> dict[str, Any]:
    font = session.get(fontId).font
    classes: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for g in font.glyphs():
        seen: set[tuple[str, str]] = set()
        for a in g.anchorPoints:
            name, kind, x, y = a[0], a[1], a[2], a[3]
            if anchorClass and name != anchorClass:
                continue
            side = "marks" if kind == "mark" else "bases" if kind in _BASE_TYPES else None
            if side is None or (name, side) in seen:
                continue  # a ligature holds one anchor per component: preview on the first
            seen.add((name, side))
            entry = {"glyph": g.glyphname, "x": _num(x), "y": _num(y)}
            if kind != "mark":
                entry["kind"] = kind
            classes.setdefault(name, {"bases": [], "marks": []})[side].append(entry)
    out = [{"anchorClass": n, **v} for n, v in sorted(classes.items())]
    return {"classes": out, "pairs": sum(len(c["bases"]) * len(c["marks"]) for c in out)}


@command(
    "font.ligatures",
    "Every ligature in the font: the ligature glyph, its components in order, and its lookup and feature tags",
    fontId=Param(str),
)
def font_ligatures(session: Session, fontId: str) -> dict[str, Any]:
    font = session.get(fontId).font
    lookup_of: dict[str, str] = {}
    features: dict[str, list[str]] = {}
    for lookup in font.gsub_lookups:
        kind, _flags, feats = font.getLookupInfo(lookup)
        if kind != "gsub_ligature":
            continue
        features[lookup] = sorted({tag for tag, _scripts in feats})
        for sub in font.getLookupSubtables(lookup):
            lookup_of[sub] = lookup
    out: list[dict[str, Any]] = []
    for g in font.glyphs():
        for raw in g.getPosSub("*"):
            if raw[1] != "Ligature" or raw[0] not in lookup_of:
                continue
            lookup = lookup_of[raw[0]]
            out.append({"glyph": g.glyphname, "components": list(raw[2:]), "lookup": lookup,
                        "features": features.get(lookup, [])})
    out.sort(key=lambda e: (not e["features"], e["features"][:1], e["components"]))  # with a feature first
    return {"ligatures": out}
