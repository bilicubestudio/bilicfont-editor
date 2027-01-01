"""JSON-RPC 2.0 server over stdio, one JSON message per line.

    -> {"jsonrpc": "2.0", "id": 1, "method": "font.open", "params": {"path": "..."}}
    <- {"jsonrpc": "2.0", "id": 1, "result": {...}}
    <- {"jsonrpc": "2.0", "method": "event", "params": {"type": "font.opened", "fontId": "f1"}}

Errors use the standard codes; engine errors carry their own code string in
error.data.code so the UI can react ("unsaved_changes", "needs_path", ...).

stdout belongs to the protocol. FontForge's C code may print to stdout, so the
real stdout is duplicated for protocol use and file descriptor 1 is pointed at
stderr before anything else runs.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import traceback
from typing import Any, TextIO

from .commands import EngineError, Session

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603
ENGINE_ERROR = -32000

_CODE_FOR = {"method_not_found": METHOD_NOT_FOUND, "invalid_params": INVALID_PARAMS}


class StdioServer:
    def __init__(self, session: Session, reader: TextIO, writer: TextIO):
        self.session = session
        self.reader = reader
        self.writer = writer
        self._lock = threading.Lock()
        session.subscribe(self._on_event)

    def _send(self, message: dict[str, Any]) -> None:
        line = json.dumps(message, ensure_ascii=False, separators=(",", ":"))
        with self._lock:
            self.writer.write(line + "\n")
            self.writer.flush()

    def _on_event(self, event: dict[str, Any]) -> None:
        self._send({"jsonrpc": "2.0", "method": "event", "params": event})

    def _error(self, msg_id, code: int, message: str, data: dict | None = None) -> None:
        err: dict[str, Any] = {"code": code, "message": message}
        if data:
            err["data"] = data
        self._send({"jsonrpc": "2.0", "id": msg_id, "error": err})

    def handle_line(self, line: str) -> bool:
        """Handle one message. Returns False when the server should stop."""
        line = line.strip()
        if not line:
            return True
        try:
            msg = json.loads(line)
        except json.JSONDecodeError as exc:
            self._error(None, PARSE_ERROR, f"parse error: {exc}")
            return True
        if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
            self._error(msg.get("id") if isinstance(msg, dict) else None, INVALID_REQUEST, "invalid request")
            return True

        msg_id = msg.get("id")
        method = msg["method"]
        is_notification = "id" not in msg

        if method == "engine.shutdown":
            if not is_notification:
                self._send({"jsonrpc": "2.0", "id": msg_id, "result": {"ok": True}})
            return False

        try:
            result = self.session.call(method, msg.get("params"))
        except EngineError as exc:
            if not is_notification:
                self._error(msg_id, _CODE_FOR.get(exc.code, ENGINE_ERROR), str(exc), {"code": exc.code, **exc.data})
        except Exception as exc:  # unexpected: report, keep serving
            traceback.print_exc(file=sys.stderr)
            if not is_notification:
                self._error(msg_id, INTERNAL_ERROR, f"internal error: {exc}", {"code": "internal_error"})
        else:
            if not is_notification:
                self._send({"jsonrpc": "2.0", "id": msg_id, "result": result})
        return True

    def serve_forever(self) -> None:
        self._send({"jsonrpc": "2.0", "method": "event", "params": {"type": "engine.ready"}})
        from .mcp.http import autostart, shutdown

        autostart(self.session)  # AI access, if the user turned it on
        try:
            # BILIC_RPC_TRACE=<file> records every request, to replay a crash outside the app.
            trace_path = os.environ.get("BILIC_RPC_TRACE")
            trace = open(trace_path, "a", encoding="utf-8") if trace_path else None
            for line in self.reader:
                if trace:
                    trace.write(line if line.endswith("\n") else line + "\n")
                    trace.flush()
                if not self.handle_line(line):
                    break
        finally:
            shutdown(self.session)
            self.session.close_all()


def serve_stdio() -> int:
    # Keep the real stdout for the protocol and send stray C-level output to stderr.
    proto_fd = os.dup(1)
    os.dup2(2, 1)
    writer = os.fdopen(proto_fd, "w", encoding="utf-8", newline="\n")
    sys.stdout = sys.stderr
    reader = open(sys.stdin.fileno(), "r", encoding="utf-8", closefd=False)
    StdioServer(Session(), reader, writer).serve_forever()
    return 0
