from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from bilic_engine.commands import REGISTRY, Session
from bilic_engine.mcp import settings as settings_mod
from bilic_engine.mcp.http import McpHttpServer, server_for
from bilic_engine.mcp.protocol import McpServer

SRC = str(Path(__file__).resolve().parents[1] / "src")


@pytest.fixture
def session():
    s = Session()
    yield s
    server_for(s).stop()
    s.close_all()


@pytest.fixture
def events(session):
    seen = []
    session.subscribe(seen.append)
    return seen


@pytest.fixture
def state_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("BILIC_STATE_DIR", str(tmp_path / "state"))
    return tmp_path / "state"


class Client:
    """Minimal MCP client over the in-process server."""

    def __init__(self, server: McpServer):
        self.server = server
        self.client: dict = {}
        self.n = 0

    def request(self, method, params=None):
        self.n += 1
        return self.server.handle({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}}, self.client)

    def result(self, method, params=None):
        reply = self.request(method, params)
        assert "result" in reply, reply
        return reply["result"]

    def tool(self, name, /, **args):
        return self.result("tools/call", {"name": name, "arguments": args})

    def tool_json(self, name, /, **args):
        r = self.tool(name, **args)
        assert not r.get("isError"), r
        return json.loads(r["content"][0]["text"])


@pytest.fixture
def client(session):
    c = Client(McpServer(session))
    init = c.result("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                   "clientInfo": {"name": "pytest-client"}})
    assert init["protocolVersion"] == "2025-06-18"
    assert c.server.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}, c.client) is None
    return c


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_initialize_negotiates_version(session):
    c = Client(McpServer(session))
    r = c.result("initialize", {"protocolVersion": "1999-01-01", "clientInfo": {"name": "old"}})
    assert r["protocolVersion"] == "2025-11-25"
    assert r["serverInfo"]["name"] == "bilicfont-editor"
    assert {"tools", "resources", "prompts"} <= set(r["capabilities"])
    assert "skill://workflow" in r["instructions"]
    assert c.request("nope/nope")["error"]["code"] == -32601
    assert c.result("ping") == {}


def test_tools_mirror_the_command_registry(client):
    tools = {t["name"]: t for t in client.result("tools/list")["tools"]}
    exposed = {c.name.replace(".", "_") for c in REGISTRY.commands() if c.mcp}
    assert set(tools) == exposed
    assert {"font_new", "designkit_setSpec", "render_proof", "qa_report"} <= set(tools)
    assert not {"mcp_status", "mcp_configure", "engine_commands"} & set(tools)  # app-only
    assert "force" not in tools["font_close"]["inputSchema"]["properties"]
    assert tools["font_info"]["annotations"]["readOnlyHint"] is True
    assert tools["glyph_setOutline"]["annotations"]["readOnlyHint"] is False
    for t in tools.values():
        assert t["inputSchema"]["type"] == "object"


def test_tool_calls_share_the_apps_session_and_undo(session, client, events):
    fid = client.tool_json("font_new", familyName="Mcp")["id"]
    built = client.tool_json("designkit_start", fontId=fid)
    assert "n" in built["built"]
    changed = [e for e in events if e["type"] == "font.changed"]
    assert changed[-1]["origin"] == "mcp" and changed[-1]["client"] == "pytest-client"
    assert changed[-1]["history"]["undoLabel"].startswith("Start design")
    assert any(e["type"] == "mcp.activity" and e["tool"] == "designkit.start" and e["ok"] for e in events)
    # The app sees the same font and can undo what the AI did.
    assert session.call("font.info", {"fontId": fid})["familyName"] == "Mcp"
    session.call("font.undo", {"fontId": fid})
    assert session.call("designkit.get", {"fontId": fid})["enabled"] is False
    assert events[-1].get("origin") == "app"


def test_tool_errors_are_results(client):
    r = client.tool("glyph_get", fontId="nope", name="a")
    assert r["isError"] is True
    assert json.loads(r["content"][0]["text"])["code"] == "unknown_font"
    fid = client.tool_json("font_new")["id"]
    r = client.tool("font_close", fontId=fid, force=True)
    assert r["isError"] and "force" in r["content"][0]["text"]
    r = client.tool("font_new", unitsPerEm="big")
    assert r["isError"] and "invalid_params" in r["content"][0]["text"]
    assert client.request("tools/call", {"name": "mcp_status"})["error"]["code"] == -32602


