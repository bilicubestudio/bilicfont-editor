"""Metrics keys (M14.4): a sidebearing that follows another glyph, like "=n", "=|o" or "=H+10".

FontForge has no metrics keys, so they are kept in a BilicFont data block in the font comment, which the .sfd keeps
and exported fonts leave out. A left key "=n" means "the left sidebearing of n", "=|n" the opposite side (the right
sidebearing of n), and "+10" / "-10" adds to it. Keys may chain (n follows h, m follows n). An accented glyph built
on a letter (its base component at x 0 and no outline of its own) follows the width of that letter.
"""

from __future__ import annotations

import json
import re
import unicodedata
from typing import Any

from .glyph_commands import _commit, _glyph
from .registry import EngineError, Param, command
from .session import Session

SIDES = ("left", "right")
_DATA = re.compile(r"\n?<bilic-data>(.*?)</bilic-data>", re.S)
_KEY = re.compile(r"^=\s*(\|)?\s*([A-Za-z0-9._\-]+)\s*(?:([+\-])\s*(\d+(?:\.\d+)?))?\s*$")


# -- the data block in the font comment ------------------------------------------

def read_data(font) -> dict[str, Any]:
    m = _DATA.search(font.comment or "")
    try:
        data = json.loads(m.group(1)) if m else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def write_data(font, data: dict[str, Any]) -> None:
    rest = _DATA.sub("", font.comment or "").rstrip()
    clean = {k: v for k, v in data.items() if v}
    block = f"<bilic-data>{json.dumps(clean, separators=(',', ':'), sort_keys=True)}</bilic-data>" if clean else ""
    font.comment = f"{rest}\n{block}".strip() if block else rest


def read_keys(font) -> dict[str, dict[str, str]]:
    keys = read_data(font).get("metricsKeys") or {}
    return {g: {s: k for s, k in v.items() if s in SIDES and isinstance(k, str)} for g, v in keys.items() if isinstance(v, dict)}


def rename_data(font, plan: dict[str, str]) -> None:
    """Glyph names in the data block follow a rename: colour layer stacks and their layer glyphs, and metrics keys
    (the glyph that has a key, and the glyph a key names). FontForge itself only renames what it knows about."""
    data = read_data(font)
    changed = False
    colors = data.get("colors")
    if isinstance(colors, dict) and isinstance(colors.get("layers"), dict):
        layers = {}
        for base, stack in colors["layers"].items():
            if isinstance(stack, list):
                for layer in stack:
                    if isinstance(layer, dict) and layer.get("glyph") in plan:
                        layer["glyph"] = plan[layer["glyph"]]
                        changed = True
            changed |= base in plan
            layers[plan.get(base, base)] = stack
        colors["layers"] = layers
    keys = data.get("metricsKeys")
    if isinstance(keys, dict):
        moved = {}
        for g, sides in keys.items():
            changed |= g in plan
            if isinstance(sides, dict):
                for side, key in list(sides.items()):
                    m = _KEY.match(key) if isinstance(key, str) else None
                    if m and m.group(2) in plan:
                        sides[side] = key[:m.start(2)] + plan[m.group(2)] + key[m.end(2):]
                        changed = True
            moved[plan.get(g, g)] = sides
        data["metricsKeys"] = moved
    if changed:
        write_data(font, data)


def _write_keys(font, keys: dict[str, dict[str, str]]) -> None:
    data = read_data(font)
    data["metricsKeys"] = {g: v for g, v in keys.items() if v}
    write_data(font, data)


# -- keys ------------------------------------------------------------------------

def parse_key(key: str) -> tuple[bool, str, float]:
    """(opposite side, glyph, offset) of a key such as "=|o+10"."""
    m = _KEY.match(key or "")
    if not m:
        raise EngineError(f"'{key}' is not a metrics key: write =n, =|o (the other side of o) or =H+10", "bad_key")
    opposite, name, sign, amount = m.groups()
    offset = float(amount or 0) * (-1 if sign == "-" else 1)
    return bool(opposite), name, offset


def _empty(glyph) -> bool:
    xmin, ymin, xmax, ymax = glyph.boundingBox()
    return xmin == xmax == ymin == ymax == 0


