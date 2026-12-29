"""The AI designer's conversations: one per open font, run on a background thread.

The orchestrator talks to the user and drives the stages. It hands design work to the designer and
judgement to the critic; each runs its own short tool loop and reports back as a tool result. At a
stage gate the orchestrator calls request_approval: the loop pauses without calling the model again
until the user approves, asks for changes or discards the stage (agent.respond), and their answer
goes back to the model as that tool's result. History is append-only, thinking blocks included.

Everything the UI shows arrives as events: agent.item (a new transcript item), agent.delta (streamed
text), agent.itemUpdate and agent.state.
"""

from __future__ import annotations

import itertools
import sys
import threading
import traceback
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from ..commands import EngineError, Session
from ..commands.glyph_commands import _commit, _restore, _snapshot
from ..designkit import store
from ..model import contours_to_svg_path
from . import settings as settings_mod
from .llm import Cancelled, Llm, LlmError, ScriptedLlm, script_path
from .tools import (ORIGIN, command_for, engine_tools, read_skill, run_engine_tool, skill_text,
                    validate)

LOWER = [chr(c) for c in range(ord("a"), ord("z") + 1)]
UPPER = [chr(c) for c in range(ord("A"), ord("Z") + 1)]
STAGES: list[dict[str, Any]] = [
    {"id": "brief", "label": "Brief", "glyphs": [], "locks": False},
    {"id": "spec", "label": "Spec", "glyphs": ["H", "O", "n", "o"], "locks": False},
    {"id": "control", "label": "Control glyphs", "glyphs": ["H", "O", "n", "o", "v", "a", "e", "s", "g"],
     "locks": True},
    {"id": "lowercase", "label": "Lowercase", "glyphs": LOWER, "locks": True},
    {"id": "uppercase", "label": "Uppercase", "glyphs": UPPER, "locks": True},
    {"id": "spacing", "label": "Spacing", "glyphs": LOWER + UPPER, "locks": False},
    {"id": "review", "label": "Review", "glyphs": [], "locks": False},
]
STAGE_BY_ID = {s["id"]: s for s in STAGES}

ORCHESTRATOR_TURNS = 25
DESIGNER_TURNS = 30
CRITIC_TURNS = 12
DESIGN_ROUNDS = 3
MAX_DIFF_GLYPHS = 24
PROOF_WIDTH = 1400

PROMPTS = Path(__file__).with_name("prompts")


def _prompt(name: str) -> str:
    return (PROMPTS / f"{name}.md").read_text(encoding="utf-8")


def system_prompt(role: str) -> str:
    refs = {
        "orchestrator": ("workflow", "style-archetypes"),
        "designer": ("dsl-reference", "latin-construction", "style-archetypes", "type-fundamentals"),
        "critic": ("critique-rubric", "type-fundamentals", "latin-construction"),
    }[role]
    return _prompt(role) + "\n\n# Reference guides\n\n" + skill_text(*refs)