def test_proof_comes_back_as_an_image(client):
    fid = client.tool_json("font_new")["id"]
    client.tool_json("designkit_start", fontId=fid)
    r = client.tool("render_proof", fontId=fid, strings=["HOHOH nonon"], width=600)
    kinds = [c["type"] for c in r["content"]]
    assert kinds == ["text", "image"]
    assert r["content"][1]["mimeType"] == "image/png"
    assert "png" not in json.loads(r["content"][0]["text"])


def test_resources(client):
    listed = {r["uri"]: r for r in client.result("resources/list")["resources"]}
    for skill in ("workflow", "type-fundamentals", "dsl-reference", "spacing-kerning", "qa-checklist", "critique-rubric"):
        assert f"skill://{skill}" in listed and listed[f"skill://{skill}"]["description"]
    text = client.result("resources/read", {"uri": "skill://workflow"})["contents"][0]["text"]
    assert text.startswith("# Working in BilicFont Editor")
    ref = json.loads(client.result("resources/read", {"uri": "bilic://designkit/reference"})["contents"][0]["text"])
    assert {p["name"] for p in ref["parts"]} >= {"stem", "bowl", "arch", "glyph"}
    assert "n_width" in ref["variables"]
    templates = client.result("resources/templates/list")["resourceTemplates"]
    assert {t["uriTemplate"] for t in templates} >= {"bilic://font/{fontId}/designkit"}
    fid = client.tool_json("font_new", familyName="Res")["id"]
    fonts = json.loads(client.result("resources/read", {"uri": "bilic://fonts"})["contents"][0]["text"])
    assert [f["familyName"] for f in fonts] == ["Res"]
    info = json.loads(client.result("resources/read", {"uri": f"bilic://font/{fid}/info"})["contents"][0]["text"])
    assert info["familyName"] == "Res"
    assert client.request("resources/read", {"uri": "bilic://font/nope/info"})["error"]["code"] == -32002
    assert client.request("resources/read", {"uri": "skill://nope"})["error"]["code"] == -32002


def test_prompts(client):
    names = {p["name"] for p in client.result("prompts/list")["prompts"]}
    assert names == {"design_new_font", "critique_glyphs", "space_font", "build_masters", "color_glyphs"}
    msg = client.result("prompts/get", {"name": "design_new_font", "arguments": {"brief": "a friendly sans for signage"}})
    text = msg["messages"][0]["content"]["text"]
    assert "a friendly sans for signage" in text and "skill://workflow" in text and "font_new" in text
    assert client.request("prompts/get", {"name": "critique_glyphs", "arguments": {}})["error"]["code"] == -32602


# -- HTTP -----------------------------------------------------------------------------------

def post(port, body, token=None, sid=None, host=None, origin=None):
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if sid:
        headers["Mcp-Session-Id"] = sid
    if host:
        headers["Host"] = host
    if origin:
        headers["Origin"] = origin
    req = urllib.request.Request(f"http://127.0.0.1:{port}/mcp", data=json.dumps(body).encode(), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
            return r.status, (json.loads(data) if data else None), r.headers
    except urllib.error.HTTPError as e:
        data = e.read()
        return e.code, (json.loads(data) if data else None), e.headers


def test_http_transport(session, events):
    srv = McpHttpServer(session)
    srv.start(0, "t" * 32)
    try:
        port = srv.port
        init = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": {"protocolVersion": "2025-06-18", "clientInfo": {"name": "http-client"}}}
        assert post(port, init)[0] == 401
        assert post(port, init, token="wrong" * 8)[0] == 401
        assert post(port, init, token="t" * 32, host="evil.example:80")[0] == 403
        assert post(port, init, token="t" * 32, origin="https://evil.example")[0] == 403
        status, reply, headers = post(port, init, token="t" * 32)
        assert status == 200 and reply["result"]["serverInfo"]["name"] == "bilicfont-editor"
        sid = headers["Mcp-Session-Id"]
        status, reply, _ = post(port, {"jsonrpc": "2.0", "method": "notifications/initialized"}, "t" * 32, sid)
        assert status == 202 and reply is None
        call = {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                "params": {"name": "font_new", "arguments": {"familyName": "Http"}}}
        status, reply, _ = post(port, call, "t" * 32, sid)
        assert status == 200 and not reply["result"].get("isError")
        opened = [e for e in events if e["type"] == "font.opened"][-1]
        assert opened["origin"] == "mcp" and opened["client"] == "http-client"
        assert post(port, call, "t" * 32, "stale-session")[0] == 404
        req = urllib.request.Request(f"http://127.0.0.1:{port}/mcp", headers={"Authorization": "Bearer " + "t" * 32})
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req, timeout=10)
        assert e.value.code == 405
    finally:
        srv.stop()
    assert not srv.running


