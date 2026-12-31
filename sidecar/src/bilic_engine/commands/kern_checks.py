"""Kerning and spacing checks for the Validation view (M14.7): extreme values, pairs that never apply, pairs to
glyphs that are gone, letters left out of the kerning groups, and metrics keys that no longer match."""

from __future__ import annotations

import unicodedata
from typing import Any

from .kern_groups import groups_summary, membership
from .metrics_keys import check as check_keys
from .spacing_commands import Kerner, _kern_subtables, _pairs_of

EXTREME = 0.25  # of the em


def _letter(g) -> bool:
    return g.unicode >= 0 and unicodedata.category(chr(g.unicode)).startswith("L") and (len(g.foreground) or g.references)


def kerning_issues(font) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    limit = EXTREME * font.em
    kerner = Kerner(font)
    pair_subs = [s for s, is_class in _kern_subtables(font) if not is_class]
    extreme, covered, missing = [], [], []
    for g in font.glyphs():
        for sub in pair_subs:
            for right, value in _pairs_of(g, sub).items():
                pair = f"{g.glyphname} {right}"
                if right not in font:
                    missing.append(pair)
                    continue
                if abs(value) > limit:
                    extreme.append(f"{pair} ({value})")
                if kerner.source(g.glyphname, right) != sub:
                    covered.append(pair)
    summary = groups_summary(font)
    for p in summary["pairs"]:
        if abs(p["value"]) > limit:
            extreme.append(f"{p['left']} {p['right']} ({p['value']})")

    def issue(code: str, level: str, message: str, items: list[str]) -> None:
        shown = ", ".join(items[:8]) + (", …" if len(items) > 8 else "")
        issues.append({"code": code, "level": level, "message": f"{message}: {shown}.", "pairs": items[:200]})

    if extreme:
        issue("kernExtreme", "warning", f"{len(extreme)} kerning value(s) beyond {round(limit)} units", extreme)
    if covered:
        issue("kernCovered", "info", f"{len(covered)} kerning pair(s) never apply, an earlier pair covers them", covered)
    if missing:
        issue("kernMissingGlyph", "warning", f"{len(missing)} kerning pair(s) point to glyphs that no longer exist", missing)
    if summary["left"] or summary["right"]:
        lm, rm = membership(font)
        letters = [g.glyphname for g in font.glyphs() if _letter(g)]
        for side, members in (("left", lm), ("right", rm)):
            if not summary[side]:
                continue
            out = [n for n in letters if n not in members]
            if out:
                issues.append({"code": f"kernUngrouped{side.title()}", "level": "info",
                               "message": f"{len(out)} letter(s) are in no {side} kerning group, so group kerning skips them.",
                               "glyphs": out[:200]})
    keys = check_keys(font)
    if keys["stale"]:
        issues.append({"code": "metricsKeysStale", "level": "warning",
                       "message": f"{len(keys['stale'])} sidebearing(s) no longer match their metrics keys: use Metrics → Update metrics.",
                       "glyphs": sorted({s["glyph"] for s in keys["stale"]})[:200]})
    if keys["broken"]:
        issues.append({"code": "metricsKeysBroken", "level": "warning",
                       "message": f"{len(keys['broken'])} metrics key(s) cannot be worked out: "
                                  + "; ".join(f"{b['glyph']} {b['side']} {b['key']} ({b['error']})" for b in keys["broken"][:4]) + ".",
                       "glyphs": sorted({b["glyph"] for b in keys["broken"]})[:200]})
    return issues
