"""Metrics and spacing for M3: font vertical metrics, sidebearings, pair kerning and
a text preview laid out with the font's advance widths and kerning.

Kerning lives in FontForge GPOS pair lookups tagged 'kern'. Edits go to a plain
pair subtable (created on demand); class-based subtables from imported fonts are
read for the preview and listings but not edited here.
"""

from __future__ import annotations

from typing import Any, Callable

from ..model import _num, contours_to_svg_path, decomposed_contours
from .glyph_commands import _commit, _glyph, _restore, _snapshot
from .registry import EngineError, Param, command
from .session import HistoryEntry, Session

KERN_LOOKUP = "kern"
KERN_SUBTABLE = "kern-1"


# -- font metrics ----------------------------------------------------------------

_METRIC_ATTRS = {
    "ascent": "ascent",
    "descent": "descent",
    "xHeight": "os2_xheight",
    "capHeight": "os2_capheight",
    "italicAngle": "italicangle",
}


@command(
    "font.setMetrics",
    "Change vertical metrics. unitsPerEm rescales every glyph; descent is a positive number; "
    "lineGap sets both the typo and hhea line gaps",
    mutates=True,
    fontId=Param(str), unitsPerEm=Param(int, False), ascent=Param(int, False), descent=Param(int, False),
    xHeight=Param(int, False), capHeight=Param(int, False), italicAngle=Param(float, False), lineGap=Param(int, False),
)
def font_set_metrics(session: Session, fontId: str, unitsPerEm: int | None = None, ascent: int | None = None,
                     descent: int | None = None, xHeight: int | None = None, capHeight: int | None = None,
                     italicAngle: float | None = None, lineGap: int | None = None) -> dict[str, Any]:
    from .font_commands import _summary

    entry = session.get(fontId)
    font = entry.font
    if unitsPerEm is not None and not 16 <= unitsPerEm <= 16384:
        raise EngineError("unitsPerEm must be between 16 and 16384", "invalid_params")
    for name, value in (("ascent", ascent), ("descent", descent), ("lineGap", lineGap)):
        if value is not None and value < 0:
            raise EngineError(f"{name} must not be negative", "invalid_params")
    if italicAngle is not None and not -45 <= italicAngle <= 45:
        raise EngineError("italicAngle must be between -45 and 45", "invalid_params")

    values = {"ascent": ascent, "descent": descent, "xHeight": xHeight, "capHeight": capHeight, "italicAngle": italicAngle}
    changes = {_METRIC_ATTRS[k]: v for k, v in values.items() if v is not None}
    if lineGap is not None:
        changes["os2_typolinegap"] = lineGap
        changes["hhea_linegap"] = lineGap
    before = {attr: getattr(font, attr) for attr in changes}
    old_em = font.em

    def apply(attrs: dict[str, Any], em: int | None) -> Callable[[], None]:
        def run() -> None:
            if em is not None and em != font.em:
                font.em = em  # FontForge scales outlines, widths and metrics
            for attr, value in attrs.items():
                setattr(font, attr, value)
        return run

    apply(changes, unitsPerEm)()
    if changes or (unitsPerEm is not None and unitsPerEm != old_em):
        entry.record(HistoryEntry("Change font metrics", [], apply(before, old_em), apply(changes, unitsPerEm)))
        entry.dirty = True
        fields = list(changes) + (["em"] if unitsPerEm is not None else [])
        # A new em changes every glyph, so the UI reloads the whole grid.
        session.emit("font.changed", fontId=entry.id, dirty=True, fields=fields, reload=unitsPerEm is not None)
    return _summary(entry)


