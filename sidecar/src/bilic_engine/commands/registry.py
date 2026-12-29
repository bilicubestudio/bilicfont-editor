"""Command registry.

A command is a plain function `handler(session, **params) -> JSON-able result`,
registered with a dotted name ("font.open") and a parameter spec. The spec is
small on purpose: name -> (type, required, description). It is enough to validate
calls from the UI and to generate MCP tool schemas later.
"""

from __future__ import annotations

import inspect
from dataclasses import dataclass, field
from typing import Any, Callable

_JSON_TYPES: dict[type, Any] = {str: "string", int: "integer", float: "number", bool: "boolean", list: "array",
                                dict: "object", object: ["object", "string"]}


class EngineError(Exception):
    """An expected failure the caller should see (bad path, unknown glyph, ...)."""

    def __init__(self, message: str, code: str = "engine_error", data: dict | None = None):
        super().__init__(message)
        self.code = code
        self.data = data or {}


@dataclass(frozen=True)
class Param:
    type: type
    required: bool = True
    description: str = ""
    mcp: bool = True  # offered to MCP clients; False keeps a parameter for the app only


@dataclass
class Command:
    name: str
    handler: Callable[..., Any]
    description: str
    params: dict[str, Param] = field(default_factory=dict)
    mutates: bool = False
    mcp: bool = True  # offered to MCP clients as a tool

    def validate(self, params: dict[str, Any]) -> dict[str, Any]:
        unknown = set(params) - set(self.params)
        if unknown:
            raise EngineError(f"{self.name}: unknown parameter(s) {sorted(unknown)}", "invalid_params")
        clean = {}
        for name, spec in self.params.items():
            if name not in params or params[name] is None:
                if spec.required:
                    raise EngineError(f"{self.name}: missing parameter '{name}'", "invalid_params")
                continue
            value = params[name]
            ok = isinstance(value, spec.type) and not (spec.type is int and isinstance(value, bool))
            if spec.type is float and isinstance(value, int) and not isinstance(value, bool):
                ok, value = True, float(value)
            if not ok:
                raise EngineError(
                    f"{self.name}: parameter '{name}' must be {_JSON_TYPES.get(spec.type, spec.type.__name__)}",
                    "invalid_params",
                )
            clean[name] = value
        return clean

    def schema(self, for_mcp: bool = False) -> dict[str, Any]:
        params = {n: p for n, p in self.params.items() if p.mcp or not for_mcp}
        props: dict[str, Any] = {}
        for n, p in params.items():
            prop: dict[str, Any] = {"type": _JSON_TYPES.get(p.type, "string")}
            if p.description:
                prop["description"] = p.description
            if p.type is list:
                prop["items"] = {}
            props[n] = prop
        return {
            "type": "object",
            "properties": props,
            "required": [n for n, p in params.items() if p.required],
            "additionalProperties": False,
        }

    def describe(self) -> dict[str, Any]:
        """JSON Schema-style description, reused for MCP tool definitions."""
        return {"name": self.name, "description": self.description, "mutates": self.mutates, "params": self.schema()}


class Registry:
    def __init__(self) -> None:
        self._commands: dict[str, Command] = {}

    def add(self, cmd: Command) -> None:
        if cmd.name in self._commands:
            raise ValueError(f"command {cmd.name} registered twice")
        self._commands[cmd.name] = cmd

    def get(self, name: str) -> Command:
        try:
            return self._commands[name]
        except KeyError:
            raise EngineError(f"unknown command '{name}'", "method_not_found") from None

    def names(self) -> list[str]:
        return sorted(self._commands)

    def describe(self) -> list[dict[str, Any]]:
        return [self._commands[n].describe() for n in self.names()]

    def commands(self) -> list[Command]:
        return [self._commands[n] for n in self.names()]

    def call(self, session, name: str, params: dict[str, Any] | None = None) -> Any:
        cmd = self.get(name)
        if params is not None and not isinstance(params, dict):
            raise EngineError(f"{name}: params must be an object", "invalid_params")
        return cmd.handler(session, **cmd.validate(params or {}))


REGISTRY = Registry()


def command(name: str, description: str, /, mutates: bool = False, mcp: bool = True, **params: Param):
    """Register a handler: @command("font.open", "Open a font file", path=Param(str))."""

    def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
        sig = inspect.signature(fn)
        missing = set(params) - set(sig.parameters)
        if missing:
            raise TypeError(f"{name}: handler has no parameter(s) {sorted(missing)}")
        REGISTRY.add(Command(name, fn, description, dict(params), mutates, mcp))
        return fn

    return decorator
