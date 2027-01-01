"""Autosave and recovery: copies of unsaved fonts in a folder the app chooses (its data folder), never over the
user's own files. The app saves a copy every few minutes and offers the copies again after a crash."""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

from .font_commands import _summary
from ..model import save_copy
from .registry import EngineError, Param, command
from .session import Session

_KEY = re.compile(r"^[A-Za-z0-9_-]{1,80}$")


def _files(folder: str, key: str) -> tuple[str, str]:
    if not _KEY.match(key):
        raise EngineError("recovery key may only use letters, digits, - and _", "invalid_params", {"key": key})
    return os.path.join(folder, f"{key}.sfd"), os.path.join(folder, f"{key}.json")


@command(
    "recovery.save", "Save a recovery copy of an open font (never touches the font's own file)", mcp=False,
    fontId=Param(str), folder=Param(str, True, "absolute folder for recovery copies"),
    key=Param(str, True, "name of the copy: letters, digits, - and _"),
)
def recovery_save(session: Session, fontId: str, folder: str, key: str) -> dict[str, Any]:
    entry = session.get(fontId)
    sfd, meta = _files(folder, key)
    os.makedirs(folder, exist_ok=True)
    # Write beside the final name first, so a crash mid-write leaves the last good copy in place.
    tmp = os.path.join(folder, f"{key}.part.sfd")
    try:
        save_copy(entry.font, tmp)  # a copy, not a save: the glyphs stay marked as changed
        if "jstf" in entry.project:  # justification set here lives in the .sfd (see jstf.py)
            from .. import jstf
            jstf.put(tmp, entry.project["jstf"])
        os.replace(tmp, sfd)
        stray = tmp + "~"
        if os.path.exists(stray):
            os.remove(stray)
    except OSError as exc:
        raise EngineError(f"could not write the recovery copy: {exc}", "save_failed", {"path": sfd}) from exc
    saved_at = time.time()
    info = {
        "key": key,
        "familyName": entry.font.familyname,
        "glyphCount": sum(1 for _ in entry.font.glyphs()),
        "savePath": entry.save_path,
        "sourcePath": entry.source_path,
        "savedAt": saved_at,
    }
    with open(meta + ".part", "w", encoding="utf-8") as fh:
        json.dump(info, fh)
    os.replace(meta + ".part", meta)
    return {"key": key, "savedAt": saved_at}


@command("recovery.list", "List the recovery copies in a folder, newest first", mcp=False, folder=Param(str))
def recovery_list(session: Session, folder: str) -> list[dict[str, Any]]:
    if not os.path.isdir(folder):
        return []
    out = []
    for name in os.listdir(folder):
        if not name.endswith(".json"):
            continue
        key = name[:-5]
        if not _KEY.match(key) or not os.path.exists(os.path.join(folder, f"{key}.sfd")):
            continue
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as fh:
                info = json.load(fh)
        except (OSError, ValueError):
            continue
        out.append({**info, "key": key})
    return sorted(out, key=lambda i: -float(i.get("savedAt") or 0))


@command("recovery.discard", "Delete a recovery copy", mcp=False, folder=Param(str), key=Param(str))
def recovery_discard(session: Session, folder: str, key: str) -> dict[str, Any]:
    removed = False
    for path in _files(folder, key):
        for p in (path, path + "~"):
            if os.path.exists(p):
                os.remove(p)
                removed = True
    return {"key": key, "removed": removed}


@command(
    "recovery.open", "Open a recovery copy as an unsaved font that saves back to its original file", mcp=False,
    folder=Param(str), key=Param(str),
)
def recovery_open(session: Session, folder: str, key: str) -> dict[str, Any]:
    sfd, meta = _files(folder, key)
    if not os.path.exists(sfd):
        raise EngineError("that recovery copy is gone", "not_found", {"key": key})
    info: dict[str, Any] = {}
    try:
        with open(meta, encoding="utf-8") as fh:
            info = json.load(fh)
    except (OSError, ValueError):
        pass
    try:
        font = session.fontforge.open(sfd)
    except OSError as exc:
        raise EngineError(f"could not open the recovery copy: {exc}", "open_failed", {"key": key}) from exc
    for existing in session.fonts.values():
        if existing.font is font:
            return {**_summary(existing), "alreadyOpen": True}
    save_path = info.get("savePath")
    entry = session.add_font(font, info.get("sourcePath"), save_path if isinstance(save_path, str) else None)
    # It holds changes that were never saved, so it starts unsaved.
    entry.dirty = True
    session.emit("font.opened", fontId=entry.id)
    return _summary(entry)