def _obj(props: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


ORCHESTRATOR_TOOLS = [
    {"name": "set_stage", "description": "Begin a stage. Records the font's state so the user can compare the "
     "stage's result with it, or discard the stage.",
     "input_schema": _obj({"stage": {"type": "string", "enum": [s["id"] for s in STAGES]}}, ["stage"])},
    {"name": "delegate_design", "description": "Give the designer one task. It cannot see this conversation: "
     "include the brief, the glyphs, the problems to fix and the numbers to hit. Returns its report.",
     "input_schema": _obj({"task": {"type": "string"}}, ["task"])},
    {"name": "delegate_critique", "description": "Ask the critic to judge the current glyphs. Returns JSON with "
     "a verdict (pass or revise) and issues.",
     "input_schema": _obj({"focus": {"type": "string", "description": "what to check"},
                           "glyphs": {"type": "array", "items": {"type": "string"}}}, ["focus"])},
    {"name": "request_approval", "description": "Show the user this stage's result (before/after diffs and "
     "proofs) and wait for their decision. Their answer is the result.",
     "input_schema": _obj({"summary": {"type": "string", "description": "two or three sentences for the user"}},
                          ["summary"])},
]


@dataclass
class Snapshot:
    glyphs: dict[str, dict[str, Any]]  # name -> {"snap": {layer, contours, width}, "unicode": int}
    state: dict[str, Any] | None
    metrics: tuple[Any, Any]
    proof: str | None = None


@dataclass
class Conversation:
    font_id: str
    messages: list[dict[str, Any]] = field(default_factory=list)
    items: list[dict[str, Any]] = field(default_factory=list)
    stage: str | None = None
    baseline: Snapshot | None = None
    design_rounds: int = 0
    state: str = "idle"  # idle | running | awaiting | error
    pending: dict[str, Any] | None = None
    usage: dict[str, int] = field(default_factory=lambda: {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0})
    model: str | None = None
    thread: threading.Thread | None = None
    cancel: threading.Event = field(default_factory=threading.Event)


class _Pause(Exception):
    """request_approval: stop the loop until the user answers."""


class AgentManager:
    def __init__(self, session: Session, llm_factory: Callable[[], Llm] | None = None):
        self.session = session
        self.llm_factory = llm_factory
        self.api_key: str | None = None
        self.key_source: str | None = None
        self.conversations: dict[str, Conversation] = {}
        self._ids = itertools.count(1)
        self._scripted: ScriptedLlm | None = None

    # -- events -------------------------------------------------------------------------
    def _emit(self, event: str, conv: Conversation, force: bool = False, **payload: Any) -> None:
        if not force and self.conversations.get(conv.font_id) is not conv:
            return  # a run of a conversation that was reset: keep its late output out of the UI
        self.session.emit(event, **ORIGIN, fontId=conv.font_id, **payload)

    def _add_item(self, conv: Conversation, **item: Any) -> dict[str, Any]:
        item = {"id": f"i{next(self._ids)}", **item}
        conv.items.append(item)
        self._emit("agent.item", conv, item=item)
        return item

    def _update_item(self, conv: Conversation, item: dict[str, Any], **changes: Any) -> None:
        item.update(changes)
        self._emit("agent.itemUpdate", conv, itemId=item["id"], changes=changes)

    def conversation_state(self, conv: Conversation) -> dict[str, Any]:
        return {"fontId": conv.font_id, "state": conv.state, "stage": conv.stage, "usage": dict(conv.usage),
                "designRounds": conv.design_rounds, "model": conv.model,
                "pendingApproval": conv.pending["item"]["id"] if conv.pending else None}

    def _state_changed(self, conv: Conversation) -> None:
        self._emit("agent.state", conv, conversation=self.conversation_state(conv))

    # -- public API (agent.* commands) ----------------------------------------------------
    def status(self) -> dict[str, Any]:
        import importlib.util
        import os

        cfg = settings_mod.load()
        env_key = bool(os.environ.get("ANTHROPIC_API_KEY"))
        return {
            **cfg,
            "models": [{"id": k, "label": v} for k, v in settings_mod.MODELS.items()],
            "efforts": list(settings_mod.EFFORTS),
            "hasKey": bool(self.api_key) or env_key,
            "keySource": self.key_source if self.api_key else ("environment" if env_key else None),
            "sdk": importlib.util.find_spec("anthropic") is not None,
            "scripted": bool(script_path()) or self.llm_factory is not None,
            "stages": [{"id": s["id"], "label": s["label"], "locks": s["locks"]} for s in STAGES],
        }

    def set_key(self, key: str | None, source: str = "keychain") -> None:
        self.api_key = key.strip() if isinstance(key, str) and key.strip() else None
        self.key_source = source if self.api_key else None

    def transcript(self, font_id: str) -> dict[str, Any]:
        conv = self.conversations.get(font_id)
        if conv is None:
            return {"items": [], "conversation": {"fontId": font_id, "state": "idle", "stage": None,
                                                  "usage": {}, "designRounds": 0, "model": None,
                                                  "pendingApproval": None}}
        return {"items": list(conv.items), "conversation": self.conversation_state(conv)}

    def send(self, font_id: str, text: str) -> dict[str, Any]:
        self.session.get(font_id)
        text = text.strip()
        if not text:
            raise EngineError("message is empty", "invalid_params")
        conv = self.conversations.setdefault(font_id, Conversation(font_id))
        if conv.state == "running":
            raise EngineError("the AI designer is still working; stop it or wait", "busy")
        if conv.state == "awaiting":
            return self.respond(font_id, "revise", text)
        self._add_item(conv, role="user", kind="text", text=text)
        conv.messages.append({"role": "user", "content": f"<context>{self._context(conv)}</context>\n\n{text}"})
        self._start(conv, self._run_orchestrator)
        return self.conversation_state(conv)

    def respond(self, font_id: str, decision: str, note: str | None = None, lock: bool = True) -> dict[str, Any]:
        conv = self.conversations.get(font_id)
        if conv is None or conv.state != "awaiting" or not conv.pending:
            raise EngineError("nothing is waiting for approval", "not_awaiting")
        if decision not in ("approve", "revise", "discard"):
            raise EngineError("decision must be approve, revise or discard", "invalid_params")
        pending, conv.pending = conv.pending, None
        item = pending["item"]
        note = (note or "").strip() or None
        if decision == "revise" and not note:
            conv.pending = pending
            raise EngineError("say what should change", "invalid_params")
        stage = STAGE_BY_ID.get(conv.stage or "", STAGES[0])
        if decision == "approve":
            locked = self._lock(conv, item["changedNames"], stage) if lock and stage["locks"] else []
            reply = "The user approved this stage."
            if locked:
                reply += f" These glyphs are now locked (rebuilding leaves them alone): {', '.join(locked)}."
            conv.baseline = self._snapshot(conv, stage, proof=True)
            conv.design_rounds = 0
            status = "approved"
        elif decision == "revise":
            reply = "The user asked for changes."
            locked, status = [], "revise"
        else:
            self._revert(conv)
            reply = ("The user discarded this stage's changes. The font is back to how it was when the stage "
                     "began.")
            locked, status = [], "discarded"
            conv.design_rounds = 0
        if note:
            reply += f"\n\nThe user's note: {note}"
        self._update_item(conv, item, status=status, note=note, locked=locked)
        if note:
            self._add_item(conv, role="user", kind="text", text=note)
        results = pending["results"] + [{"type": "tool_result", "tool_use_id": pending["tool_use_id"],
                                         "content": [{"type": "text", "text": reply}]}]
        conv.messages.append({"role": "user", "content": results})
        self._start(conv, self._run_orchestrator)
        return self.conversation_state(conv)

    def stop(self, font_id: str) -> dict[str, Any]:
        conv = self.conversations.get(font_id)
        if conv is None:
            raise EngineError("no conversation for this font", "not_found")
        # The run notices between model events and tool calls. No join here: this runs under the
        # session lock, which the agent thread may be waiting for.
        conv.cancel.set()
        return self.conversation_state(conv)

    def reset(self, font_id: str) -> dict[str, Any]:
        conv = self.conversations.pop(font_id, None)
        if conv is not None:
            conv.cancel.set()
        fresh = Conversation(font_id)
        self._emit("agent.state", fresh, force=True, conversation=self.conversation_state(fresh))
        return self.conversation_state(fresh)

    def wait(self, font_id: str, timeout: float = 30) -> None:
        """Tests: block until the background run ends."""
        conv = self.conversations.get(font_id)
        if conv and conv.thread:
            conv.thread.join(timeout)

    # -- running ----------------------------------------------------------------------------
    def _llm(self) -> Llm:
        if self.llm_factory is not None:
            return self.llm_factory()
        path = script_path()
        if path:
            if self._scripted is None:
                self._scripted = ScriptedLlm.from_file(path)
            return self._scripted
        from .llm import AnthropicLlm

        cfg = settings_mod.load()
        return AnthropicLlm(cfg["model"], cfg["effort"], self.api_key)

    def _start(self, conv: Conversation, target: Callable[[Conversation, Llm], None]) -> None:
        conv.cancel = threading.Event()
        conv.state = "running"
        self._state_changed(conv)

        def run() -> None:
            try:
                llm = self._llm()
                conv.model = getattr(llm, "name", None)
                target(conv, llm)
            except _Pause:
                conv.state = "awaiting"
            except Cancelled:
                self._add_item(conv, role="system", kind="notice", text="Stopped.")
                self._close_open_turn(conv)
            except LlmError as exc:
                self._add_item(conv, role="system", kind="error", text=str(exc), code=exc.code)
                self._close_open_turn(conv)
            except Exception as exc:  # report and keep the engine alive
                traceback.print_exc(file=sys.stderr)
                self._add_item(conv, role="system", kind="error", text=f"Internal error: {exc}", code="internal")
                self._close_open_turn(conv)
            finally:
                if conv.state == "running":
                    conv.state = "idle"
                self._state_changed(conv)

        conv.thread = threading.Thread(target=run, name=f"agent-{conv.font_id}", daemon=True)
        conv.thread.start()

    def _close_open_turn(self, conv: Conversation) -> None:
        """After a stop or error, answer any unanswered tool calls so the history stays valid."""
        if not conv.messages or conv.messages[-1]["role"] != "assistant":
            return
        content = conv.messages[-1]["content"]
        ids = [b["id"] for b in content if isinstance(b, dict) and b.get("type") == "tool_use"]
        if ids:
            conv.messages.append({"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": i, "is_error": True,
                 "content": [{"type": "text", "text": "Interrupted before this tool ran."}]} for i in ids]})

    def _model_turn(self, conv: Conversation, llm: Llm, role: str, system: str, tools: list[dict[str, Any]],
                    messages: list[dict[str, Any]]) -> dict[str, Any]:
        if conv.cancel.is_set():
            raise Cancelled()
        item: dict[str, Any] | None = None
        parts: list[str] = []

        def on_text(delta: str) -> None:
            nonlocal item
            if item is None:
                item = self._add_item(conv, role=role, kind="text", text="", streaming=True)
            parts.append(delta)
            self._emit("agent.delta", conv, itemId=item["id"], text=delta)

        resp = llm.create(role=role, system=system, tools=tools, messages=messages, on_text=on_text,
                          cancel=conv.cancel)
        for k, v in resp.get("usage", {}).items():
            conv.usage[k] = conv.usage.get(k, 0) + int(v or 0)
        text = "".join(b.get("text", "") for b in resp["content"] if b.get("type") == "text")
        if item is not None:
            self._update_item(conv, item, text=text, streaming=False)
        elif text:
            self._add_item(conv, role=role, kind="text", text=text)
        messages.append({"role": "assistant", "content": resp["content"]})
        self._state_changed(conv)
        return resp

    def _loop(self, conv: Conversation, llm: Llm, role: str, messages: list[dict[str, Any]], max_turns: int,
              handle: Callable[[dict[str, Any]], dict[str, Any]]) -> str:
        """Run model turns and tools until the model ends its turn. Returns its last text."""
        system = system_prompt(role)
        tools = engine_tools(role) + (ORCHESTRATOR_TOOLS if role == "orchestrator" else [])
        last = ""
        for _ in range(max_turns):
            resp = self._model_turn(conv, llm, role, system, tools, messages)
            text = "".join(b.get("text", "") for b in resp["content"] if b.get("type") == "text")
            last = text or last
            reason = resp["stop_reason"]
            if reason == "pause_turn":
                continue
            if reason == "refusal":
                self._add_item(conv, role="system", kind="error", code="refusal",
                               text="The model declined to continue this request.")
                return last
            if reason == "max_tokens":
                self._add_item(conv, role="system", kind="error", code="max_tokens",
                               text="The model's answer hit the length limit.")
                if role == "orchestrator":
                    self._close_open_turn(conv)
                return last
            if reason != "tool_use":
                return last
            calls = [b for b in resp["content"] if b.get("type") == "tool_use"]
            calls.sort(key=lambda b: b["name"] == "request_approval")  # the gate runs last
            results: list[dict[str, Any]] = []
            for call in calls:
                if conv.cancel.is_set():
                    raise Cancelled()
                if call["name"] == "request_approval" and role == "orchestrator":
                    outcome = self._request_approval(conv, call)
                    if outcome is None:  # paused: the user's answer completes this turn's results
                        conv.pending["results"] = results
                        raise _Pause()
                    results.append(outcome)
                    continue
                results.append(handle(call))
            messages.append({"role": "user", "content": results})
        self._add_item(conv, role="system", kind="notice",
                       text=f"The {role} stopped after {max_turns} steps.")
        return last + f"\n\n(Stopped after {max_turns} steps.)"

    def _run_orchestrator(self, conv: Conversation, llm: Llm) -> None:
        self._loop(conv, llm, "orchestrator", conv.messages, ORCHESTRATOR_TURNS,
                   lambda call: self._orchestrator_tool(conv, llm, call))

    def _sub_agent(self, conv: Conversation, llm: Llm, role: str, request: str) -> str:
        messages = [{"role": "user", "content": f"<context>{self._context(conv)}</context>\n\n{request}"}]
        turns = DESIGNER_TURNS if role == "designer" else CRITIC_TURNS
        return self._loop(conv, llm, role, messages, turns, lambda call: self._engine_tool(conv, role, call))

    # -- tools --------------------------------------------------------------------------------
    def _result(self, call: dict[str, Any], content: Any, error: bool = False) -> dict[str, Any]:
        if isinstance(content, str):
            content = [{"type": "text", "text": content}]
        out = {"type": "tool_result", "tool_use_id": call["id"], "content": content}
        if error:
            out["is_error"] = True
        return out

    def _engine_tool(self, conv: Conversation, role: str, call: dict[str, Any]) -> dict[str, Any]:
        name, args = call["name"], call.get("input")
        if name == "read_skill":
            content, err = read_skill((args or {}).get("name") if isinstance(args, dict) else None)
            return self._result(call, content, err)
        command = command_for(role, name)
        if command is None:
            return self._result(call, f"unknown tool {name}", True)
        schema = next(t["input_schema"] for t in engine_tools(role) if t["name"] == name)
        problem = validate(schema, args)
        if problem:
            return self._result(call, f"INVALID_INPUT: {problem}", True)
        item = self._add_item(conv, role=role, kind="tool", name=command, input=_preview(args), ok=None)
        content, err, raw = run_engine_tool(self.session, conv.font_id, command, args)
        self._update_item(conv, item, ok=not err, detail=_summary(command, raw, err))
        return self._result(call, content, err)

    def _orchestrator_tool(self, conv: Conversation, llm: Llm, call: dict[str, Any]) -> dict[str, Any]:
        name, args = call["name"], call.get("input") or {}
        spec = next((t for t in ORCHESTRATOR_TOOLS if t["name"] == name), None)
        if spec is None:
            return self._engine_tool(conv, "orchestrator", call)
        problem = validate(spec["input_schema"], args)
        if problem:
            return self._result(call, f"INVALID_INPUT: {problem}", True)
        if name == "set_stage":
            stage = STAGE_BY_ID.get(args["stage"])
            if stage is None:
                return self._result(call, f"unknown stage; use one of {list(STAGE_BY_ID)}", True)
            conv.stage = stage["id"]
            conv.design_rounds = 0
            conv.baseline = self._snapshot(conv, stage, proof=bool(stage["glyphs"]))
            self._add_item(conv, role="orchestrator", kind="stage", stage=stage["id"], label=stage["label"])
            self._state_changed(conv)
            return self._result(call, f"Stage '{stage['label']}' started. {self._context(conv)}")
        if conv.baseline is None or conv.stage in (None, "brief"):
            return self._result(call, "Call set_stage with a design stage first.", True)
        if name == "delegate_design":
            if conv.design_rounds >= DESIGN_ROUNDS:
                return self._result(call, f"{DESIGN_ROUNDS} design rounds are done in this stage: call "
                                    "request_approval and let the user decide.", True)
            conv.design_rounds += 1
            self._add_item(conv, role="designer", kind="handoff", text=args["task"])
            report = self._sub_agent(conv, llm, "designer", f"Task:\n{args['task']}")
            return self._result(call, report or "(The designer finished without a report.)")
        if name == "delegate_critique":
            glyphs = args.get("glyphs") or []
            request = f"Check: {args['focus']}" + (f"\nGlyphs: {' '.join(map(str, glyphs))}" if glyphs else "")
            self._add_item(conv, role="critic", kind="handoff", text=args["focus"])
            verdict = self._sub_agent(conv, llm, "critic", request)
            return self._result(call, verdict or "(The critic gave no verdict.)")
        return self._result(call, f"unknown tool {name}", True)

    # -- stages, snapshots, approvals -----------------------------------------------------------
    def _context(self, conv: Conversation) -> str:
        entry = self.session.fonts.get(conv.font_id)
        if entry is None:
            return "The font is closed."
        font = entry.font
        state = store.load(font)
        stage = STAGE_BY_ID.get(conv.stage or "")
        bits = [f"Font: {font.familyname} ({font.em} units per em)."]
        bits.append(f"Stage: {stage['label']}." if stage else "Stage: none yet (brief).")
        if stage and stage["glyphs"]:
            bits.append(f"Stage glyphs: {' '.join(stage['glyphs'])}.")
        if state:
            bits.append(f"Design Spec: {state.get('archetype', 'custom')} based, {len(state['recipes'])} recipes.")
            if state["locked"]:
                bits.append(f"Locked (approved) glyphs: {' '.join(state['locked'])}.")
        else:
            bits.append("Design Spec: not started.")
        return " ".join(bits)

    def _snapshot(self, conv: Conversation, stage: dict[str, Any] | None, proof: bool = False) -> Snapshot:
        with self.session.lock:
            entry = self.session.get(conv.font_id)
            font = entry.font
            glyphs = {g.glyphname: {"snap": _snapshot(g, "Fore"), "unicode": g.unicode} for g in font.glyphs()}
            snap = Snapshot(glyphs, store.load(font), (font.os2_xheight, font.os2_capheight))
        if proof and stage:
            snap.proof = self._proof(conv, [g for g in stage["glyphs"] if glyphs.get(g, {}).get("snap", {}).get("contours")])
        return snap

    def _proof(self, conv: Conversation, glyphs: list[str]) -> str | None:
        if not glyphs:
            return None
        try:
            out = self.session.call("render.proof", {"fontId": conv.font_id, "glyphs": glyphs[:80],
                                                     "width": PROOF_WIDTH}, ORIGIN)
        except EngineError:
            return None
        return out.get("png")

    def _request_approval(self, conv: Conversation, call: dict[str, Any]) -> dict[str, Any] | None:
        args = call.get("input") or {}
        problem = validate(ORCHESTRATOR_TOOLS[3]["input_schema"], args)
        if problem:
            return self._result(call, f"INVALID_INPUT: {problem}", True)
        if conv.baseline is None or conv.stage in (None, "brief"):
            return self._result(call, "Call set_stage with a design stage first.", True)
        stage = STAGE_BY_ID[conv.stage]
        base = conv.baseline
        now = self._snapshot(conv, None)
        order = {g: i for i, g in enumerate(stage["glyphs"])}
        changed = sorted((n for n in set(base.glyphs) | set(now.glyphs) if base.glyphs.get(n) != now.glyphs.get(n)),
                         key=lambda n: (order.get(n, len(order)), n))
        font = self.session.get(conv.font_id).font
        diffs = []
        for name in changed[:MAX_DIFF_GLYPHS]:
            b, a = base.glyphs.get(name), now.glyphs.get(name)
            diffs.append({
                "name": name,
                "before": {"d": contours_to_svg_path(b["snap"]["contours"]), "width": b["snap"]["width"]} if b else None,
                "after": {"d": contours_to_svg_path(a["snap"]["contours"]), "width": a["snap"]["width"]} if a else None,
            })
        qa = None
        present = [n for n in changed if n in font]
        if present:
            try:
                rep = self.session.call("qa.report", {"fontId": conv.font_id, "glyphs": present}, ORIGIN)
                qa = {"score": rep["score"], "counts": rep["counts"]}
            except EngineError:
                qa = None
        proof_glyphs = [g for g in stage["glyphs"] if g in font and now.glyphs.get(g, {}).get("snap", {}).get("contours")]
        item = self._add_item(
            conv, role="orchestrator", kind="approval", stage=stage["id"], stageLabel=stage["label"],
            summary=str(args["summary"]), status="pending", locks=stage["locks"],
            changedNames=changed, diffs=diffs, more=max(0, len(changed) - MAX_DIFF_GLYPHS),
            specChanges=_spec_changes(base.state, now.state), qa=qa,
            metrics={"ascent": font.ascent, "descent": font.descent, "em": font.em},
            beforeProof=base.proof, afterProof=self._proof(conv, proof_glyphs or present),
        )
        conv.pending = {"item": item, "tool_use_id": call["id"], "results": []}
        return None

    def _lock(self, conv: Conversation, changed: list[str], stage: dict[str, Any]) -> list[str]:
        entry = self.session.get(conv.font_id)
        state = store.load(entry.font)
        if not state:
            return []
        wanted = [g for g in stage["glyphs"] if g in state["recipes"] and g not in state["locked"]]
        if not wanted:
            return []
        self.session.call("designkit.lock", {"fontId": conv.font_id, "glyphs": wanted, "locked": True}, ORIGIN)
        return wanted

    def _revert(self, conv: Conversation) -> None:
        """Put the font back to the stage's baseline as one undoable step."""
        base = conv.baseline
        if base is None:
            return
        session = self.session
        with session.lock:
            entry = session.get(conv.font_id)
            font = entry.font
            now = self._snapshot(conv, None)
            names = sorted(n for n in set(base.glyphs) | set(now.glyphs) if base.glyphs.get(n) != now.glyphs.get(n))
            if not names and base.state == now.state:
                return

            def apply(target: Snapshot, other: Snapshot) -> Callable[[], None]:
                def run() -> None:
                    store.save(font, target.state)
                    font.os2_xheight, font.os2_capheight = target.metrics
                    for n in names:
                        if n not in target.glyphs:
                            if n in font:
                                font.removeGlyph(n)
                            continue
                        if n not in font:
                            font.createChar(target.glyphs[n]["unicode"], n)
                        _restore(session, entry, n, target.glyphs[n]["snap"])
                        font[n].unicode = target.glyphs[n]["unicode"]
                return run

            forward, back = apply(base, now), apply(now, base)
            previous, session.origin = session.origin, dict(ORIGIN)
            try:
                forward()
                _commit(session, entry, "Revert AI stage", [n for n in names if n in font], back, forward)
                session.emit("font.changed", fontId=entry.id, dirty=True, fields=["designkit", "xHeight", "capHeight"])
            finally:
                session.origin = previous


