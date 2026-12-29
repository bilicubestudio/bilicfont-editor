"""Model adapters. The agent talks to `Llm.create`, which returns one assistant turn as plain dicts.

AnthropicLlm streams from the Claude API. ScriptedLlm replays canned turns from a JSON file
(BILIC_AGENT_SCRIPT) so the agent loop and the UI can be tested without a key or network.
"""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Any, Callable, Protocol

MAX_TOKENS = 64000
FALLBACK_BETA = "server-side-fallback-2026-07-01"
JSON_RETRIES = 2

TextSink = Callable[[str], None]


class LlmError(Exception):
    """A failure the user should read: no key, rejected key, rate limit, network, API error."""

    def __init__(self, message: str, code: str = "llm_error"):
        super().__init__(message)
        self.code = code


class Cancelled(Exception):
    pass


class Llm(Protocol):
    name: str

    def create(self, *, role: str, system: str, tools: list[dict[str, Any]], messages: list[dict[str, Any]],
               on_text: TextSink | None, cancel: threading.Event) -> dict[str, Any]:
        """One assistant turn: {"content": [...blocks], "stop_reason": str, "usage": {...}, "model": str}."""
        ...


def _block_dict(block: Any) -> dict[str, Any]:
    data = block.to_dict(mode="json")
    data.pop("parsed_output", None)  # SDK-side parse result, not part of the API block
    return data


class AnthropicLlm:
    """Claude through the official SDK: adaptive thinking, streaming, refusal fallbacks, prompt caching."""

    def __init__(self, model: str, effort: str, api_key: str | None):
        try:
            import anthropic
        except ImportError as exc:  # the engine still works without the SDK; only the AI panel needs it
            raise LlmError("The Anthropic SDK is not installed in the engine's Python (pip install anthropic).",
                           "sdk_missing") from exc
        self._anthropic = anthropic
        self.name = model
        self.model = model
        self.effort = effort
        # With no key the SDK resolves ANTHROPIC_API_KEY or an `ant auth login` profile itself.
        self.client = anthropic.Anthropic(api_key=api_key) if api_key else anthropic.Anthropic()

    def create(self, *, role, system, tools, messages, on_text, cancel):
        a = self._anthropic
        params: dict[str, Any] = {
            "model": self.model,
            "max_tokens": MAX_TOKENS,
            "system": system,
            "messages": messages,
            "thinking": {"type": "adaptive"},
            "output_config": {"effort": self.effort},
            "betas": [FALLBACK_BETA],
            "fallbacks": "default",
            "cache_control": {"type": "ephemeral"},
        }
        if tools:
            params["tools"] = [{**t, "eager_input_streaming": True} for t in tools]
        for attempt in range(JSON_RETRIES + 1):
            try:
                with self.client.beta.messages.stream(**params) as stream:
                    for event in stream:
                        if cancel.is_set():
                            raise Cancelled()
                        if event.type == "text" and on_text:
                            on_text(event.text)
                    message = stream.get_final_message()
                break
            except Cancelled:
                raise
            except a.AuthenticationError as exc:
                raise LlmError("The Anthropic API key was rejected. Enter a valid key in the AI panel.",
                               "auth") from exc
            except a.PermissionDeniedError as exc:
                raise LlmError(f"The API refused access: {_api_message(exc)}", "permission") from exc
            except a.RateLimitError as exc:
                raise LlmError("Rate limited by the Anthropic API. Wait a moment and send again.",
                               "rate_limit") from exc
            except a.APIConnectionError as exc:
                raise LlmError("Could not reach the Anthropic API. Check the internet connection.",
                               "network") from exc
            except a.APIStatusError as exc:
                raise LlmError(f"Anthropic API error {exc.status_code}: {_api_message(exc)}", "api") from exc
            except a.AnthropicError as exc:
                raise LlmError(str(exc), "api") from exc
            except ValueError:
                # A tool input arrived as invalid JSON while streaming: ask for the turn again.
                if attempt == JSON_RETRIES:
                    raise LlmError("The model sent a malformed tool call several times.", "bad_tool_input")
        usage = message.usage
        return {
            "content": [_block_dict(b) for b in message.content],
            "stop_reason": message.stop_reason,
            "model": message.model,
            "usage": {
                "input": usage.input_tokens or 0,
                "output": usage.output_tokens or 0,
                "cacheRead": getattr(usage, "cache_read_input_tokens", 0) or 0,
                "cacheWrite": getattr(usage, "cache_creation_input_tokens", 0) or 0,
            },
        }


def _api_message(exc: Any) -> str:
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict) and err.get("message"):
            return str(err["message"])
    return str(exc)


class ScriptedLlm:
    """Replays turns per role from a script: {"orchestrator": [turn, ...], "designer": [...], "critic": [...]}.

    A turn is {"content": [blocks], "stop_reason": "tool_use" | "end_turn" | ...}, optionally with
    "delay" (seconds before it starts). Text blocks are streamed in small pieces like the real API.
    Every request is kept in `requests` for tests."""

    name = "scripted"

    def __init__(self, script: dict[str, list[dict[str, Any]]], chunk: int = 12, pace: float = 0.0):
        self.turns = {role: list(turns) for role, turns in script.items()}
        self.chunk = chunk
        self.pace = pace
        self.requests: list[dict[str, Any]] = []

    @classmethod
    def from_file(cls, path: str | Path) -> "ScriptedLlm":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls(data.get("turns", data), pace=float(data.get("pace", 0.02)))

    def create(self, *, role, system, tools, messages, on_text, cancel):
        self.requests.append({"role": role, "system": system, "tools": [t["name"] for t in tools],
                              "messages": json.loads(json.dumps(messages))})
        queue = self.turns.get(role) or []
        turn = queue.pop(0) if queue else {
            "content": [{"type": "text", "text": "(The script has no more turns.)"}], "stop_reason": "end_turn"}
        time.sleep(float(turn.get("delay", 0)))
        for block in turn["content"]:
            if block.get("type") == "text" and on_text:
                text = block["text"]
                for i in range(0, len(text), self.chunk):
                    if cancel.is_set():
                        raise Cancelled()
                    on_text(text[i:i + self.chunk])
                    if self.pace:
                        time.sleep(self.pace)
        if cancel.is_set():
            raise Cancelled()
        return {"content": json.loads(json.dumps(turn["content"])), "stop_reason": turn.get("stop_reason", "end_turn"),
                "model": "scripted", "usage": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}


def script_path() -> str | None:
    return os.environ.get("BILIC_AGENT_SCRIPT") or None
