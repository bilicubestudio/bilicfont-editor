"""M17.4: Edit > Find / Replace shapes, and Element > Replace with reference. Each change is one undo step."""

from __future__ import annotations

from typing import Any

from ..model import OutlineError, _check_contour
from ..shapes import find_shape, replace_shape
from .glyph_commands import DEFAULT_LAYER, _snapshot, _write
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

DEFAULT_TOLERANCE = 1.0  # font units: a point may be this far from where the pattern puts it
MAX_TOLERANCE = 100.0


def _shape(contours: Any, what: str, allow_empty: bool = False) -> list[dict[str, Any]]:
    if not isinstance(contours, list) or (not contours and not allow_empty):
        raise EngineError(f"{what}: give the shape as a list of contours", "invalid_params")
    for k, c in enumerate(contours):
        try:
            _check_contour(k, c)
        except OutlineError as exc:
            raise EngineError(f"{what}: {exc}", "invalid_outline") from exc
    return contours


def _tolerance(value: Any) -> float:
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= MAX_TOLERANCE:
        raise EngineError(f"tolerance is a number of font units from 0 to {MAX_TOLERANCE:g}", "invalid_params")
    return max(float(value), 0.01)  # room for rounding


def _scope(entry: OpenFont, names: list | None) -> list[str]:
    if names is None:
        return [g.glyphname for g in entry.font.glyphs()]
    if not all(isinstance(n, str) for n in names):
        raise EngineError("names must be glyph names", "invalid_params")
    for n in names:
        if n not in entry.font:
            raise EngineError(f"glyph '{n}' not found", "unknown_glyph", {"glyph": n})
    return list(dict.fromkeys(names))


def _outline(entry: OpenFont, name: str) -> list[dict[str, Any]]:
    return _snapshot(entry.font[name], DEFAULT_LAYER)["contours"]


_SHAPE_PARAMS = dict(
    tolerance=Param(float, False, "font units a point may be off (default 1)"),
    flips=Param(bool, False, "also match the shape mirrored"),
    rotate=Param(bool, False, "also match the shape rotated"),
    scale=Param(bool, False, "also match the shape larger or smaller"),
    names=Param(list, False, "only these glyphs (default: every glyph)"),
)


@command("glyph.find", "Find shapes: the glyphs whose outline contains the given contours, anywhere in the glyph "
         "(optionally mirrored, rotated or scaled)", fontId=Param(str), contours=Param(list, True, "the shape to find"),
         **_SHAPE_PARAMS)
def glyph_find(session: Session, fontId: str, contours: list, tolerance: float = DEFAULT_TOLERANCE, flips: bool = False,
               rotate: bool = False, scale: bool = False, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    pattern = _shape(contours, "the shape to find")
    match = dict(tol=_tolerance(tolerance), flips=flips, rotate=rotate, scale=scale)
    hits = []
    for n in _scope(entry, names):
        count = len(find_shape(pattern, _outline(entry, n), **match))
        if count:
            hits.append({"glyph": n, "count": count})
    return {"glyphs": [h["glyph"] for h in hits], "matches": hits}


@command("glyph.replaceShapes", "Find and replace shapes: wherever a glyph's outline contains the given contours, put "
         "the replacement there instead (placed the way it sits relative to the shape found; an empty replacement "
         "deletes the shape). One undo step", mutates=True,
         fontId=Param(str), contours=Param(list, True, "the shape to find"),
         replacement=Param(list, True, "the shape to put in its place; [] to delete it"), **_SHAPE_PARAMS)
def glyph_replace_shapes(session: Session, fontId: str, contours: list, replacement: list,
                         tolerance: float = DEFAULT_TOLERANCE, flips: bool = False, rotate: bool = False,
                         scale: bool = False, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    pattern = _shape(contours, "the shape to find")
    dest = _shape(replacement, "the replacement", allow_empty=True)
    match = dict(tol=_tolerance(tolerance), flips=flips, rotate=rotate, scale=scale)
    before: dict[str, list] = {}
    after: dict[str, list] = {}
    total = 0
    for n in _scope(entry, names):
        old = _outline(entry, n)
        new, count = replace_shape(pattern, dest, old, **match)
        if count:
            before[n], after[n] = old, new
            total += count
    done = list(after)
    if not done:
        return {"glyphs": [], "replaced": 0, "history": entry.history()}

    def put(outlines: dict[str, list]):
        def run() -> None:
            for n, contours_ in outlines.items():
                if n in entry.font:
                    _write(session, entry, n, DEFAULT_LAYER, contours_)
        return run

    put(after)()
    label = f"Replace shape in {done[0]}" if len(done) == 1 else f"Replace shape in {len(done)} glyphs"
    entry.record(HistoryEntry(label, done, put(before), put(after)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=done)
    return {"glyphs": done, "replaced": total, "history": entry.history()}


def _parts(glyph) -> tuple[list[dict[str, Any]], tuple]:
    return _snapshot(glyph, DEFAULT_LAYER)["contours"], tuple((n, tuple(m)) for n, m, *_ in glyph.references)


@command("glyph.replaceWithReference", "Replace with reference: wherever another glyph holds an outline copy of one "
         "of these glyphs (the whole glyph, at any position), the copy becomes a component of it. The glyphs given "
         "are the originals; other contours of the glyphs changed stay. One undo step", mutates=True,
         fontId=Param(str), names=Param(list, False, "the original glyphs (default: every glyph)"),
         tolerance=Param(float, False, "font units a point may be off (default 1)"))
def glyph_replace_with_reference(session: Session, fontId: str, names: list | None = None,
                                 tolerance: float = DEFAULT_TOLERANCE) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    scope = set(_scope(entry, names))
    tol = _tolerance(tolerance)
    before = {g.glyphname: _parts(g) for g in font.glyphs()}
    font.selection.none()
    for g in font.glyphs():
        if g.glyphname in scope and before[g.glyphname][0]:
            font.selection.select(("more",), g.glyphname)
    font.replaceWithReference(tol)
    font.selection.none()
    changed = [n for n, parts in before.items() if n in font and _parts(font[n]) != parts]
    if not changed:
        return {"glyphs": [], "history": entry.history()}
    after = {n: _parts(font[n]) for n in changed}

    def put(states: dict[str, tuple]):
        def run() -> None:
            for n, (contours, refs) in states.items():
                if n in font:
                    _write(session, entry, n, DEFAULT_LAYER, contours)
                    font[n].references = tuple(reversed(refs))  # FontForge reverses what it is given
        return run

    label = f"Replace with reference in {changed[0]}" if len(changed) == 1 else f"Replace with reference in {len(changed)} glyphs"
    entry.record(HistoryEntry(label, changed, put({n: before[n] for n in changed}), put(after)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=changed)
    return {"glyphs": changed, "history": entry.history()}
