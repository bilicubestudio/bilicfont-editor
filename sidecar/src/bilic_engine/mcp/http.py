"""MCP Streamable HTTP transport on 127.0.0.1, run inside the app's engine.

AI clients that connect here work on the fonts open in the editor window, so
the user sees their changes live. Requests need the access token as a bearer
header; Host and Origin are checked so a web page cannot reach the server
through DNS rebinding. Responses are plain JSON (no server-sent events): the
server never starts requests of its own.
"""

from __future__ import annotations

import hmac
import json
import secrets
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlsplit

from ..commands import Session
from . import settings as settings_mod
from .protocol import INVALID_REQUEST, PARSE_ERROR, McpServer, _error

PATH = "/mcp"
MAX_BODY = 16 * 1024 * 1024
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # never share the port with another process


class McpHttpServer:
    def __init__(self, session: Session):
        self.session = session
        self.mcp = McpServer(session)
        self.port: int | None = None
        self.token = ""
        self.error: str | None = None
        self._httpd: _Server | None = None
        self._thread: threading.Thread | None = None
        self.clients: dict[str, dict[str, Any]] = {}  # Mcp-Session-Id -> client info

    @property
    def running(self) -> bool:
        return self._httpd is not None

    def start(self, port: int, token: str) -> None:
        self.stop()
        self.token, self.error = token, None
        try:
            httpd = _Server(("127.0.0.1", port), _handler_for(self))
        except OSError as exc:
            self.error = f"port {port} is not available ({exc.strerror or exc})"
            return
        self._httpd, self.port = httpd, httpd.server_address[1]
        self._thread = threading.Thread(target=httpd.serve_forever, name="mcp-http", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
        self._httpd = self._thread = None
        self.clients.clear()

    def authorized(self, header: str | None) -> bool:
        if not header or not header.startswith("Bearer ") or not self.token:
            return False
        return hmac.compare_digest(header[7:].strip().encode(), self.token.encode())


def _handler_for(server: McpHttpServer) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "BilicFontEditor"

        def log_message(self, fmt: str, *args: Any) -> None:  # keep stderr quiet
            pass

        def _reply(self, status: int, body: Any = None, headers: dict[str, str] | None = None) -> None:
            data = b"" if body is None else json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
            self.send_response(status)
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            if body is not None:
                self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _checked(self) -> bool:
            if urlsplit(self.path).path != PATH:
                self._reply(404, {"error": "not found"})
                return False
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower()
            if host not in LOCAL_HOSTS:
                self._reply(403, {"error": "forbidden host"})
                return False
            origin = self.headers.get("Origin")
            if origin and (urlsplit(origin).hostname or "").lower() not in {"127.0.0.1", "localhost", "::1"}:
                self._reply(403, {"error": "forbidden origin"})
                return False
            if not server.authorized(self.headers.get("Authorization")):
                self._reply(401, {"error": "a valid access token is required"}, {"WWW-Authenticate": "Bearer"})
                return False
            return True

        def do_POST(self) -> None:
            if not self._checked():
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            if not 0 < length <= MAX_BODY:
                self._reply(400, _error(None, INVALID_REQUEST, "missing or oversized body"))
                return
            try:
                message = json.loads(self.rfile.read(length).decode("utf-8"))
            except (UnicodeDecodeError, ValueError) as exc:
                self._reply(400, _error(None, PARSE_ERROR, f"parse error: {exc}"))
                return
            sid = self.headers.get("Mcp-Session-Id")
            headers: dict[str, str] = {}
            initializing = isinstance(message, dict) and message.get("method") == "initialize"
            if initializing:
                sid = secrets.token_urlsafe(16)
                server.clients[sid] = {}
                headers["Mcp-Session-Id"] = sid
            elif sid and sid not in server.clients:
                self._reply(404, _error(None, INVALID_REQUEST, "unknown session; initialize again"))
                return
            client = server.clients.get(sid, {}) if sid else {}
            reply = server.mcp.handle(message, client)
            if reply is None:
                self._reply(202, None, headers)
            else:
                self._reply(200, reply, headers)

        def do_GET(self) -> None:
            if self._checked():  # no server-initiated stream
                self._reply(405, {"error": "use POST"}, {"Allow": "POST, DELETE"})

        def do_DELETE(self) -> None:
            if self._checked():
                server.clients.pop(self.headers.get("Mcp-Session-Id") or "", None)
                self._reply(200, {})

    return Handler


# -- the app engine's server -------------------------------------------------------------

def server_for(session: Session) -> McpHttpServer:
    srv = getattr(session, "_mcp_http", None)
    if srv is None:
        srv = McpHttpServer(session)
        session._mcp_http = srv  # type: ignore[attr-defined]
    return srv


def apply_settings(session: Session, cfg: dict[str, Any]) -> McpHttpServer:
    srv = server_for(session)
    if cfg["enabled"]:
        srv.start(cfg["port"], cfg["token"])
    else:
        srv.stop()
    return srv


def autostart(session: Session) -> None:
    cfg = settings_mod.load()
    if cfg["enabled"] and cfg["token"]:
        srv = apply_settings(session, cfg)
        if srv.error:
            print(f"[mcp] {srv.error}", file=sys.stderr)


def shutdown(session: Session) -> None:
    srv = getattr(session, "_mcp_http", None)
    if srv is not None:
        srv.stop()
