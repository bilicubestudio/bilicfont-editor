"""Auto-kern suggestions (M14.6): kerning values from the optical gap between outlines, reviewed before they apply.

The gap of a pair is measured at heights through the zone both glyphs share (x-height when a lowercase glyph is in
it, else cap height): the distance from the left glyph's ink to the right glyph's ink. Each height counts up to the pair's
nearest point plus a depth, so a deep open shape (the arms of T, the inside of L) counts as a hole only that deep.
The designer's spacing already balances each side against a straight stem, so a pair is kerned only for how its two
sides meet: its gap, minus what each side gives next to the straight control glyph of its own case (H; l and n for
lowercase), measured in that case's zone. So T, spaced against capitals, is kerned against lowercase (To, Ty). A pair is never pulled closer than a third of the HH gap where the outlines come
nearest, and only that rule opens a pair. Suggestions change nothing; kerning.applySuggestions writes them in one
undo step.
"""

from __future__ import annotations

import unicodedata
from typing import Any

from ..model import decomposed_contours
from .glyph_commands import _commit
from .kern_groups import _current_pairs, _flatten, _pair_writer, _read, _restorer, _set_group_value, class_subtable, membership
from .registry import EngineError, Param, command
from .session import Session
from .spacing_commands import Kerner

SAMPLES = 24
SCOPES = {
    "upper": ("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
    "lower": ("abcdefghijklmnopqrstuvwxyz", "abcdefghijklmnopqrstuvwxyz"),
    "mixed": ("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"),
    "figures": ("0123456789", "0123456789"),
    "punctuation": ("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;-'\"«»?!)", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;-'\"«»(¿¡"),
}
_PUNCT = set(".,:;-'\"«»?!()¿¡")


class Edges:
    """Each glyph's ink edges at the sample heights of a zone, cached."""

    def __init__(self, font):
        self.font = font
        self._lines: dict[str, list] = {}
        self._cache: dict[tuple[str, float], tuple[list, list]] = {}

    def _polys(self, name: str) -> list:
        if name not in self._lines:
            lines = [_flatten(c) for c in decomposed_contours(self.font[name]) if c.get("closed")]
            self._lines[name] = [p for p in lines if len(p) > 2]
        return self._lines[name]

    def at(self, name: str, top: float) -> tuple[list, list]:
        """(left distances, right distances) from the advance edges to the ink, None where there is no ink."""
        key = (name, top)
        if key not in self._cache:
            polys = self._polys(name)
            width = self.font[name].width
            left, right = [], []
            for s in range(1, SAMPLES + 1):
                y = top * s / (SAMPLES + 1)
                xs = [x1 + (y - y1) * (x2 - x1) / (y2 - y1)
                      for poly in polys for (x1, y1), (x2, y2) in zip(poly, poly[1:]) if (y1 <= y < y2) or (y2 <= y < y1)]
                left.append(min(xs) if xs else None)
                right.append(width - max(xs) if xs else None)
            self._cache[key] = (left, right)
        return self._cache[key]


def _case(font, name: str) -> str | None:
    u = font[name].unicode
    if u < 0:
        return None
    cat = unicodedata.category(chr(u))
    return "upper" if cat == "Lu" else "lower" if cat in ("Ll", "Lo") else "figure" if cat == "Nd" else None


class Gauge:
    def __init__(self, font, depth: float | None = None):
        self.font = font
        self.edges = Edges(font)
        self.depth = depth if depth is not None else 0.1 * font.em
        self.cap = font.os2_capheight or 0.7 * font.em
        self.xh = font.os2_xheight or 0.5 * font.em
        drawn = lambda n: n in font and len(font[n].foreground) > 0  # noqa: E731
        stem = next((n for n in ("l", "i", "n") if drawn(n)), None)
        # The straight control on each side: a glyph on the left of a pair is measured against one on its right.
        self.controls = {
            "upper": ("H", "H") if drawn("H") else (None, None),
            "lower": (stem, "n" if drawn("n") else stem),
        }

    def zone(self, case: str | None) -> float:
        return self.xh if case == "lower" else self.cap

    def raw(self, left: str, right: str, top: float) -> tuple[float, float] | None:
        """(perceived gap, nearest gap) of two glyphs side by side through a zone."""
        rd = self.edges.at(left, top)[1]
        ld = self.edges.at(right, top)[0]
        both = [a + b for a, b in zip(rd, ld) if a is not None and b is not None]
        if not both:
            return None
        near = min(both)
        cut = near + self.depth
        vals = [min(cut, (a if a is not None else cut) + (b if b is not None else cut))
                for a, b in zip(rd, ld) if a is not None or b is not None]
        return sum(vals) / len(vals), near

    def control(self, case: str | None, position: str) -> str | None:
        c = self.controls.get("lower" if case == "lower" else "upper")
        return c[0] if position == "left" else c[1]

    def kern(self, left: str, right: str, strength: float) -> int | None:
        lc, rc = _case(self.font, left), _case(self.font, right)
        lc = lc or rc
        rc = rc or lc
        lcase = "lower" if lc == "lower" else "upper"
        rcase = "lower" if rc == "lower" else "upper"
        ll, lr = self.controls[lcase]
        rl, rr = self.controls[rcase]
        if not (ll and lr and rl and rr):
            return None
        # Each side as the designer spaced it: next to the straight control of its own case, in its own zone.
        lz, rz = self.zone(lcase), self.zone(rcase)
        side_l, ctrl_l = self.raw(left, lr, lz), self.raw(ll, lr, lz)
        side_r, ctrl_r = self.raw(rl, right, rz), self.raw(rl, rr, rz)
        # The pair itself, where both cases have ink: x-height when a lowercase glyph is in it.
        pair = self.raw(left, right, min(lz, rz))
        if not (side_l and ctrl_l and side_r and ctrl_r and pair):
            return None
        expected = (side_l[0] - ctrl_l[0] / 2) + (side_r[0] - ctrl_r[0] / 2)
        ref = self.raw(*self.controls["upper"], self.cap) if self.controls["upper"][0] else ctrl_r
        hh = (ref or ctrl_r)[1]
        value = min(-(pair[0] - expected) * strength, 0.0)
        value = max(value, 0.35 * hh - pair[1])  # keep a third of the HH gap where they come nearest
        if lz != rz:
            # Above x-height an ascender may meet a capital's arm (T h): there, no closer than the HH gap.
            full = self.raw(left, right, max(lz, rz))
            if full and full[1] < pair[1]:
                value = max(value, min(0.0, hh - full[1]))
        return int(round(value / 5) * 5)


def suggest(font, scopes: list[str], pairs: list | None = None, use_groups: bool = True, strength: float = 0.8,
            limit: int = 400) -> dict[str, Any]:
    gauge = Gauge(font)
    kerner = Kerner(font)
    by_char = {chr(g.unicode): g.glyphname for g in font.glyphs() if g.unicode >= 0 and len(font[g.glyphname].foreground)}
    if pairs:
        wanted = [(p[0], p[1]) if isinstance(p, (list, tuple)) else (p["left"], p["right"]) for p in pairs]
    else:
        wanted = []
        for scope in scopes:
            if scope not in SCOPES:
                raise EngineError(f"unknown scope '{scope}': use {', '.join(SCOPES)}", "invalid_params")
            lefts, rights = SCOPES[scope]
            for a in lefts:
                for b in rights:
                    if scope == "punctuation" and not ((a in _PUNCT) ^ (b in _PUNCT)):
                        continue
                    if a in by_char and b in by_char:
                        wanted.append((by_char[a], by_char[b]))
    lmap, rmap = membership(font) if use_groups else ({}, {})
    seen: set[tuple[str, str]] = set()
    out = []
    for left, right in dict.fromkeys(wanted):
        if left not in font or right not in font:
            continue
        lg, rg = lmap.get(left), rmap.get(right)
        grouped = bool(lg and rg)
        key = (lg, rg) if grouped else (left, right)
        if key in seen:
            continue
        seen.add(key)
        if grouped:
            left, right = lg[1:], rg[1:]  # a group pair is measured on the first glyphs, which name the groups
        value = gauge.kern(left, right, strength)
        if value is None:
            continue
        current = kerner.value(left, right)
        if abs(value - current) < 10 or (abs(value) < 10 and abs(current) < 10):
            continue
        out.append({"left": key[0], "right": key[1], "current": current, "value": value, "group": grouped})
    out.sort(key=lambda p: -abs(p["value"] - p["current"]))
    return {"pairs": out[:limit], "total": len(out), "checked": len(seen)}


@command(
    "kerning.suggest",
    "Suggest kerning from the optical gap between outlines, compared with HH (capitals) or nn (lowercase). "
    "scopes: upper, lower, mixed (capital then lowercase), figures, punctuation; or give pairs [[left, right]]. "
    "Group pairs are suggested when both glyphs are in groups. Changes nothing: review, then kerning.applySuggestions",
    fontId=Param(str), scopes=Param(list, False), pairs=Param(list, False), useGroups=Param(bool, False),
    strength=Param(float, False),
)
def kerning_suggest(session: Session, fontId: str, scopes: list | None = None, pairs: list | None = None,
                    useGroups: bool = True, strength: float = 0.8) -> dict[str, Any]:
    if not 0 < strength <= 1.5:
        raise EngineError("strength must be between 0 and 1.5", "invalid_params")
    return suggest(session.get(fontId).font, scopes or ["upper"], pairs, useGroups, strength)


@command(
    "kerning.applySuggestions",
    "Write reviewed kerning values [{left, right, value}] in one undo step: @group pairs to the groups, glyph pairs "
    "as pairs (0 removes)",
    mutates=True,
    fontId=Param(str), pairs=Param(list),
)
def kerning_apply_suggestions(session: Session, fontId: str, pairs: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    glyph_pairs: dict[tuple[str, str], int | None] = {}
    group_pairs: list[tuple[str, str, int]] = []
    for p in pairs:
        left, right, value = p.get("left"), p.get("right"), int(round(p.get("value", 0)))
        if not left or not right or abs(value) > 10 * font.em:
            raise EngineError(f"bad pair {p}", "invalid_params")
        if left.startswith("@") and right.startswith("@"):
            group_pairs.append((left, right, value))
        elif left.startswith("@") or right.startswith("@"):
            raise EngineError("give both sides as groups, or both as glyphs", "invalid_params")
        else:
            if left not in font or right not in font:
                raise EngineError(f"no glyph for the pair {left} {right}", "no_glyph")
            glyph_pairs[(left, right)] = value or None
    sub = class_subtable(font) if group_pairs else None
    before_classes = _read(font, sub) if sub else None
    old = _current_pairs(font, list(glyph_pairs))
    for left, right, value in group_pairs:
        _set_group_value(font, left, right, value)
    _pair_writer(font, glyph_pairs)()
    after_classes = _read(font, sub) if sub else None
    names = sorted({n for (a, b) in glyph_pairs for n in (a, b)} | {g for l, r, _ in group_pairs for g in (l[1:], r[1:])})

    def undo():
        if sub:
            _restorer(font, sub, before_classes)()
        _pair_writer(font, old)()

    def redo():
        if sub:
            _restorer(font, sub, after_classes)()
        _pair_writer(font, glyph_pairs)()

    _commit(session, entry, f"Kerning ({len(pairs)} pairs)", names, undo, redo)
    return {"applied": len(pairs), "history": entry.history()}