def _bearing(glyph, side: str) -> float:
    return glyph.left_side_bearing if side == "left" else glyph.right_side_bearing


def _set_bearing(glyph, side: str, value: float) -> None:
    if side == "left":
        glyph.left_side_bearing = round(value)
    else:
        glyph.right_side_bearing = round(value)


class Resolver:
    """Works out what each key asks for, following chains of keys and catching loops."""

    def __init__(self, font, keys: dict[str, dict[str, str]]):
        self.font = font
        self.keys = keys
        self.done: dict[tuple[str, str], float] = {}

    def value(self, name: str, side: str, path: tuple = ()) -> float:
        """The sidebearing `name` should have on `side`: its key's target, or its own value when it has no key."""
        if (name, side) in self.done:
            return self.done[(name, side)]
        if name not in self.font:
            raise EngineError(f"glyph '{name}' does not exist", "no_glyph")
        key = self.keys.get(name, {}).get(side)
        if not key:
            return _bearing(self.font[name], side)
        if (name, side) in path:
            chain = " → ".join(f"{n} {s}" for n, s in (*path, (name, side)))
            raise EngineError(f"metrics keys go round in a loop: {chain}", "key_loop")
        opposite, target, offset = parse_key(key)
        target_side = side if not opposite else ("right" if side == "left" else "left")
        if target not in self.font or _empty(self.font[target]):
            raise EngineError(f"key {key} of {name}: glyph '{target}' does not exist or has no outline", "bad_key")
        v = self.value(target, target_side, (*path, (name, side))) + offset
        self.done[(name, side)] = v
        return v


def composite_base(font, glyph) -> str | None:
    """The letter an accented glyph is built on, when it has no outline of its own and that letter sits at x 0."""
    if len(glyph.foreground) or not glyph.references:
        return None
    for name, matrix, *_ in glyph.references:
        if name in font and font[name].unicode >= 0 and unicodedata.category(chr(font[name].unicode)).startswith("L"):
            return name if abs(matrix[4]) < 0.5 and abs(matrix[0] - 1) < 1e-6 else None
    return None


def check(font) -> dict[str, Any]:
    """Every key, the glyphs whose sidebearings no longer match their keys, and keys that cannot be worked out."""
    keys = read_keys(font)
    res = Resolver(font, keys)
    stale, broken = [], []
    for name, sides in sorted(keys.items()):
        for side, key in sides.items():
            if name not in font:
                broken.append({"glyph": name, "side": side, "key": key, "error": "the glyph no longer exists"})
                continue
            try:
                want = round(res.value(name, side))
            except EngineError as exc:
                broken.append({"glyph": name, "side": side, "key": key, "error": str(exc)})
                continue
            have = round(_bearing(font[name], side))
            if not _empty(font[name]) and have != want:
                stale.append({"glyph": name, "side": side, "current": have, "expected": want})
    for g in font.glyphs():
        base = composite_base(font, g)
        if base and g.glyphname not in keys and round(g.width) != round(font[base].width):
            stale.append({"glyph": g.glyphname, "side": "width", "current": round(g.width), "expected": round(font[base].width), "base": base})
    return {"keys": keys, "stale": stale, "broken": broken}


# -- applying keys ---------------------------------------------------------------

def _spacing_state(font, names) -> dict[str, tuple[float | None, float]]:
    return {n: (None if _empty(font[n]) else font[n].left_side_bearing, font[n].width) for n in names if n in font}


def _put_spacing(font, state: dict[str, tuple[float | None, float]]) -> None:
    for n, (lsb, width) in state.items():
        if n not in font:
            continue
        if lsb is not None:
            font[n].left_side_bearing = round(lsb)
        font[n].width = round(width)


