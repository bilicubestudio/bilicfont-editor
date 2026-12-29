"""M6: the AI designer's loop, driven by a scripted model (no network, no key, no SDK needed)."""

from __future__ import annotations

import json

import pytest

from bilic_engine.agent.llm import LlmError, ScriptedLlm
from bilic_engine.agent.runner import manager_for
from bilic_engine.commands import EngineError, Session
from bilic_engine.designkit import store
from bilic_engine.mcp.protocol import McpServer


def tool(id_: str, tool_name: str, /, **args) -> dict:
    return {"type": "tool_use", "id": id_, "name": tool_name, "input": args}


def text(t: str) -> dict:
    return {"type": "text", "text": t}


def turn(*blocks, stop: str | None = None) -> dict:
    uses = any(b["type"] == "tool_use" for b in blocks)
    return {"content": list(blocks), "stop_reason": stop or ("tool_use" if uses else "end_turn")}


VERDICT = json.dumps({"verdict": "pass", "score": 99.5, "issues": [], "praise": "Even colour."})


@pytest.fixture
def session():
    s = Session()
    yield s
    s.close_all()


@pytest.fixture
def events(session):
    seen: list[dict] = []
    session.subscribe(seen.append)
    return seen


def start(session, script: dict) -> tuple[str, object, ScriptedLlm]:
    fid = session.call("font.new", {"familyName": "Agent Test"})["id"]
    llm = ScriptedLlm(script)
    manager = manager_for(session)
    manager.llm_factory = lambda: llm
    return fid, manager, llm


def spec_stage_script() -> dict:
    return {
        "orchestrator": [
            turn(text("A geometric sans it is. Starting the spec."), tool("o1", "set_stage", stage="spec"),
                 tool("o2", "delegate_design", task="Start a geometric-sans spec; stems 96.")),
            turn(tool("o3", "delegate_critique", focus="H O n o weight and overshoot", glyphs=["H", "O", "n", "o"])),
            turn(tool("o4", "request_approval", summary="The **spec** is in place: stems 96.")),
            turn(text("Approved. Next come the control glyphs.")),
        ],
        "designer": [
            turn(tool("d1", "designkit_start", archetype="geometric-sans")),
            turn(tool("d2", "designkit_setSpec", change={"stems": {"vertical": 96}}), tool("d3", "render_proof", width=800)),
            turn(text("Started the spec and set stems to 96. QA clean.")),
        ],
        "critic": [
            turn(tool("c1", "qa_report", glyphs=["H", "O", "n", "o"])),
            turn(text(VERDICT)),
        ],
    }


def test_stage_runs_to_approval_and_resumes(session, events):
    fid, manager, llm = start(session, spec_stage_script())
    manager.send(fid, "I want a geometric sans for packaging.")
    manager.wait(fid)
    conv = manager.conversations[fid]
    assert conv.state == "awaiting" and conv.stage == "spec"

    font = session.get(fid).font
    state = store.load(font)
    assert state and state["spec"]["stems"]["vertical"] == 96

    items = conv.items
    kinds = [i["kind"] for i in items]
    assert kinds[0] == "text" and items[0]["role"] == "user"
    assert "stage" in kinds and "handoff" in kinds and "tool" in kinds
    tools = [i for i in items if i["kind"] == "tool"]
    assert {t["name"] for t in tools} >= {"designkit.start", "designkit.setSpec", "render.proof", "qa.report"}
    assert all(t["ok"] for t in tools)

    approval = items[-1]
    assert approval["kind"] == "approval" and approval["status"] == "pending" and not approval["locks"]
    assert {"H", "O", "n", "o"} <= set(approval["changedNames"])
    assert approval["changedNames"][:4] == ["H", "O", "n", "o"]  # stage glyphs first
    assert len(approval["diffs"]) == 24 and approval["more"] == len(approval["changedNames"]) - 24
    first = approval["diffs"][0]
    assert first["before"] is None and first["after"]["d"].startswith("M")  # created in this stage
    assert approval["afterProof"] and approval["beforeProof"] is None  # nothing existed before the stage
    assert any(c["key"] == "stems.vertical" for c in approval["specChanges"])
    assert approval["qa"]["score"] >= 95

    # Events carry the AI origin: the editor syncs live and the user can undo.
    changed = [e for e in events if e["type"] == "font.changed"]
    assert changed and all(e["origin"] == "ai" for e in changed)
    assert any(e["type"] == "agent.delta" for e in events)
    assert events[-1]["type"] == "agent.state" and events[-1]["conversation"]["state"] == "awaiting"

    # The critic's tools are read-only, the designer's never include lifecycle commands.
    roles = {r["role"]: r["tools"] for r in llm.requests}
    assert "designkit_setSpec" not in roles["critic"] and "font_save" not in roles["designer"]
    assert "set_stage" in roles["orchestrator"] and "designkit_lock" not in roles["designer"]

    manager.respond(fid, "approve", "Looks right.")
    manager.wait(fid)
    assert conv.state == "idle"
    assert approval["status"] == "approved" and approval["locked"] == []  # the spec stage does not lock
    assert conv.items[-1]["text"] == "Approved. Next come the control glyphs."

    orch = [r["messages"] for r in llm.requests if r["role"] == "orchestrator"]
    reply = orch[-1][-1]["content"]
    assert reply[-1]["tool_use_id"] == "o4" and "approved" in reply[-1]["content"][0]["text"]
    assert "Looks right." in reply[-1]["content"][0]["text"]
    # Append-only history: every request extends the previous one unchanged.
    for a, b in zip(orch, orch[1:]):
        assert b[:len(a)] == a
    # Sub-agents get a fresh conversation with the task and the font's context.
    first_designer = next(r for r in llm.requests if r["role"] == "designer")["messages"][0]["content"]
    assert "Task:\nStart a geometric-sans spec" in first_designer and "Agent Test" in first_designer


