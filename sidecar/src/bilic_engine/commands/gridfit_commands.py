"""Grid fit preview, hinted widths and stem / blue value histograms (M20.3).

The font is generated to a temporary file (TrueType for quadratic outlines, so its instructions run; OpenType CFF
otherwise, so its PostScript hints do) and read back with FreeType, which grid-fits each glyph the way a screen at
that size would. The file is kept until the font next changes.

The histograms count what the font's hints say: the widths of horizontal or vertical stems, or the heights where
glyphs start and end (where blue zones belong). Glyphs without hints are hinted on a scratch basis for the count and
left as they were.
"""

from __future__ import annotations

import atexit
import os
import tempfile
from collections import Counter
from typing import Any

from .. import raster
from .glyph_commands import _glyph
from .hint_commands import _hint_state, _put_states, _quadratic
from .registry import EngineError, Param, command
from .session import OpenFont, Session

MAX_GLYPHS = 64
PPEM = (4, 200)
WIDTH_SIZES = list(range(9, 49))

_files: dict[str, tuple[tuple, str]] = {}  # font id -> (what the font was when generated, file path)


@atexit.register
def _remove_files() -> None:
    for _, path in _files.values():
        try:
            os.remove(path)
        except OSError:
            pass


def _stamp(entry: OpenFont) -> tuple:
    return (id(entry.font), len(entry.undo_stack), id(entry.undo_stack[-1]) if entry.undo_stack else 0,
            len(entry.redo_stack), entry.dirty)


def _generated(entry: OpenFont) -> str:
    stamp = _stamp(entry)
    held = _files.get(entry.id)
    if held and held[0] == stamp and os.path.isfile(held[1]):
        return held[1]
    if held and os.path.isfile(held[1]):
        os.remove(held[1])
    fd, path = tempfile.mkstemp(prefix="bilic-gridfit-", suffix=".ttf" if _quadratic(entry) else ".otf")
    os.close(fd)
    try:
        entry.font.generate(path)
    except OSError as exc:
        raise EngineError(f"the font could not be generated for the preview: {exc}", "export_failed") from exc
    _files[entry.id] = (stamp, path)
    return path


def _names(entry: OpenFont, names: list | None) -> list[str]:
    if not names:
        raise EngineError("give the glyphs to show", "invalid_params")
    if len(names) > MAX_GLYPHS:
        raise EngineError(f"at most {MAX_GLYPHS} glyphs at a time", "invalid_params")
    for n in names:
        _glyph(entry, n)
    return list(names)


def _face(entry: OpenFont) -> raster.Face:
    try:
        return raster.Face(_generated(entry))
    except OSError as exc:
        raise EngineError(str(exc), "no_rasterizer") from exc


@command(
    "hints.gridFit",
    "Grid fit preview: each glyph as a screen shows it at ppem pixels per em, with its hints applied. mode mono (full "
    "hinting, black and white; the default), gray (light hinting, greyscale) or none (no hinting). Returns each "
    "glyph's bitmap (rows of hex bytes, top down, placed by left and top), its outline after grid fitting (pixels) and "
    "its advance rounded by the hints against the unhinted one",
    fontId=Param(str), names=Param(list), ppem=Param(int), mode=Param(str, False, "mono (default), gray or none"),
)
def grid_fit(session: Session, fontId: str, names: list, ppem: int, mode: str = "mono") -> dict[str, Any]:
    entry = session.get(fontId)
    names = _names(entry, names)
    if not PPEM[0] <= ppem <= PPEM[1]:
        raise EngineError(f"ppem is from {PPEM[0]} to {PPEM[1]}", "invalid_params")
    if mode not in raster.MODES:
        raise EngineError(f"mode is one of {', '.join(raster.MODES)}", "invalid_params")
    out = []
    with _face(entry) as face:
        for n in names:
            index = face.index(n)
            if not index and n != ".notdef":
                out.append({"name": n, "missing": True})
                continue
            out.append({"name": n, **face.render(index, ppem, mode)})
        upem = face.upem
    return {"ppem": ppem, "mode": mode, "unitsPerEm": upem, "hinting": "truetype" if _quadratic(entry) else "postscript",
            "glyphs": out}


