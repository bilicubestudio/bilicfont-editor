"""App-only commands for the in-app AI designer (never offered to MCP clients)."""

from __future__ import annotations

from typing import Any

from .registry import EngineError, Param, command
from .session import Session


def _manager(session: Session):
    from ..agent.runner import manager_for

    return manager_for(session)


@command("agent.status", "AI designer settings, whether a key is available, the stages", mcp=False)
def agent_status(session: Session) -> dict[str, Any]:
    return _manager(session).status()


@command(
    "agent.configure", "Choose the model and effort for the AI designer", mcp=False,
    model=Param(str, False), effort=Param(str, False),
)
def agent_configure(session: Session, model: str | None = None, effort: str | None = None) -> dict[str, Any]:
    from ..agent import settings as settings_mod

    cfg = settings_mod.load()
    if model is not None:
        if model not in settings_mod.MODELS:
            raise EngineError(f"unknown model; use one of {list(settings_mod.MODELS)}", "invalid_params")
        cfg["model"] = model
    if effort is not None:
        if effort not in settings_mod.EFFORTS:
            raise EngineError(f"effort must be one of {list(settings_mod.EFFORTS)}", "invalid_params")
        cfg["effort"] = effort
    settings_mod.save(cfg)
    return _manager(session).status()


@command("agent.setKey", "Give the engine the Anthropic API key from the OS keychain (empty clears it)", mcp=False,
         key=Param(str, False))
def agent_set_key(session: Session, key: str | None = None) -> dict[str, Any]:
    manager = _manager(session)
    manager.set_key(key)
    return manager.status()


@command("agent.send", "Send the user's message to the AI designer for one font", mcp=False,
         fontId=Param(str), text=Param(str))
def agent_send(session: Session, fontId: str, text: str) -> dict[str, Any]:
    return _manager(session).send(fontId, text)


@command(
    "agent.respond", "Answer a stage approval: approve, revise (with a note) or discard", mcp=False,
    fontId=Param(str), decision=Param(str), note=Param(str, False), lock=Param(bool, False, "default true"),
)
def agent_respond(session: Session, fontId: str, decision: str, note: str | None = None,
                  lock: bool = True) -> dict[str, Any]:
    return _manager(session).respond(fontId, decision, note, lock)


@command("agent.stop", "Stop the AI designer's current run", mcp=False, fontId=Param(str))
def agent_stop(session: Session, fontId: str) -> dict[str, Any]:
    return _manager(session).stop(fontId)


@command("agent.reset", "Forget the conversation for a font and start over", mcp=False, fontId=Param(str))
def agent_reset(session: Session, fontId: str) -> dict[str, Any]:
    return _manager(session).reset(fontId)


@command("agent.transcript", "The conversation so far for a font: items and state", mcp=False, fontId=Param(str))
def agent_transcript(session: Session, fontId: str) -> dict[str, Any]:
    return _manager(session).transcript(fontId)
