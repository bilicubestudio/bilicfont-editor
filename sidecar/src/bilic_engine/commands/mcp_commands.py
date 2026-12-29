"""App-only commands that control the MCP endpoint (never offered to MCP clients)."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from .registry import EngineError, Param, command
from .session import Session


def _stdio_command() -> dict[str, Any]:
    """How an MCP app starts the engine over stdio: the packaged executable, or Python on the source tree."""
    if getattr(sys, "frozen", False):
        return {"command": sys.executable, "args": ["mcp"], "env": {}}
    src = str(Path(__file__).resolve().parents[2])
    return {"command": sys.executable, "args": ["-m", "bilic_engine", "mcp"], "env": {"PYTHONPATH": src}}


def _status(session: Session) -> dict[str, Any]:
    from ..mcp import settings as settings_mod
    from ..mcp.http import server_for

    cfg = settings_mod.load()
    srv = server_for(session)
    port = srv.port if srv.running else cfg["port"]
    url = f"http://127.0.0.1:{port}/mcp"
    return {
        "enabled": cfg["enabled"],
        "running": srv.running,
        "error": srv.error,
        "port": port,
        "url": url,
        "token": cfg["token"],
        "stdio": _stdio_command(),
        "settingsFile": str(settings_mod.state_dir() / settings_mod.FILE_NAME),
    }


@command("mcp.status", "State of the MCP endpoint for AI apps: on/off, address, token, launch command", mcp=False)
def mcp_status(session: Session) -> dict[str, Any]:
    return _status(session)


@command(
    "mcp.configure", "Turn the MCP endpoint on or off, optionally on another port", mcp=False,
    enabled=Param(bool), port=Param(int, False, "1024-65535"),
)
def mcp_configure(session: Session, enabled: bool, port: int | None = None) -> dict[str, Any]:
    from ..mcp import settings as settings_mod
    from ..mcp.http import apply_settings

    cfg = settings_mod.load()
    if port is not None:
        if not 1024 <= port <= 65535:
            raise EngineError("port must be between 1024 and 65535", "invalid_params")
        cfg["port"] = port
    cfg["enabled"] = enabled
    cfg = settings_mod.ensure_token(cfg)
    settings_mod.save(cfg)
    apply_settings(session, cfg)
    status = _status(session)
    session.emit("mcp.status", running=status["running"])
    return status


@command("mcp.newToken", "Replace the access token; connected AI apps must use the new one", mcp=False)
def mcp_new_token(session: Session) -> dict[str, Any]:
    from ..mcp import settings as settings_mod
    from ..mcp.http import apply_settings

    cfg = {**settings_mod.load(), "token": settings_mod.new_token()}
    settings_mod.save(cfg)
    apply_settings(session, cfg)
    return _status(session)
