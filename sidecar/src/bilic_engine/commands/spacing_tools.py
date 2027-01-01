"""Spacing tools (M14.5): center in width, a fixed (tabular) width, and spacing from the control glyphs H O n o.

Spacing from controls follows the control-glyph method type designers use: a side whose edge is a straight stem
takes the straight value of its case (from H, or n), a round side takes the round value (from O, or o). Sides that
are neither (diagonals, open shapes, terminals) are left for the designer and reported.
"""

from __future__ import annotations

from typing import Any

from .glyph_commands import _commit
from .kern_groups import _case, _profile, _zone_top
from .metrics_keys import _empty, _put_spacing, _spacing_state
from .registry import EngineError, Param, command
from .session import Session

CONTROLS = {"upper": ("H", "O"), "lower": ("n", "o")}


def _targets(entry, glyphs: list | None) -> list[str]:
    font = entry.font
    if glyphs:
        missing = [g for g in glyphs if g not in font]
        if missing:
            raise EngineError(f"no glyph named {', '.join(missing[:5])}", "no_glyph")
        return list(dict.fromkeys(glyphs))
    return [g.glyphname for g in font.glyphs()]


def _record(session: Session, entry, label: str, before: dict, names: list[str]) -> None:
    font = entry.font
    after = _spacing_state(font, names)
    _commit(session, entry, label, names,
            lambda: _put_spacing(font, {n: before[n] for n in names}),
            lambda: _put_spacing(font, after))


def center(font, name: str) -> bool:
    g = font[name]
    if _empty(g):
        return False
    lsb, rsb = g.left_side_bearing, g.right_side_bearing
    total = lsb + rsb
    left = round(total / 2)
    if round(lsb) == left and round(rsb) == round(total) - left:
        return False
    g.left_side_bearing = left
    g.right_side_bearing = round(total) - left
    return True


def set_width(font, name: str, width: int, align: str) -> bool:
    g = font[name]
    if round(g.width) == width:
        return False
    if _empty(g):
        g.width = width
        return True
    lsb, rsb = g.left_side_bearing, g.right_side_bearing
    ink = g.width - lsb - rsb
    room = width - ink
    if align == "center":
        left = room / 2
    elif align == "left":
        left = lsb
    elif align == "right":
        left = room - rsb
    else:  # keep the ratio of the two sidebearings
        left = room * (lsb / (lsb + rsb)) if lsb + rsb else room / 2
    g.left_side_bearing = round(left)
    g.width = width
    return True


def side_kind(font, glyph, side: str) -> str | None:
    """'straight', 'round' or None (anything else), from the glyph's edge through its case's zone."""
    case = _case(glyph)
    if not case:
        return None
    prof = _profile(font, glyph, side, _zone_top(font, case))
    if not prof:
        return None
    em = font.em
    have = [p for p in prof if p is not None]
    if len(have) < len(prof) - 2:
        return None
    if max(have) <= 0.02 * em:
        return "straight"
    mid = [p for p in prof[3:6] if p is not None]
    ends = [p for p in (prof[0], prof[-1]) if p is not None]
    if mid and ends and max(mid) <= 0.02 * em and min(ends) >= 0.04 * em:
        # A bowl: the edge comes in steadily towards the top and the bottom.
        top, bottom = prof[4:], prof[4::-1]
        steady = all(
            all(b is None or a is None or b >= a - 0.01 * em for a, b in zip(part, part[1:])) for part in (top, bottom)
        )
        if steady:
            return "round"
    return None


def control_values(font) -> dict[str, dict[str, float]]:
    """Straight and round sidebearings of each case, from H O (capitals) and n o (lowercase) where they are drawn."""
    out: dict[str, dict[str, float]] = {}
    for case, (straight, round_) in CONTROLS.items():
        vals: dict[str, float] = {}
        if straight in font and not _empty(font[straight]):
            g = font[straight]
            # n's right stem sits under the arch, so its left side is the straight value; H is the mean of both.
            vals["straight"] = round(g.left_side_bearing if case == "lower" else (g.left_side_bearing + g.right_side_bearing) / 2)
        if round_ in font and not _empty(font[round_]):
            g = font[round_]
            vals["round"] = round((g.left_side_bearing + g.right_side_bearing) / 2)
        if vals:
            out[case] = vals
    return out