def test_discard_restores_the_stage_start_as_one_undo_step(session):
    script = {
        "orchestrator": [
            turn(tool("o1", "set_stage", stage="control"), tool("o2", "delegate_design", task="Heavier stems.")),
            turn(tool("o3", "request_approval", summary="Heavier.")),
            turn(text("Discarded; what should change?")),
        ],
        "designer": [turn(tool("d1", "designkit_setSpec", change={"stems": {"vertical": 120}})), turn(text("Done."))],
    }
    fid, manager, _ = start(session, script)
    session.call("designkit.start", {"fontId": fid, "archetype": "geometric-sans"})
    font = session.get(fid).font
    before_n = [c["points"] for c in session.call("glyph.get", {"fontId": fid, "name": "n"})["contours"]]

    manager.send(fid, "Make it bolder.")
    manager.wait(fid)
    assert store.load(font)["spec"]["stems"]["vertical"] == 120
    approval = manager.conversations[fid].items[-1]
    assert approval["locks"] and approval["beforeProof"] and approval["afterProof"]

    manager.respond(fid, "discard")
    manager.wait(fid)
    assert store.load(font)["spec"]["stems"]["vertical"] == 88
    after_n = [c["points"] for c in session.call("glyph.get", {"fontId": fid, "name": "n"})["contours"]]
    assert after_n == before_n
    assert session.call("font.history", {"fontId": fid})["undoLabel"] == "Revert AI stage"
    session.call("font.undo", {"fontId": fid})
    assert store.load(font)["spec"]["stems"]["vertical"] == 120
    assert approval["status"] == "discarded"


def test_approval_locks_stage_glyphs(session):
    script = {
        "orchestrator": [
            turn(tool("o1", "set_stage", stage="control"), tool("o2", "request_approval", summary="As is.")),
            turn(text("Locked.")),
        ],
    }
    fid, manager, _ = start(session, script)
    session.call("designkit.start", {"fontId": fid, "archetype": "geometric-sans"})
    manager.send(fid, "Keep the control glyphs.")
    manager.wait(fid)
    manager.respond(fid, "approve")
    manager.wait(fid)
    locked = store.load(session.get(fid).font)["locked"]
    assert set("HOnovaesg") <= set(locked)
    assert manager.conversations[fid].items[-2]["locked"] == ["H", "O", "n", "o", "v", "a", "e", "s", "g"]


