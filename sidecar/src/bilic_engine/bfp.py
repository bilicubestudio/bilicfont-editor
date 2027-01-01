"""The .bfp project file: one zip holding the font as FontForge source and the project's own settings.

Layout (format 1):
    bilicfont-project   marker, so a .bfp written by an unrelated program is refused rather than misread
    project.json        {"format": "bilicfont-project", "version": 1, "app": ..., "project": {...}}
    font.sfd            the font, everything the .sfd keeps (outlines, layers, background images, metrics keys, ...)

The font goes through a .sfd in a temporary folder both ways, so FontForge reads and writes the file as it always does.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import time
import zipfile
from typing import Any

FORMAT = "bilicfont-project"
VERSION = 1
MARKER = "bilicfont-project"
FONT = "font.sfd"
PROJECT = "project.json"


class BfpError(Exception):
    """A .bfp that can't be read: not a zip, not ours, from a newer app, or missing its font."""

    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


def is_bfp(path: str) -> bool:
    return path.lower().endswith(".bfp")


def write(font: Any, path: str, project: dict[str, Any], app_version: str) -> None:
    """Save the font and project settings to `path`. Written beside it first and moved into place, so a failed save
    never leaves half a file where the old one was."""
    folder = tempfile.mkdtemp(prefix="bfp-")
    part = f"{path}.part"
    try:
        sfd = os.path.join(folder, FONT)
        font.save(sfd)
        if "jstf" in project:  # justification settings go where FontForge reads them (see jstf.py)
            from . import jstf
            jstf.put(sfd, project["jstf"])
        meta = {"format": FORMAT, "version": VERSION, "app": app_version, "savedAt": round(time.time(), 3), "project": project}
        with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(zipfile.ZipInfo(MARKER), "")  # first and uncompressed, so the file says what it is up front
            z.writestr(PROJECT, json.dumps(meta, indent=2, ensure_ascii=False))
            z.write(sfd, FONT)
        os.replace(part, path)
    finally:
        if os.path.exists(part):
            os.remove(part)
        shutil.rmtree(folder, ignore_errors=True)


def read(path: str) -> tuple[str, dict[str, Any], str]:
    """Unpack `path`: the .sfd to open (in a temporary folder the caller removes), the project settings, and that folder."""
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise BfpError(f"{os.path.basename(path)} is not a BilicFont project", "not_bfp") from exc
    with z:
        names = set(z.namelist())
        if MARKER not in names or PROJECT not in names:
            raise BfpError(f"{os.path.basename(path)} is not a BilicFont project (another program's .bfp?)", "not_bfp")
        try:
            meta = json.loads(z.read(PROJECT).decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise BfpError("the project's settings are damaged", "bad_bfp") from exc
        if not isinstance(meta, dict) or meta.get("format") != FORMAT:
            raise BfpError(f"{os.path.basename(path)} is not a BilicFont project", "not_bfp")
        version = meta.get("version")
        if not isinstance(version, int) or version > VERSION:
            raise BfpError("this project was saved by a newer BilicFont Editor; update the app to open it", "newer_bfp")
        if FONT not in names:
            raise BfpError("the project has no font in it", "bad_bfp")
        folder = tempfile.mkdtemp(prefix="bfp-")
        sfd = os.path.join(folder, FONT)
        with z.open(FONT) as src, open(sfd, "wb") as dst:
            shutil.copyfileobj(src, dst)
    project = meta.get("project")
    return sfd, project if isinstance(project, dict) else {}, folder
