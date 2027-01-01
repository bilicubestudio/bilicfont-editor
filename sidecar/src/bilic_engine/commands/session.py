"""Engine session: the open fonts and the event bus.

The session is the single source of truth. Whoever changes a font (UI, MCP, AI)
goes through a command, and the command emits an event every listener receives.
"""

from __future__ import annotations

import itertools
import threading
from dataclasses import dataclass, field
from typing import Any, Callable

from ..ffloader import load_fontforge
from .registry import EngineError

Listener = Callable[[dict[str, Any]], None]


HISTORY_LIMIT = 500


@dataclass
class HistoryEntry:
    """One undoable change. `undo` and `redo` restore the font to the state before or after it."""

    label: str
    glyphs: list[str]
    undo: Callable[[], None]
    redo: Callable[[], None]
    reload: bool = False  # the step changes which glyphs the font has: the app reloads its glyph list


def unique_glyph_names(font) -> list[dict[str, Any]]:
    """Give every glyph its own name. Returns what was renamed, as {"from", "to", "gid"}.

    FontForge lets a font hold two glyphs with the same name (Windows Arial does, for two Arabic ligatures), but
    font[name] only ever finds the first, and every command, the selection, undo and the glyph grid go by name. So the
    later ones get a free "<name>.2", "<name>.3", ... FontForge's rename keeps their lookups; exports carry the new names."""
    names = [g.glyphname for g in font.glyphs()]
    if len(set(names)) == len(names):
        return []
    taken = set(names)
    seen: set[str] = set()
    renamed = []
    for glyph in font.glyphs():
        name = glyph.glyphname
        if name not in seen:
            seen.add(name)
            continue
        n = 2
        while f"{name}.{n}" in taken:
            n += 1
        new = f"{name}.{n}"
        glyph.glyphname = new
        taken.add(new)
        seen.add(new)
        renamed.append({"from": name, "to": new, "gid": glyph.originalgid})
    return renamed


@dataclass
class OpenFont:
    id: str
    font: Any  # fontforge.font
    source_path: str | None  # file it was opened from
    save_path: str | None  # .sfd or .bfp it is saved to (None until saved once)
    dirty: bool = False
    project: dict[str, Any] = field(default_factory=dict)  # a .bfp project's own settings, kept across saves
    renamed_glyphs: list[dict[str, Any]] = field(default_factory=list)  # duplicate names made unique on open
    undo_stack: list[HistoryEntry] = field(default_factory=list)
    redo_stack: list[HistoryEntry] = field(default_factory=list)

    def record(self, entry: HistoryEntry) -> None:
        self.undo_stack.append(entry)
        del self.undo_stack[:-HISTORY_LIMIT]
        self.redo_stack.clear()

    def history(self) -> dict[str, Any]:
        return {
            "canUndo": bool(self.undo_stack),
            "canRedo": bool(self.redo_stack),
            "undoLabel": self.undo_stack[-1].label if self.undo_stack else None,
            "redoLabel": self.redo_stack[-1].label if self.redo_stack else None,
        }


@dataclass
class Session:
    fonts: dict[str, OpenFont] = field(default_factory=dict)
    _listeners: list[Listener] = field(default_factory=list)
    _ids: itertools.count = field(default_factory=lambda: itertools.count(1))
    # FontForge is not thread-safe: the app's RPC loop and the MCP server take turns through call().
    lock: threading.RLock = field(default_factory=threading.RLock)
    # Who is running the current command ("app", or "mcp" plus the client's name); events carry it.
    origin: dict[str, Any] = field(default_factory=lambda: {"origin": "app"})

    @property
    def fontforge(self):
        return load_fontforge()

    # -- events ---------------------------------------------------------------
    def subscribe(self, listener: Listener) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    def call(self, name: str, params: dict[str, Any] | None = None, origin: dict[str, Any] | None = None) -> Any:
        """Run a command for a caller, one at a time, tagging its events with the caller."""
        from .registry import REGISTRY

        with self.lock:
            previous, self.origin = self.origin, origin or {"origin": "app"}
            try:
                return REGISTRY.call(self, name, params)
            finally:
                self.origin = previous

    def emit(self, event_type: str, **payload: Any) -> None:
        event = {"type": event_type, **self.origin, **payload}
        entry = self.fonts.get(payload.get("fontId", ""))
        if entry is not None and event_type == "font.changed":
            event["history"] = entry.history()
        for listener in list(self._listeners):
            listener(event)

    # -- fonts ----------------------------------------------------------------
    def add_font(self, font, source_path: str | None, save_path: str | None) -> OpenFont:
        entry = OpenFont(f"f{next(self._ids)}", font, source_path, save_path)
        entry.renamed_glyphs = unique_glyph_names(font)
        self.fonts[entry.id] = entry
        return entry

    def get(self, font_id: str) -> OpenFont:
        try:
            return self.fonts[font_id]
        except KeyError:
            raise EngineError(f"no open font with id '{font_id}'", "unknown_font") from None

    def glyph(self, font_id: str, name: str):
        font = self.get(font_id).font
        if name not in font:
            raise EngineError(f"glyph '{name}' not found", "unknown_glyph", {"glyph": name})
        return font[name]

    def close_font(self, font) -> None:
        """Close a FontForge font safely.

        FontForge remembers the font opened last, and some of its calls read it (naming, for one). Closing that font
        leaves the pointer on freed memory and the engine crashes later, at random. So a fresh guard font is opened
        after every close: it is always newer than any closed font, and the guard it replaces is closed as an older
        font, which is safe."""
        font.close()
        old = getattr(self, "_guard", None)
        self._guard = self.fontforge.font()
        if old is not None:
            old.close()

    def close_all(self) -> None:
        closed: list[Any] = []
        for entry in list(self.fonts.values()):
            if not any(entry.font is f for f in closed):
                entry.font.close()
                closed.append(entry.font)
        self.fonts.clear()
