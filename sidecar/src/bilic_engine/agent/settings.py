"""AI designer settings (model and effort) in ai.json next to the MCP settings.

The API key is not stored here: the app keeps it in the OS keychain and hands it to the engine
(BILIC_ANTHROPIC_API_KEY at launch, agent.setKey when it changes)."""

from __future__ import annotations

import json
import os
from typing import Any

from ..mcp.settings import state_dir

FILE_NAME = "ai.json"
MODELS = {
    "claude-opus-5-6": "Claude Opus 5.6",
    "claude-sonnet-5-6": "Claude Sonnet 5.6",
}
DEFAULT_MODEL = "claude-opus-5-6"
EFFORTS = ("low", "medium", "high", "xhigh", "max")
DEFAULT_EFFORT = "high"


def load() -> dict[str, Any]:
    try:
        data = json.loads((state_dir() / FILE_NAME).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    if not isinstance(data, dict):
        data = {}
    model = data.get("model")
    effort = data.get("effort")
    return {
        "model": model if model in MODELS else DEFAULT_MODEL,
        "effort": effort if effort in EFFORTS else DEFAULT_EFFORT,
    }


def save(settings: dict[str, Any]) -> None:
    folder = state_dir()
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / FILE_NAME
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({k: settings[k] for k in ("model", "effort")}, indent=2), encoding="utf-8")
    os.replace(tmp, path)