def apply_keys(font, only: set[str] | None = None) -> list[str]:
    """Set each glyph's sidebearings from its keys, then accented glyphs' widths from their base. Returns the glyphs
    that changed. With `only`, just those glyphs and the glyphs whose keys or base lead to them."""
    keys = read_keys(font)
    res = Resolver(font, keys)

    def leads_to(name: str, seen: frozenset = frozenset()) -> bool:
        if only is None or name in only:
            return True
        if name in seen:
            return False
        for key in keys.get(name, {}).values():
            try:
                _o, target, _off = parse_key(key)
            except EngineError:
                continue
            if leads_to(target, seen | {name}):
                return True
        return False

    changed: list[str] = []
    # Work out every target first, so a glyph that moves does not change what a later key reads.
    plan: list[tuple[str, str, float]] = []
    for name, sides in keys.items():
        if name not in font or _empty(font[name]) or not leads_to(name):
            continue
        for side in sides:
            try:
                plan.append((name, side, res.value(name, side)))
            except EngineError:
                continue
    for name, side, want in plan:
        if round(_bearing(font[name], side)) != round(want):
            _set_bearing(font[name], side, want)
            if name not in changed:
                changed.append(name)
    for g in font.glyphs():
        base = composite_base(font, g)
        if base and g.glyphname not in keys and (only is None or base in only or base in changed or g.glyphname in only):
            if round(g.width) != round(font[base].width):
                g.width = round(font[base].width)
                changed.append(g.glyphname)
    return changed


# -- commands --------------------------------------------------------------------

@command(
    "metrics.keys",
    "Metrics keys of the font (a sidebearing that follows another glyph: =n, =|o for the other side of o, =H+10), "
    "the glyphs that no longer match their keys (stale; side 'width' for an accented glyph whose width differs from "
    "its base letter) and keys that cannot be worked out (broken)",
    fontId=Param(str),
)
def metrics_keys(session: Session, fontId: str) -> dict[str, Any]:
    return check(session.get(fontId).font)


@command(
    "metrics.setKey",
    "Give a glyph side a metrics key (=n: the same side of n; =|o: the other side of o; =H+10, =n-5) and apply it now. "
    "An empty key removes it and leaves the sidebearing as it is",
    mutates=True,
    fontId=Param(str), glyph=Param(str), side=Param(str), key=Param(str, False),
)
def metrics_set_key(session: Session, fontId: str, glyph: str, side: str, key: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if side not in SIDES:
        raise EngineError("side must be 'left' or 'right'", "bad_side")
    g = _glyph(entry, glyph)
    key = (key or "").strip() or None
    keys = read_keys(font)
    before_comment = font.comment or ""
    if key:
        if _empty(g):
            raise EngineError(f"glyph '{glyph}' has no outline; set its width instead", "empty_glyph")
        _o, target, _off = parse_key(key)
        if target == glyph and not _o:
            raise EngineError("a key cannot point to the same side of its own glyph", "key_loop")
        keys.setdefault(glyph, {})[side] = key
        Resolver(font, keys).value(glyph, side)  # raises on loops and missing glyphs before anything changes
    else:
        keys.get(glyph, {}).pop(side, None)
    touched = [glyph] + [n for n, s in keys.items() if n != glyph and n in font]
    before = _spacing_state(font, touched)
    _write_keys(font, keys)
    changed = apply_keys(font, {glyph}) if key else []
    after_comment = font.comment or ""
    names = sorted({glyph, *changed})
    after = _spacing_state(font, names)

    def undo():
        font.comment = before_comment
        _put_spacing(font, {n: before[n] for n in names if n in before})

    def redo():
        font.comment = after_comment
        _put_spacing(font, after)

    _commit(session, entry, f"Metrics key of {glyph}", names, undo, redo)
    from .spacing_commands import _spacing

    return {**_spacing(font[glyph]), "key": key, "changed": names, **check(font), "history": entry.history()}


@command(
    "metrics.update",
    "Apply metrics keys: set sidebearings from their keys and accented glyphs' widths from their base letter. "
    "With glyphs, only those and the glyphs that follow them",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, False),
)
def metrics_update(session: Session, fontId: str, glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    everyone = [g.glyphname for g in font.glyphs()]
    before = _spacing_state(font, everyone)
    changed = apply_keys(font, set(glyphs) if glyphs else None)
    if changed:
        after = _spacing_state(font, changed)
        _commit(session, entry, "Update metrics", changed,
                lambda: _put_spacing(font, {n: before[n] for n in changed}),
                lambda: _put_spacing(font, after))
    return {"changed": changed, **check(font), "history": entry.history()}