def plan_from_controls(font, names: list[str], values: dict[str, dict[str, float]]) -> tuple[list, list]:
    changes, skipped = [], []
    controls = {n for pair in CONTROLS.values() for n in pair}
    for name in names:
        g = font[name]
        if name in controls or _empty(g):
            continue
        case = _case(g)
        if not case:
            continue
        for side in ("left", "right"):
            kind = side_kind(font, g, side)
            want = values.get(case, {}).get(kind) if kind else None
            if want is None:
                skipped.append({"glyph": name, "side": side, "reason": "not a straight or round side" if not kind else f"no {kind} value for {case} glyphs"})
                continue
            have = round(g.left_side_bearing if side == "left" else g.right_side_bearing)
            if have != round(want):
                changes.append({"glyph": name, "side": side, "kind": kind, "from": have, "to": round(want)})
    return changes, skipped


@command(
    "spacing.center",
    "Center glyphs in their width: both sidebearings become equal and the width stays (figures, punctuation, monospace)",
    mutates=True,
    fontId=Param(str), glyphs=Param(list),
)
def spacing_center(session: Session, fontId: str, glyphs: list) -> dict[str, Any]:
    entry = session.get(fontId)
    names = _targets(entry, glyphs)
    before = _spacing_state(entry.font, names)
    changed = [n for n in names if center(entry.font, n)]
    if changed:
        _record(session, entry, "Center in width", before, changed)
    return {"changed": changed, "history": entry.history()}


@command(
    "spacing.setWidth",
    "Change glyph widths. mode set (default): give every glyph this width (tabular figures, monospace); increment: "
    "add width (negative narrows); scale: width percent of each glyph's own width. align: where the outline goes in "
    "the new width: center (in the middle), keep (keep the ratio of the sidebearings), left or right (keep that "
    "sidebearing)",
    mutates=True,
    fontId=Param(str), glyphs=Param(list), width=Param(float, True, "the width, the units to add, or the percent"),
    align=Param(str, False), mode=Param(str, False, "set, increment or scale"),
)
def spacing_set_width(session: Session, fontId: str, glyphs: list, width: float, align: str = "center",
                      mode: str = "set") -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if align not in ("center", "keep", "left", "right"):
        raise EngineError("align must be center, keep, left or right", "bad_align")
    if mode not in ("set", "increment", "scale"):
        raise EngineError("mode must be set, increment or scale", "invalid_params")
    if mode == "scale" and width <= 0:
        raise EngineError("scale must be above 0%", "bad_width")
    names = _targets(entry, glyphs)

    def target(n: str) -> int:
        w = font[n].width
        return round(width if mode == "set" else w + width if mode == "increment" else w * width / 100)

    wanted = {n: target(n) for n in names}
    bad = [n for n, w in wanted.items() if not 0 <= w <= 4 * font.em]
    if bad:
        raise EngineError(f"width {wanted[bad[0]]} for {bad[0]} is out of range", "bad_width", {"glyphs": bad[:20]})
    before = _spacing_state(font, names)
    changed = [n for n in names if set_width(font, n, wanted[n], align)]
    if changed:
        label = f"Width {round(width)}" if mode == "set" else f"Width {width:+g}" if mode == "increment" else f"Width {width:g}%"
        _record(session, entry, label, before, changed)
    return {"changed": changed, "history": entry.history()}


@command(
    "spacing.fromControls",
    "Space glyphs from the control glyphs: straight sides take the straight value of their case (H for capitals, n "
    "for lowercase), round sides the round value (O, o). Other sides are left and listed as skipped. values overrides "
    "{upper|lower: {straight, round}}; dryRun only reports",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, False), values=Param(dict, False), dryRun=Param(bool, False),
)
def spacing_from_controls(session: Session, fontId: str, glyphs: list | None = None, values: dict | None = None,
                          dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    vals = control_values(font)
    for case, v in (values or {}).items():
        given = {k: float(x) for k, x in v.items() if k in ("straight", "round") and x is not None} if isinstance(v, dict) else {}
        if case in CONTROLS and given:
            vals.setdefault(case, {}).update(given)
    if not vals:
        raise EngineError("draw H and O (or n and o) first: their sidebearings are the values to space from", "no_controls")
    names = _targets(entry, glyphs)
    changes, skipped = plan_from_controls(font, names, vals)
    if changes and not dryRun:
        touched = list(dict.fromkeys(c["glyph"] for c in changes))
        before = _spacing_state(font, touched)
        for c in changes:
            g = font[c["glyph"]]
            if c["side"] == "left":
                g.left_side_bearing = c["to"]
            else:
                g.right_side_bearing = c["to"]
        _record(session, entry, "Space from controls", before, touched)
    return {"controls": vals, "changes": changes, "skipped": skipped, "applied": bool(changes) and not dryRun,
            "history": entry.history()}
