"""MCP over stdio: `bilic-engine mcp`, the command MCP clients such as Claude Desktop launch.

When BilicFont Editor is running with AI access turned on, messages are passed
to the app's HTTP endpoint, so the AI edits the fonts open in the window and
the user watches it happen. Otherwise the command runs its own engine.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any, TextIO

from . import settings as settings_mod
from .protocol import INTERNAL_ERROR, PARSE_ERROR, _error

TIMEOUT = 300


class Proxy:
    def __init__(self, port: int, token: str):
        self.url = f"http://127.0.0.1:{port}/mcp"
        self.token = token
        self.session_id: str | None = None
        self.version: str | None = None

    def post(self, message: Any, timeout: float = TIMEOUT) -> Any:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Authorization": f"Bearer {self.token}",
        }
        if self.session_id:
            headers["Mcp-Session-Id"] = self.session_id
        if self.version:
            headers["MCP-Protocol-Version"] = self.version
        body = json.dumps(message).encode("utf-8")
        req = urllib.request.Request(self.url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                sid = resp.headers.get("Mcp-Session-Id")
                if sid:
                    self.session_id = sid
                data = resp.read()
        except urllib.error.HTTPError as exc:
            data = exc.read()
            if not data:
                raise
        if not data:
            return None
        reply = json.loads(data)
        if isinstance(message, dict) and message.get("method") == "initialize" and isinstance(reply, dict):
            self.version = (reply.get("result") or {}).get("protocolVersion")
        return reply

    def reachable(self) -> bool:
        try:
            reply = self.post({"jsonrpc": "2.0", "id": "probe", "method": "ping"}, timeout=3)
        except (OSError, ValueError):
            return False
        return isinstance(reply, dict) and "result" in reply


def _write(writer: TextIO, message: Any) -> None:
    writer.write(json.dumps(message, ensure_ascii=False, separators=(",", ":")) + "\n")
    writer.flush()


def run_proxy(proxy: Proxy, reader: TextIO, writer: TextIO) -> None:
    for line in reader:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError as exc:
            _write(writer, _error(None, PARSE_ERROR, f"parse error: {exc}"))
            continue
        try:
            reply = proxy.post(message)
        except (OSError, ValueError) as exc:
            if isinstance(message, dict) and "id" in message and "method" in message:
                _write(writer, _error(message["id"], INTERNAL_ERROR,
                                      f"BilicFont Editor is not reachable ({exc}). Is the app open with AI access on?"))
            continue
        if reply is not None:
            _write(writer, reply)


def run_standalone(reader: TextIO, writer: TextIO) -> None:
    from ..commands import Session
    from .protocol import McpServer

    session = Session()
    server = McpServer(session)
    client: dict[str, Any] = {}
    try:
        for line in reader:
            line = line.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except ValueError as exc:
                _write(writer, _error(None, PARSE_ERROR, f"parse error: {exc}"))
                continue
            reply = server.handle(message, client)
            if reply is not None:
                _write(writer, reply)
    finally:
        session.close_all()


def serve(mode: str = "auto") -> int:
    # stdout belongs to the protocol; stray output from FontForge's C code goes to stderr.
    proto_fd = os.dup(1)
    os.dup2(2, 1)
    writer = os.fdopen(proto_fd, "w", encoding="utf-8", newline="\n")
    sys.stdout = sys.stderr
    reader = open(sys.stdin.fileno(), "r", encoding="utf-8", closefd=False)

    if mode != "standalone":
        cfg = settings_mod.load()
        proxy = Proxy(cfg["port"], cfg["token"]) if cfg["token"] else None
        if proxy and proxy.reachable():
            print(f"[mcp] connected to BilicFont Editor on port {cfg['port']}", file=sys.stderr)
            run_proxy(proxy, reader, writer)
            return 0
        if mode == "connect":
            print("[mcp] BilicFont Editor is not running with AI access on", file=sys.stderr)
            return 1
    print("[mcp] running a standalone engine", file=sys.stderr)
    run_standalone(reader, writer)
    return 0
