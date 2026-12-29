"""Where the MCP connection settings live: enabled flag, port and access token.

The app's engine writes them; `bilic-engine mcp` (the stdio entry point that
Claude Desktop launches) reads them to reach the running app.
"""

from __future__ import annotations

import json
import os
import secrets
import sys
from pathlib import Path
from typing import Any

DEFAULT_PORT = 47811
FILE_NAME = "mcp.json"


def state_dir() -> Path:
    override = os.environ.get("BILIC_STATE_DIR")
    if override:
        return Path(override)
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
        return base / "BilicFont Editor"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "BilicFont Editor"
    return Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "bilicfont-editor"


def new_token() -> str:
    return secrets.token_urlsafe(24)


def load() -> dict[str, Any]:
    path = state_dir() / FILE_NAME
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    port = data.get("port")
    token = data.get("token")
    return {
        "enabled": bool(data.get("enabled", False)),
        "port": port if isinstance(port, int) and 1024 <= port <= 65535 else DEFAULT_PORT,
        "token": token if isinstance(token, str) and len(token) >= 16 else "",
    }


def save(settings: dict[str, Any]) -> None:
    folder = state_dir()
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / FILE_NAME
    tmp = path.with_suffix(".tmp")
    data = {k: settings[k] for k in ("enabled", "port", "token")}
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    if sys.platform != "win32":
        os.chmod(tmp, 0o600)  # the token lets local programs edit fonts
    os.replace(tmp, path)


def ensure_token(settings: dict[str, Any]) -> dict[str, Any]:
    if not settings["token"]:
        settings = {**settings, "token": new_token()}
        save(settings)
    return settings
