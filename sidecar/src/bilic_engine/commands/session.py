"""Engine session: the open fonts and the event bus.

The session is the single source of truth. Whoever changes a font (UI, MCP, AI)
goes through a command, and the command emits an event every listener receives.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field
from typing import Any, Callable

from ..ffloader import load_fontforge
from .registry import EngineError

Listener = Callable[[dict[str, Any]], None]


@dataclass
class OpenFont:
    id: str
    font: Any  # fontforge.font
    source_path: str | None  # file it was opened from
    save_path: str | None  # .sfd it is saved to (None until saved once)
    dirty: bool = False


@dataclass
class Session:
    fonts: dict[str, OpenFont] = field(default_factory=dict)
    _listeners: list[Listener] = field(default_factory=list)
    _ids: itertools.count = field(default_factory=lambda: itertools.count(1))

    @property
    def fontforge(self):
        return load_fontforge()

    # -- events ---------------------------------------------------------------
    def subscribe(self, listener: Listener) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    def emit(self, event_type: str, **payload: Any) -> None:
        event = {"type": event_type, **payload}
        for listener in list(self._listeners):
            listener(event)

    # -- fonts ----------------------------------------------------------------
    def add_font(self, font, source_path: str | None, save_path: str | None) -> OpenFont:
        entry = OpenFont(f"f{next(self._ids)}", font, source_path, save_path)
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

    def close_all(self) -> None:
        for entry in list(self.fonts.values()):
            entry.font.close()
        self.fonts.clear()