@command(
    "hints.hintedWidths",
    "Render metrics with hinting: each glyph's advance width in whole pixels at each size (default 9 to 48 pixels "
    "per em) as the hints round it, against the unhinted width, so widths the hints push too far show",
    fontId=Param(str), names=Param(list), sizes=Param(list, False, "pixels per em; default 9 to 48"),
    mode=Param(str, False, "mono (default) or gray"),
)
def hinted_widths(session: Session, fontId: str, names: list, sizes: list | None = None,
                  mode: str = "mono") -> dict[str, Any]:
    entry = session.get(fontId)
    names = _names(entry, names)
    sizes = sizes or WIDTH_SIZES
    if len(sizes) > 100 or any(isinstance(s, bool) or not isinstance(s, int) or not PPEM[0] <= s <= PPEM[1]
                               for s in sizes):
        raise EngineError(f"sizes are up to 100 whole numbers from {PPEM[0]} to {PPEM[1]}", "invalid_params")
    if mode not in ("mono", "gray"):
        raise EngineError("mode is mono or gray", "invalid_params")
    rows = []
    with _face(entry) as face:
        for n in names:
            index = face.index(n)
            widths = []
            for s in sizes:
                r = face.render(index, s, mode)
                widths.append({"ppem": s, "hinted": r["advance"], "unhinted": r["linearAdvance"]})
            rows.append({"name": n, "widths": widths})
    return {"sizes": list(sizes), "mode": mode, "glyphs": rows}


HISTOGRAMS = ("hstem", "vstem", "blues")


@command(
    "hints.histogram",
    "Histogram of the font's stems or heights, to choose the Private dictionary values from: hstem counts the widths "
    "of horizontal stems (StdHW, StemSnapH), vstem of vertical stems (StdVW, StemSnapV), blues the heights where "
    "glyphs begin and end (BlueValues, OtherBlues). Glyphs without hints are hinted for the count only",
    fontId=Param(str), kind=Param(str), names=Param(list, False, "glyph names; default every glyph with an outline"),
)
def histogram(session: Session, fontId: str, kind: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    if kind not in HISTOGRAMS:
        raise EngineError(f"kind is one of {', '.join(HISTOGRAMS)}", "invalid_params")
    font = entry.font
    if names:
        for n in names:
            _glyph(entry, n)
        glyphs = [font[n] for n in names]
    else:
        glyphs = [g for g in font.glyphs() if len(g.foreground)]
    glyphs = [g for g in glyphs if len(g.foreground)]
    counts: Counter = Counter()
    if kind == "blues":
        for g in glyphs:
            _, ymin, _, ymax = g.boundingBox()
            counts[round(ymin)] += 1
            counts[round(ymax)] += 1
        return _result(kind, counts, len(glyphs), 0)
    bare = [g for g in glyphs if not (g.hhints or g.vhints)]
    saved = {g.glyphname: _hint_state(g) for g in bare}
    try:
        for g in bare:
            g.autoHint()
        for g in glyphs:
            for _, width in (g.hhints if kind == "hstem" else g.vhints):
                if width > 0:  # ghost hints (-20, -21) are edges, not stems
                    counts[round(width)] += 1
    finally:
        _put_states(entry, saved)()
    return _result(kind, counts, len(glyphs), len(bare))


def _result(kind: str, counts: Counter, glyphs: int, hinted_for_count: int) -> dict[str, Any]:
    values = sorted(counts.items())
    return {"kind": kind, "glyphs": glyphs, "hintedForCount": hinted_for_count,
            "values": [[v, c] for v, c in values], "most": counts.most_common(1)[0][0] if counts else None}