def test_http_calls_are_serialized_with_the_app(session):
    """The app's RPC thread and HTTP threads may call at once; the session lock keeps FontForge single-threaded."""
    srv = McpHttpServer(session)
    srv.start(0, "s" * 32)
    fid = session.call("font.new", {"familyName": "Busy"})["id"]
    session.call("font.addGlyphs", {"fontId": fid, "unicodes": list(range(0x41, 0x5B))})
    errors = []

    def ai():
        for i in range(15):
            body = {"jsonrpc": "2.0", "id": i, "method": "tools/call",
                    "params": {"name": "glyph_setWidth", "arguments": {"fontId": fid, "name": "A", "width": 500 + i}}}
            status, reply, _ = post(srv.port, body, "s" * 32)
            if status != 200 or reply["result"].get("isError"):
                errors.append(reply)

    t = threading.Thread(target=ai)
    t.start()
    for i in range(15):
        session.call("glyph.setWidth", {"fontId": fid, "name": "B", "width": 600 + i})
    t.join(60)
    srv.stop()
    assert errors == []
    assert session.get(fid).font["A"].width == 514 and session.get(fid).font["B"].width == 614


def test_configure_command(session, state_dir):
    port = free_port()
    status = session.call("mcp.configure", {"enabled": True, "port": port})
    assert status["running"] and status["port"] == port and len(status["token"]) >= 16
    saved = json.loads((state_dir / "mcp.json").read_text())
    assert saved == {"enabled": True, "port": port, "token": status["token"]}
    assert status["stdio"]["args"] == ["-m", "bilic_engine", "mcp"]
    old = status["token"]
    status = session.call("mcp.newToken")
    assert status["token"] != old and status["running"]
    assert post(port, {"jsonrpc": "2.0", "id": 1, "method": "ping"}, old)[0] == 401
    assert post(port, {"jsonrpc": "2.0", "id": 1, "method": "ping"}, status["token"])[0] == 200
    status = session.call("mcp.configure", {"enabled": False})
    assert not status["running"] and settings_mod.load()["enabled"] is False


# -- stdio ----------------------------------------------------------------------------------

def run_stdio(args, messages, state):
    env = {**os.environ, "PYTHONPATH": SRC, "BILIC_STATE_DIR": str(state), "PYTHONIOENCODING": "utf-8"}
    lines = "".join(json.dumps(m) + "\n" for m in messages)
    p = subprocess.run([sys.executable, "-m", "bilic_engine", "mcp", *args], input=lines, capture_output=True,
                       text=True, encoding="utf-8", env=env, timeout=120)
    return [json.loads(line) for line in p.stdout.splitlines() if line.strip()], p


INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "clientInfo": {"name": "stdio-client"}}}


def test_stdio_standalone(tmp_path):
    replies, p = run_stdio(["--standalone"], [
        INIT,
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "font_new", "arguments": {}}},
        {"jsonrpc": "2.0", "id": 3, "method": "resources/read", "params": {"uri": "bilic://fonts"}},
    ], tmp_path)
    assert [r["id"] for r in replies] == [1, 2, 3], p.stderr
    assert len(json.loads(replies[2]["result"]["contents"][0]["text"])) == 1
    assert "standalone" in p.stderr


def test_stdio_connects_to_the_running_app(session, tmp_path, monkeypatch):
    """Claude Desktop's stdio process reaches the fonts open in the app window."""
    monkeypatch.setenv("BILIC_STATE_DIR", str(tmp_path))
    port = free_port()
    session.call("mcp.configure", {"enabled": True, "port": port})
    fid = session.call("font.new", {"familyName": "OpenInApp"})["id"]
    replies, p = run_stdio(["--connect"], [
        INIT,
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
         "params": {"name": "font_setInfo", "arguments": {"fontId": fid, "familyName": "Renamed by AI"}}},
    ], tmp_path)
    assert [r["id"] for r in replies] == [1, 2], p.stderr
    assert "connected to BilicFont Editor" in p.stderr
    assert session.call("font.info", {"fontId": fid})["familyName"] == "Renamed by AI"
    session.call("mcp.configure", {"enabled": False})
    _, p = run_stdio(["--connect"], [INIT], tmp_path)
    assert p.returncode == 1
