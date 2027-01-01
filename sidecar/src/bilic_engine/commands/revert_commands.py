"""M17.3: File > Revert to saved and Revert glyph, both one undo step."""

from __future__ import annotations

import os
import shutil
import tempfile
from typing import Any

from .. import bfp
from .glyph_commands import DEFAULT_LAYER, _layer_names, _snapshot, _write
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session, unique_glyph_names


def _saved_path(entry: OpenFont) -> str:
    path = entry.save_path or entry.source_path
    if not path:
        raise EngineError("the font has never been saved, so there is nothing to revert to", "not_saved")
    if not os.path.exists(path):
        raise EngineError(f"the saved file is gone: {path}", "not_found", {"path": path})
    return path


def _load_saved(session: Session, path: str) -> tuple[Any, dict[str, Any]]:
    """The font as it is on disk, as a font of its own. FontForge hands back the font it already has for a file it
    opened or saved, so the file is opened from a copy in a temporary folder."""
    with tempfile.TemporaryDirectory(prefix="bilic-revert-") as d:
        project: dict[str, Any] = {}
        try:
            if bfp.is_bfp(path):
                sfd, project, unpacked = bfp.read(path)
                try:
                    copy = os.path.join(d, "font.sfd")
                    shutil.copyfile(sfd, copy)
                finally:
                    shutil.rmtree(unpacked, ignore_errors=True)
            else:
                copy = os.path.join(d, "saved" + os.path.splitext(path)[1])
                if os.path.isdir(path):  # a .ufo
                    shutil.copytree(path, copy)
                else:
                    shutil.copyfile(path, copy)
            font = session.fontforge.open(copy)
        except bfp.BfpError as exc:
            raise EngineError(str(exc), exc.code, {"path": path}) from exc
        except OSError as exc:
            raise EngineError(f"could not read {path}: {exc}", "open_failed", {"path": path}) from exc
    unique_glyph_names(font)  # the same names the font got when it was opened
    return font, project


@command("font.revert", "Revert to saved: throw away every change since the font was last saved (or opened) and "
         "read it again from its file. One undo step, so Undo brings the changes back", mutates=True,
         fontId=Param(str))
def font_revert(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    path = _saved_path(entry)
    after, project = _load_saved(session, path)
    before, before_project = entry.font, entry.project

    def put(font, proj):
        def run() -> None:
            entry.font, entry.project = font, proj
        return run

    entry.record(HistoryEntry("Revert to saved", [], put(before, before_project), put(after, project), reload=True))
    put(after, project)()
    entry.dirty = False  # the font is what is on disk again; undo (the engine's undo step) marks it changed
    session.emit("font.changed", fontId=entry.id, dirty=False, glyphs=[], reload=True)
    return {"path": path, "history": entry.history()}


def _glyph_state(font, name: str, layers: list[str]) -> dict[str, Any]:
    g = font[name]
    return {
        "width": g.width,
        "vwidth": g.vwidth,
        "layers": [_snapshot(g, layer) for layer in layers if layer in _layer_names(font)],
        "refs": [(n, tuple(m)) for n, m, *_ in g.references],
        "anchors": [tuple(a) for a in g.anchorPoints],
        "comment": g.comment,
        "color": g.color,
        "glyphclass": g.glyphclass,
    }


def _apply_state(session: Session, entry: OpenFont, name: str, state: dict[str, Any]) -> None:
    font = entry.font
    for snap in state["layers"]:
        _write(session, entry, name, snap["layer"], snap["contours"])
    g = font[name]
    g.width = state["width"]
    g.vwidth = state["vwidth"]
    g.references = tuple(reversed([r for r in state["refs"] if r[0] in font]))  # FontForge reverses what it is given
    g.anchorPoints = tuple(state["anchors"])
    g.comment = state["comment"] or ""
    g.color = state["color"]
    g.glyphclass = state["glyphclass"]


@command("glyph.revert", "Revert glyph: put glyphs back as they are in the saved file (outlines on every layer, "
         "width, components, anchors, comment, colour mark). Glyphs the saved file does not have are left as they "
         "are and listed in skipped. One undo step", mutates=True,
         fontId=Param(str), names=Param(list, True, "glyph names"))
def glyph_revert(session: Session, fontId: str, names: list) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not names or not all(isinstance(n, str) for n in names):
        raise EngineError("names must be a list of glyph names", "invalid_params")
    for n in names:
        if n not in font:
            raise EngineError(f"glyph '{n}' not found", "unknown_glyph", {"glyph": n})
    path = _saved_path(entry)
    saved, _project = _load_saved(session, path)
    try:
        layers = [layer for layer in _layer_names(font)]
        done = [n for n in dict.fromkeys(names) if n in saved]
        skipped = [n for n in dict.fromkeys(names) if n not in saved]
        after = {n: _glyph_state(saved, n, layers) for n in done}
    finally:
        session.close_font(saved)
    if not done:
        raise EngineError("the saved file has none of these glyphs", "not_in_saved", {"skipped": skipped})
    before = {n: _glyph_state(font, n, layers) for n in done}

    def put(states: dict[str, dict[str, Any]]):
        def run() -> None:
            for n, state in states.items():
                if n in font:
                    _apply_state(session, entry, n, state)
        return run

    put(after)()
    label = f"Revert {done[0]}" if len(done) == 1 else f"Revert {len(done)} glyphs"
    entry.record(HistoryEntry(label, done, put(before), put(after)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=done)
    return {"reverted": done, "skipped": skipped, "history": entry.history(), "layer": DEFAULT_LAYER}
