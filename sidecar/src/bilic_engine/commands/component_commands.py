"""Components (references to other glyphs) and anchors: add, move, remove, decompose; attach marks by anchor."""

from __future__ import annotations

from typing import Any

from ..model import decomposed_contours
from .glyph_commands import DEFAULT_LAYER, _commit, _glyph, _glyph_payload, _restore, _snapshot, _write
from .registry import EngineError, Param, command
from .session import OpenFont, Session

ANCHOR_TYPES = {"base", "mark", "basemark", "entry", "exit", "ligature"}
MARK_LOOKUP = "BilicFont mark"
MARK_SUBTABLE = "BilicFont mark-1"


def _state(glyph) -> dict[str, Any]:
    """Everything these commands change: outline, components, anchors, width."""
    return {
        "outline": _snapshot(glyph, DEFAULT_LAYER),
        "refs": [(n, tuple(m)) for n, m, *_ in glyph.references],
        "anchors": [tuple(a) for a in glyph.anchorPoints],
    }


def _set_refs(glyph, refs: list) -> None:
    glyph.references = tuple(reversed([(n, tuple(m)) for n, m in refs]))  # FontForge reverses what it is given


def _apply(session: Session, entry: OpenFont, name: str, state: dict[str, Any]) -> None:
    _restore(session, entry, name, state["outline"])
    glyph = entry.font[name]
    _set_refs(glyph, state["refs"])
    glyph.anchorPoints = tuple(state["anchors"])


def _record(session: Session, entry: OpenFont, name: str, before: dict, label: str) -> dict[str, Any]:
    after = _state(entry.font[name])
    _commit(session, entry, f"{label} in {name}", [name],
            lambda: _apply(session, entry, name, before), lambda: _apply(session, entry, name, after))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


def _uses(font, name: str, target: str, depth: int = 0) -> bool:
    """Whether glyph `name` contains `target` through its components, at any depth."""
    if name == target:
        return True
    if depth > 8 or name not in font:
        return False
    return any(_uses(font, ref, target, depth + 1) for ref, *_ in font[name].references)


def _check_components(font, name: str, components: Any) -> list[tuple[str, tuple]]:
    if not isinstance(components, list):
        raise EngineError("components must be a list of {glyph, transform}", "invalid_params")
    out = []
    for c in components:
        if not isinstance(c, dict) or not isinstance(c.get("glyph"), str):
            raise EngineError("each component needs a glyph name", "invalid_params")
        g = c["glyph"]
        if g not in font:
            raise EngineError(f"glyph '{g}' not found", "unknown_glyph", {"glyph": g})
        if _uses(font, g, name):
            raise EngineError(f"'{g}' contains '{name}', so it can't be its component", "invalid_params")
        m = c.get("transform", [1, 0, 0, 1, 0, 0])
        if not (isinstance(m, list) and len(m) == 6 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in m)):
            raise EngineError("transform must be six numbers [xx, xy, yx, yy, dx, dy]", "invalid_params")
        out.append((g, tuple(float(v) for v in m)))
    return out


@command(
    "glyph.setComponents",
    "Replace the components of a glyph: [{glyph, transform: [xx, xy, yx, yy, dx, dy]}], in order. Use it to move, "
    "scale or remove components; a glyph can't contain itself. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), components=Param(list, True, "[{glyph, transform}]"),
)
def glyph_set_components(session: Session, fontId: str, name: str, components: list) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    refs = _check_components(entry.font, name, components)
    before = _state(glyph)
    _set_refs(glyph, refs)
    return _record(session, entry, name, before, "Components")


def _anchors_of(font, name: str, matrix=(1, 0, 0, 1, 0, 0), depth: int = 0) -> list[tuple[str, str, float, float]]:
    """A glyph's anchors, its own and those its components bring, moved by `matrix`."""
    a, b, c, d, e, f = matrix
    glyph = font[name]
    out = [(n, t, a * x + c * y + e, b * x + d * y + f) for n, t, x, y, *_ in glyph.anchorPoints]
    if depth < 8:
        for ref, m, *_ in glyph.references:
            if ref in font:
                ra, rb, rc, rd, re_, rf = m
                composed = (ra * a + rb * c, ra * b + rb * d, rc * a + rd * c, rc * b + rd * d,
                            re_ * a + rf * c + e, re_ * b + rf * d + f)
                out += _anchors_of(font, ref, composed, depth + 1)
    return out