def _spec_changes(before: dict[str, Any] | None, after: dict[str, Any] | None) -> list[dict[str, Any]]:
    def flat(d: Any, prefix: str = "") -> dict[str, Any]:
        out: dict[str, Any] = {}
        if isinstance(d, dict):
            for k, v in d.items():
                out.update(flat(v, f"{prefix}{k}."))
        else:
            out[prefix[:-1]] = d
        return out

    b = flat((before or {}).get("spec", {}))
    a = flat((after or {}).get("spec", {}))
    keys = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
    return [{"key": k, "before": b.get(k), "after": a.get(k)} for k in keys[:16]]


def _preview(args: Any) -> str:
    import json

    text = json.dumps(args, ensure_ascii=False, separators=(", ", ": "))
    return text if len(text) <= 240 else text[:237] + "..."


def _summary(command: str, result: Any, error: bool) -> str:
    if error:
        return str(result)[:240]
    if not isinstance(result, dict):
        return ""
    if command == "render.proof":
        return "proof rendered" + (f", missing {' '.join(result['missing'][:12])}" if result.get("missing") else "")
    if command == "qa.report":
        return f"score {result.get('score')}, issues {result.get('counts')}"
    if "built" in result:
        errs = result.get("errors") or []
        return f"built {len(result['built'])} glyph(s)" + (f", {len(errs)} error(s)" if errs else "")
    keys = ", ".join(list(result)[:6])
    return f"returned {keys}" if keys else ""


def manager_for(session: Session) -> AgentManager:
    manager = getattr(session, "_agent_manager", None)
    if manager is None:
        import os

        manager = AgentManager(session)
        key = os.environ.get("BILIC_ANTHROPIC_API_KEY")
        if key:
            manager.set_key(key, "keychain")
        session._agent_manager = manager  # type: ignore[attr-defined]
    return manager