def test_tool_inputs_are_checked(session):
    script = {
        "orchestrator": [
            turn(tool("o1", "delegate_design", task="too early")),
            turn(tool("o2", "set_stage", stage="spec"), tool("o3", "delegate_design")),
            turn(tool("o4", "delegate_design", task="go")),
            turn(text("ok")),
        ],
        "designer": [
            turn(tool("d1", "designkit_get", fontId="f999"), tool("d2", "glyph_get"), tool("d3", "font_save", path="x"),
                 tool("d4", "read_skill", name="latin-construction")),
            turn(text("checked")),
        ],
    }
    fid, manager, llm = start(session, script)
    manager.send(fid, "hi")
    manager.wait(fid)
    orch = [r["messages"] for r in llm.requests if r["role"] == "orchestrator"]
    first = orch[1][-1]["content"][0]
    assert first["is_error"] and "set_stage" in first["content"][0]["text"]
    missing = orch[2][-1]["content"][1]
    assert missing["is_error"] and "INVALID_INPUT" in missing["content"][0]["text"]
    designer = [r["messages"] for r in llm.requests if r["role"] == "designer"][-1][-1]["content"]
    by_id = {r["tool_use_id"]: r for r in designer}
    assert by_id["d1"]["is_error"] and "unknown field" in by_id["d1"]["content"][0]["text"]
    assert by_id["d2"]["is_error"] and "INVALID_INPUT" in by_id["d2"]["content"][0]["text"]
    assert by_id["d3"]["is_error"] and "unknown tool" in by_id["d3"]["content"][0]["text"]
    assert not by_id["d4"].get("is_error") and "Latin construction" in by_id["d4"]["content"][0]["text"]


def test_design_rounds_are_capped(session):
    rounds = [turn(tool(f"o{i}", "delegate_design", task=f"round {i}")) for i in range(2, 6)]
    script = {
        "orchestrator": [turn(tool("o1", "set_stage", stage="spec"))] + rounds + [turn(text("done"))],
        "designer": [turn(text("nothing to do"))] * 3,
    }
    fid, manager, llm = start(session, script)
    manager.send(fid, "go")
    manager.wait(fid)
    last = [r["messages"] for r in llm.requests if r["role"] == "orchestrator"][-1][-1]["content"][0]
    assert last["is_error"] and "request_approval" in last["content"][0]["text"]


def test_model_errors_end_the_run_cleanly(session):
    fid = session.call("font.new", {})["id"]
    manager = manager_for(session)

    class Failing:
        name = "failing"

        def create(self, **_):
            raise LlmError("The Anthropic API key was rejected.", "auth")

    manager.llm_factory = Failing
    manager.send(fid, "hello")
    manager.wait(fid)
    conv = manager.conversations[fid]
    assert conv.state == "idle" and conv.items[-1]["kind"] == "error" and conv.items[-1]["code"] == "auth"
    with pytest.raises(EngineError):
        manager.respond(fid, "approve")
    manager.reset(fid)
    assert manager.transcript(fid)["items"] == []


def test_agent_commands_and_key_handling(session, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("BILIC_AGENT_SCRIPT", raising=False)
    status = session.call("agent.status")
    assert status["model"] == "claude-opus-5-6" and status["effort"] == "high" and not status["hasKey"]
    assert [s["id"] for s in status["stages"]] == ["brief", "spec", "control", "lowercase", "uppercase", "spacing", "review"]
    status = session.call("agent.setKey", {"key": "sk-ant-test-123"})
    assert status["hasKey"] and status["keySource"] == "keychain" and "sk-ant" not in json.dumps(status)
    assert session.call("agent.setKey", {"key": ""})["hasKey"] is False
    assert session.call("agent.configure", {"model": "claude-sonnet-5-6", "effort": "medium"})["model"] == "claude-sonnet-5-6"
    assert session.call("agent.status")["effort"] == "medium"
    with pytest.raises(EngineError):
        session.call("agent.configure", {"model": "gpt-4"})
    with pytest.raises(EngineError):
        session.call("agent.send", {"fontId": "nope", "text": "hi"})
    session.call("agent.configure", {"model": "claude-opus-5-6", "effort": "high"})
    # The AI designer's commands belong to the app; MCP clients never see them.
    tools = McpServer(session)._tools
    assert not any(name.startswith("agent_") for name in tools)


def test_scripted_llm_reads_script_files(tmp_path):
    path = tmp_path / "script.json"
    path.write_text(json.dumps({"pace": 0, "turns": {"orchestrator": [turn(text("hello there"))]}}), encoding="utf-8")
    llm = ScriptedLlm.from_file(path)
    import threading

    pieces: list[str] = []
    out = llm.create(role="orchestrator", system="", tools=[], messages=[], on_text=pieces.append,
                     cancel=threading.Event())
    assert "".join(pieces) == "hello there" and out["stop_reason"] == "end_turn"