@command(
    "glyph.addComponent",
    "Add another glyph as a component. With no x/y it attaches by anchor when it can: a mark anchor of the new "
    "component lands on the base (or mark-to-mark) anchor of the same name already in the glyph, the last one "
    "added first, so stacked accents work; otherwise it goes at 0, 0. attachedTo names the anchor used",
    mutates=True,
    fontId=Param(str), name=Param(str), glyph=Param(str, True, "the glyph to add"),
    x=Param(float, False, "offset, font units"), y=Param(float, False, "offset, font units"),
)
def glyph_add_component(session: Session, fontId: str, name: str, glyph: str, x: float | None = None,
                        y: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    target = _glyph(entry, name)
    font = entry.font
    refs = [(n, tuple(m)) for n, m, *_ in target.references]
    _check_components(font, name, [{"glyph": glyph}])
    attached = None
    dx, dy = x or 0.0, y or 0.0
    if x is None and y is None:
        marks = {n: (ax, ay) for n, t, ax, ay in _anchors_of(font, glyph) if t == "mark"}
        # Bases from the glyph itself and its components, the most recently added component first.
        bases: list[tuple[str, float, float]] = []
        for ref, m in reversed(refs):
            bases += [(n, ax, ay) for n, t, ax, ay in _anchors_of(font, ref, m) if t in ("base", "basemark")]
        bases += [(n, ax, ay) for n, t, ax, ay, *_ in target.anchorPoints if t == "base"]
        for n, bx, by in bases:
            if n in marks:
                dx, dy, attached = bx - marks[n][0], by - marks[n][1], n
                break
    before = _state(target)
    _set_refs(target, refs + [(glyph, (1.0, 0.0, 0.0, 1.0, round(dx), round(dy)))])
    payload = _record(session, entry, name, before, "Add component")
    payload["attachedTo"] = attached
    return payload


@command(
    "glyph.decompose",
    "Decompose components into ordinary contours (in the foreground layer), so they can be edited: components: "
    "indices, default all. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), components=Param(list, False, "component indices, default all"),
)
def glyph_decompose(session: Session, fontId: str, name: str, components: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    font = entry.font
    refs = [(n, tuple(m)) for n, m, *_ in glyph.references]
    picked = sorted({i for i in components if isinstance(i, int)}) if components else list(range(len(refs)))
    if not refs or any(i < 0 or i >= len(refs) for i in picked):
        raise EngineError("no such component", "invalid_params", {"components": len(refs)})
    before = _state(glyph)
    added = [c for i in picked if refs[i][0] in font for c in decomposed_contours(font[refs[i][0]], refs[i][1])]
    _write(session, entry, name, DEFAULT_LAYER, before["outline"]["contours"] + added)
    glyph = entry.font[name]
    _set_refs(glyph, [r for i, r in enumerate(refs) if i not in picked])
    glyph.anchorPoints = tuple(before["anchors"])
    return _record(session, entry, name, before, "Decompose")


def _ensure_class(font, cls: str) -> None:
    for lookup in font.gpos_lookups:
        for sub in font.getLookupSubtables(lookup):
            try:
                if cls in font.getLookupSubtableAnchorClasses(sub):
                    return
            except Exception:  # noqa: BLE001 - not an anchor subtable
                continue
    if MARK_LOOKUP not in font.gpos_lookups:
        font.addLookup(MARK_LOOKUP, "gpos_mark2base", (), (("mark", (("DFLT", ("dflt",)), ("latn", ("dflt",)))),))
        font.addLookupSubtable(MARK_LOOKUP, MARK_SUBTABLE)
    font.addAnchorClass(MARK_SUBTABLE, cls)


@command(
    "glyph.setAnchors",
    "Replace the anchors of a glyph: [{name, type, x, y}], type base (on a base letter) or mark (on an accent), "
    "also basemark, entry, exit. A new anchor name gets its own class in a mark-to-base lookup (feature mark), "
    "so an accent with a mark anchor named like a letter's base anchor attaches to it. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), anchors=Param(list, True, "[{name, type, x, y}]"),
)
def glyph_set_anchors(session: Session, fontId: str, name: str, anchors: list) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    points = []
    for a in anchors:
        if not isinstance(a, dict) or not isinstance(a.get("name"), str) or not a["name"].strip():
            raise EngineError("each anchor needs a name", "invalid_params")
        t = a.get("type", "base")
        if t not in ANCHOR_TYPES:
            raise EngineError(f"anchor type must be one of {sorted(ANCHOR_TYPES)}", "invalid_params")
        if not all(isinstance(a.get(k), (int, float)) and not isinstance(a.get(k), bool) for k in ("x", "y")):
            raise EngineError("anchor x and y must be numbers", "invalid_params")
        points.append((a["name"].strip(), t, float(a["x"]), float(a["y"])))
    before = _state(glyph)
    for n, *_ in points:
        _ensure_class(entry.font, n)
    try:
        glyph.anchorPoints = tuple(points)
    except Exception as err:  # noqa: BLE001 - FontForge refuses e.g. a type that doesn't fit the class
        glyph.anchorPoints = tuple(before["anchors"])
        raise EngineError(f"FontForge refused the anchors: {err}", "invalid_params") from err
    return _record(session, entry, name, before, "Anchors")
