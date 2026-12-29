"""End-to-end test of `python -m bilic_engine serve` over real pipes."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

SIDECAR_SRC = Path(__file__).resolve().parents[1] / "src"


class Client:
    def __init__(self):
        env = dict(os.environ, PYTHONPATH=str(SIDECAR_SRC))
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "bilic_engine", "serve"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8", env=env,
        )
        self.next_id = 0
        self.events: list[dict] = []
        first = self._read()
        assert first == {"jsonrpc": "2.0", "method": "event", "params": {"type": "engine.ready"}}

    def _read(self) -> dict:
        line = self.proc.stdout.readline()
        assert line, f"server closed stdout; stderr: {self.proc.stderr.read()}"
        return json.loads(line)  # every stdout line must be valid JSON

    def send_raw(self, text: str) -> None:
        self.proc.stdin.write(text + "\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict | None = None) -> dict:
        self.next_id += 1
        msg = {"jsonrpc": "2.0", "id": self.next_id, "method": method}
        if params is not None:
            msg["params"] = params
        self.send_raw(json.dumps(msg))
        return self.wait_for(self.next_id)

    def wait_for(self, msg_id) -> dict:
        while True:
            msg = self._read()
            if msg.get("method") == "event":
                self.events.append(msg["params"])
            elif msg.get("id") == msg_id:
                return msg

    def close(self) -> int:
        resp = self.request("engine.shutdown")
        assert resp["result"] == {"ok": True}
        return self.proc.wait(timeout=20)


@pytest.fixture
def client():
    c = Client()
    yield c
    if c.proc.poll() is None:
        c.proc.kill()


def test_info_and_open(client, test_font_path):
    info = client.request("engine.info")["result"]
    assert info["fontforgeVersion"] and "font.open" in info["commands"]

    opened = client.request("font.open", {"path": str(test_font_path)})["result"]
    assert opened["id"] == "f1"
    assert {"type": "font.opened", "origin": "app", "fontId": "f1"} in client.events

    glyphs = client.request("font.glyphs", {"fontId": "f1"})["result"]["glyphs"]
    assert {g["name"] for g in glyphs} >= {"H", "o"}
    assert client.close() == 0


def test_errors(client, test_font_path):
    resp = client.request("nope.method")
    assert resp["error"]["code"] == -32601

    resp = client.request("font.open", {})
    assert resp["error"]["code"] == -32602

    resp = client.request("font.open", {"path": "Z:/definitely/missing.otf"})
    assert resp["error"]["code"] == -32000 and resp["error"]["data"]["code"] == "not_found"

    client.send_raw("{not json")
    assert client.wait_for(None)["error"]["code"] == -32700

    # The server keeps working after errors.
    assert client.request("font.list")["result"] == []
    assert client.close() == 0
