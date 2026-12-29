"""Where a font keeps its designkit state.

FontForge's `font.persistent` crashes the headless 20251009 build when set, so the
state is stored as JSON between markers in the font comment. It is saved in .sfd
and .ufo files and is not written into generated OpenType/TrueType fonts.
"""

from __future__ import annotations

import json
import re
from typing import Any

START, END = "<bilic-designkit>", "</bilic-designkit>"
_BLOCK = re.compile(re.escape(START) + r"(.*?)" + re.escape(END), re.S)
VERSION = 1


def load(font) -> dict[str, Any] | None:
    comment = font.comment or ""
    m = _BLOCK.search(comment)
    if not m:
        return None
    try:
        state = json.loads(m.group(1))
    except ValueError:
        return None
    return state if isinstance(state, dict) and state.get("version") == VERSION else None


def save(font, state: dict[str, Any] | None) -> None:
    comment = _BLOCK.sub("", font.comment or "").rstrip()
    if state is not None:
        blob = START + json.dumps(state, separators=(",", ":"), sort_keys=True) + END
        comment = f"{comment}\n{blob}" if comment else blob
    font.comment = comment


def new_state(spec: dict[str, Any], archetype: str) -> dict[str, Any]:
    return {"version": VERSION, "archetype": archetype, "spec": spec, "parts": {}, "recipes": {}, "locked": []}