@command(
    "glyph.setSidebearings", "Set the left and/or right sidebearing of a glyph (moves the outline / changes the width)",
    mutates=True,
    fontId=Param(str), name=Param(str), left=Param(float, False), right=Param(float, False),
)
def glyph_set_sidebearings(session: Session, fontId: str, name: str, left: float | None = None,
                           right: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    xmin, ymin, xmax, ymax = glyph.boundingBox()
    if xmin == xmax == ymin == ymax == 0 and not glyph.references:
        raise EngineError(f"glyph '{name}' has no outline; set its width instead", "empty_glyph")
    before = _snapshot(glyph, "Fore")
    if left is not None:
        glyph.left_side_bearing = round(left)
    if right is not None:
        glyph.right_side_bearing = round(right)
    after = _snapshot(entry.font[name], "Fore")
    _commit(session, entry, f"Spacing of {name}", [name],
            lambda: _restore(session, entry, name, before),
            lambda: _restore(session, entry, name, after))
    return _spacing(entry.font[name])


def _spacing(glyph) -> dict[str, Any]:
    xmin, ymin, xmax, ymax = glyph.boundingBox()
    empty = xmin == xmax == ymin == ymax == 0
    return {
        "name": glyph.glyphname,
        "width": _num(glyph.width),
        "leftSideBearing": None if empty else _num(glyph.left_side_bearing),
        "rightSideBearing": None if empty else _num(glyph.right_side_bearing),
    }


# -- kerning ---------------------------------------------------------------------

def _kern_subtables(font) -> list[tuple[str, bool]]:
    """(subtable, is_class) for every subtable of a GPOS pair lookup with the 'kern' feature, in lookup order."""
    out = []
    for lookup in font.gpos_lookups:
        kind, _flags, features = font.getLookupInfo(lookup)
        if kind != "gpos_pair" or not any(tag == "kern" for tag, _ in features):
            continue
        for sub in font.getLookupSubtables(lookup):
            out.append((sub, bool(font.isKerningClass(sub))))
    return out


def _edit_subtable(font) -> str:
    """The pair subtable kerning edits go to; created (with its lookup) when the font has none."""
    for sub, is_class in _kern_subtables(font):
        if not is_class:
            return sub
    # Add to the font's existing kern lookup when it has one: a second lookup would add its
    # values on top of the first instead of overriding them.
    lookup = next((lk for lk in font.gpos_lookups
                   if font.getLookupInfo(lk)[0] == "gpos_pair"
                   and any(tag == "kern" for tag, _ in font.getLookupInfo(lk)[2])), None)
    if lookup is None:
        lookup = KERN_LOOKUP
        font.addLookup(lookup, "gpos_pair", (), (("kern", (("DFLT", ("dflt",)), ("latn", ("dflt",)))),))
    name = KERN_SUBTABLE
    n = 1
    while name in [s for s, _ in _kern_subtables(font)]:
        n += 1
        name = f"kern-{n}"
    # FontForge inserts a new subtable first, so these pairs win over class kerning in the lookup.
    font.addLookupSubtable(lookup, name)
    return name


def _pairs_of(glyph, subtable: str) -> dict[str, int]:
    return {entry[2]: int(entry[5]) for entry in glyph.getPosSub(subtable) if entry[1] == "Pair"}


def _write_pairs(glyph, subtable: str, pairs: dict[str, int]) -> None:
    glyph.removePosSub(subtable)
    for right, value in pairs.items():
        glyph.addPosSub(subtable, right, 0, 0, value, 0, 0, 0, 0, 0)


class Kerner:
    """Looks up kerning the way an OpenType shaper does: the first subtable that covers the pair wins."""

    def __init__(self, font):
        self.font = font
        self._classes: dict[str, tuple[dict[str, int], dict[str, int], list, int]] = {}
        # A CID-keyed font keeps its lookups with the subfonts it had; a subfont added later shows none. Read them,
        # and the kerning classes, from one that has them (a glyph's own pairs read the same from any subfont).
        current = getattr(font, "cidsubfont", -1) if getattr(font, "is_cid", False) else -1
        try:
            if current >= 0 and not font.gpos_lookups:
                for i in range(font.cidsubfontcnt):
                    font.cidsubfont = i
                    if font.gpos_lookups:
                        break
            self.subtables = _kern_subtables(font)
            for sub, is_class in self.subtables:
                if is_class and current >= 0:
                    self._class_maps(sub)
        finally:
            if current >= 0 and font.cidsubfont != current:
                font.cidsubfont = current

    def _class_maps(self, sub: str):
        if sub not in self._classes:
            first, second, offsets = self.font.getKerningClass(sub)
            fmap = {g: i for i, names in enumerate(first) if names for g in names}
            smap = {g: i for i, names in enumerate(second) if names for g in names}
            self._classes[sub] = (fmap, smap, list(offsets), len(second))
        return self._classes[sub]

    def source(self, left: str, right: str) -> str | None:
        """The subtable whose value the shaper uses for this pair, or None when nothing covers it."""
        if left not in self.font:
            return None
        glyph = self.font[left]
        for sub, is_class in self.subtables:
            if not is_class:
                if any(e[1] == "Pair" and e[2] == right for e in glyph.getPosSub(sub)):
                    return sub
            elif left in self._class_maps(sub)[0]:
                return sub
        return None

    def value(self, left: str, right: str) -> int:
        if left not in self.font:
            return 0
        glyph = self.font[left]
        for sub, is_class in self.subtables:
            if not is_class:
                for entry in glyph.getPosSub(sub):
                    if entry[1] == "Pair" and entry[2] == right:
                        return int(entry[5])
            else:
                fmap, smap, offsets, ncols = self._class_maps(sub)
                fi = fmap.get(left)
                if fi is None:
                    continue
                return int(offsets[fi * ncols + smap.get(right, 0)])
        return 0


@command(
    "font.kerning", "Kerning pairs from pair subtables (optionally only pairs that involve one glyph), "
    "plus a summary of class-based kerning",
    fontId=Param(str), glyph=Param(str, False, "only pairs where this glyph is left or right"),
    limit=Param(int, False, "maximum pairs to return, default 5000"),
)
def font_kerning(session: Session, fontId: str, glyph: str | None = None, limit: int | None = None) -> dict[str, Any]:
    font = session.get(fontId).font
    limit = limit or 5000
    subtables = _kern_subtables(font)
    pair_subs = [s for s, is_class in subtables if not is_class]
    kerner = Kerner(font)
    from .kern_groups import membership

    lm, rm = membership(font)
    pairs: list[dict[str, Any]] = []
    total = 0
    for g in font.glyphs():
        for sub in pair_subs:
            for right, value in _pairs_of(g, sub).items():
                if glyph is not None and glyph not in (g.glyphname, right):
                    continue
                total += 1
                if len(pairs) < limit:
                    other = font[right] if right in font else None
                    pairs.append({
                        "left": g.glyphname, "right": right, "value": value, "subtable": sub,
                        "leftUnicode": g.unicode if g.unicode >= 0 else None,
                        "rightUnicode": other.unicode if other is not None and other.unicode >= 0 else None,
                        # A pair an earlier subtable also covers never reaches the shaper.
                        "active": kerner.value(g.glyphname, right) == value and kerner.source(g.glyphname, right) == sub,
                        "missing": other is None,
                        # Both glyphs are in groups: this pair is an exception to the group kerning.
                        "exception": g.glyphname in lm and right in rm,
                    })
    classes = []
    for sub, is_class in subtables:
        if is_class:
            first, second, _ = font.getKerningClass(sub)
            classes.append({"subtable": sub, "leftClasses": len(first), "rightClasses": len(second)})
    return {"pairs": pairs, "total": total, "truncated": total > len(pairs), "classSubtables": classes}


@command(
    "kerning.set", "Set the kerning between two glyphs (0 removes the pair). Writes a pair, which overrides class kerning",
    mutates=True,
    fontId=Param(str), left=Param(str), right=Param(str), value=Param(int),
)
def kerning_set(session: Session, fontId: str, left: str, right: str, value: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    _glyph(entry, left)
    _glyph(entry, right)
    if abs(value) > 10 * font.em:
        raise EngineError("kerning value is out of range", "invalid_params")
    # Change the pair where it already is (an imported font may keep pairs in several subtables); new pairs go
    # to the subtable for edits.
    sub = next((s for s, is_class in _kern_subtables(font) if not is_class and right in _pairs_of(font[left], s)), None)
    sub = sub or _edit_subtable(font)
    old = _pairs_of(font[left], sub).get(right)

    def set_value(v: int | None) -> Callable[[], None]:
        def run() -> None:
            pairs = _pairs_of(font[left], sub)
            if v is None or v == 0:
                pairs.pop(right, None)
            else:
                pairs[right] = v
            _write_pairs(font[left], sub, pairs)
        return run

    set_value(value)()
    _commit(session, entry, f"Kern {left} {right}", [left], set_value(old), set_value(value))
    return {"left": left, "right": right, "value": Kerner(font).value(left, right), "history": entry.history()}


@command(
    "kerning.remove", "Remove kerning pairs (each from its own subtable, or from every pair subtable)", mutates=True,
    fontId=Param(str),
    pairs=Param(list, True, "[{left, right, subtable?}]"),
)
def kerning_remove(session: Session, fontId: str, pairs: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    pair_subs = [s for s, is_class in _kern_subtables(font) if not is_class]
    # Before: every (left glyph, subtable) the removal touches, with all its pairs, for undo.
    before: dict[tuple[str, str], dict[str, int]] = {}
    drop: dict[tuple[str, str], set[str]] = {}
    for p in pairs:
        if not isinstance(p, dict) or not isinstance(p.get("left"), str) or not isinstance(p.get("right"), str):
            raise EngineError("each pair needs left and right", "invalid_params")
        left, right = p["left"], p["right"]
        if left not in font:
            continue
        subs = [p["subtable"]] if isinstance(p.get("subtable"), str) else pair_subs
        for sub in subs:
            if sub not in pair_subs:
                continue
            current = _pairs_of(font[left], sub)
            if right in current:
                before.setdefault((left, sub), current)
                drop.setdefault((left, sub), set()).add(right)
    if not drop:
        return {"removed": 0, "history": entry.history()}

    def apply(state: dict[tuple[str, str], dict[str, int]]) -> Callable[[], None]:
        def run() -> None:
            for (left, sub), values in state.items():
                _write_pairs(font[left], sub, values)
        return run

    after = {k: {r: v for r, v in before[k].items() if r not in drop[k]} for k in drop}
    apply(after)()
    count = sum(len(v) for v in drop.values())
    lefts = sorted({left for left, _ in drop})
    _commit(session, entry, f"Remove {count} kerning pair{'s' if count != 1 else ''}", lefts, apply(before), apply(after))
    return {"removed": count, "history": entry.history()}



@command(
    "kerning.removeAll",
    "Remove every kerning pair of these glyphs, on either side (FontForge's Remove all kern pairs); without glyphs, "
    "every pair in the font. Kerning classes stay: classesKept says how many class subtables there are. One undo step",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, False),
)
def kerning_remove_all(session: Session, fontId: str, glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    subs = _kern_subtables(font)
    pair_subs = [s for s, is_class in subs if not is_class]
    classes = sum(1 for _, is_class in subs if is_class)
    if glyphs is not None:
        missing = [g for g in glyphs if not isinstance(g, str) or g not in font]
        if missing:
            raise EngineError(f"no glyph named {', '.join(map(str, missing[:5]))}", "no_glyph")
    wanted = set(glyphs) if glyphs else None
    before: dict[tuple[str, str], dict[str, int]] = {}
    after: dict[tuple[str, str], dict[str, int]] = {}
    count = 0
    for g in font.glyphs():
        for sub in pair_subs:
            pairs = _pairs_of(g, sub)
            if not pairs:
                continue
            keep = {} if wanted is None or g.glyphname in wanted else {r: v for r, v in pairs.items() if r not in wanted}
            if len(keep) != len(pairs):
                before[(g.glyphname, sub)] = pairs
                after[(g.glyphname, sub)] = keep
                count += len(pairs) - len(keep)
    if not count:
        return {"removed": 0, "classesKept": classes, "history": entry.history()}

    def apply(state: dict[tuple[str, str], dict[str, int]]) -> Callable[[], None]:
        def run() -> None:
            for (left, sub), values in state.items():
                if left in font:
                    _write_pairs(font[left], sub, values)
        return run

    apply(after)()
    lefts = sorted({left for left, _ in before})
    _commit(session, entry, f"Remove {count} kerning pair{'s' if count != 1 else ''}", lefts, apply(before), apply(after))
    return {"removed": count, "classesKept": classes, "history": entry.history()}


# -- preview ---------------------------------------------------------------------

def _tokens(line: str, cmap: dict[int, str], font) -> list[tuple[str | None, int | None]]:
    """Split a line into glyphs: characters through the cmap, '/name' for glyph names (ends at space or '/')."""
    out: list[tuple[str | None, int | None]] = []
    i = 0
    while i < len(line):
        ch = line[i]
        if ch == "/" and i + 1 < len(line) and line[i + 1] not in " /":
            j = i + 1
            while j < len(line) and line[j] not in " /":
                j += 1
            name = line[i + 1:j]
            out.append((name if name in font else None, None))
            i = j + 1 if j < len(line) and line[j] == " " else j
            continue
        cp = ord(ch)
        out.append((cmap.get(cp), cp))
        i += 1
    return out


@command(
    "font.preview",
    "Lay out text with advance widths and kerning (no shaping of ligatures). '/name' inserts a glyph by name; "
    "lines are separated by newlines. Returns positions and one SVG path per glyph used",
    fontId=Param(str), text=Param(str), kerning=Param(bool, False, "apply kerning, default true"),
)
def font_preview(session: Session, fontId: str, text: str, kerning: bool = True) -> dict[str, Any]:
    font = session.get(fontId).font
    if len(text) > 5000:
        raise EngineError("preview text is limited to 5000 characters", "invalid_params")
    cmap = {g.unicode: g.glyphname for g in font.glyphs() if g.unicode >= 0}
    kerner = Kerner(font) if kerning else None
    class_subs = {s for s, is_class in _kern_subtables(font) if is_class}
    notdef = ".notdef" if ".notdef" in font else None
    paths: dict[str, str] = {}
    lines = []
    for raw in text.split("\n"):
        x = 0
        prev: str | None = None
        glyphs = []
        for name, cp in _tokens(raw, cmap, font):
            missing = name is None
            shown = name or notdef
            if shown is None:
                glyphs.append({"name": None, "unicode": cp, "x": x, "width": 0, "kern": 0, "missing": True})
                prev = None
                continue
            g = font[shown]
            kern = kerner.value(prev, shown) if (kerner and prev) else 0
            source = kerner.source(prev, shown) if (kerner and prev and kern) else None
            x += kern
            spacing = _spacing(g)
            glyphs.append({
                "name": shown, "unicode": cp, "x": x, "width": spacing["width"], "kern": kern, "missing": missing,
                "kernSource": None if source is None else ("group" if source in class_subs else "pair"),
                "leftSideBearing": spacing["leftSideBearing"], "rightSideBearing": spacing["rightSideBearing"],
            })
            if shown not in paths:
                paths[shown] = contours_to_svg_path(decomposed_contours(g))
            x += g.width
            prev = shown
        lines.append({"glyphs": glyphs, "width": x})
    # Colour glyphs in the text (M16.3): their layers, with the layer glyphs' outlines, so the app can draw them in
    # their palette colours.
    from .color_commands import read_colors

    colors = read_colors(font)
    layers = {}
    for name in list(paths):
        stack = [layer for layer in colors["layers"].get(name, []) if layer["glyph"] in font]
        if stack:
            layers[name] = stack
            for layer in stack:
                if layer["glyph"] not in paths:
                    paths[layer["glyph"]] = contours_to_svg_path(decomposed_contours(font[layer["glyph"]]))
    return {
        "unitsPerEm": font.em, "ascent": font.ascent, "descent": font.descent,
        "lines": lines, "paths": paths,
        "colors": {"palettes": colors["palettes"], "layers": layers},
    }
