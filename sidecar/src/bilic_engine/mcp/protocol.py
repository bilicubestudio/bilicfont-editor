"""Model Context Protocol server logic, independent of the transport.

Tools are the engine's own commands (the registry the app uses), so whatever an
AI does goes through the same validation, undo history and events as a click
in the app. Resources carry the type design skill pack and live font state;
prompts start the main workflows.

Only the standard library is used: the protocol is JSON-RPC 2.0, and the
transports (stdio, HTTP on localhost) are small.
"""

from __future__ import annotations

import json
import os
import re
import sys
import traceback
from pathlib import Path
from typing import Any

from .. import __version__
from ..commands import REGISTRY, EngineError, Session

PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
SERVER_INFO = {"name": "bilicfont-editor", "title": "BilicFont Editor", "version": __version__}
MAX_TEXT = 200_000

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603
RESOURCE_NOT_FOUND = -32002

INSTRUCTIONS = """\
BilicFont Editor is a font editor running on FontForge. Its tools edit fonts that may be open in the
user's editor window, live: the user sees every change and can undo it there (Ctrl+Z).

Design glyphs with the Design Spec and recipes (designkit_* tools), not by writing bezier
coordinates: the engine draws clean outlines from parts such as stems, bowls and arches.
Work in stages, render a proof (render_proof) and read qa_report after each change, and say
what you measured when you judge a glyph. Read skill://workflow first; the other skill://
resources hold type design knowledge and the recipe reference."""


def tool_name(command: str) -> str:
    return command.replace(".", "_")


def skills_dir() -> Path:
    override = os.environ.get("BILIC_SKILLS_DIR")
    if override:
        return Path(override)
    if getattr(sys, "frozen", False):  # packaged engine: skills ship next to the code
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent)) / "skills"
    # <sidecar>/src/bilic_engine/mcp/protocol.py -> <sidecar>/skills
    return Path(__file__).resolve().parents[3] / "skills"


def _skills() -> dict[str, dict[str, str]]:
    out = {}
    folder = skills_dir()
    for path in sorted(folder.glob("*.md")) if folder.is_dir() else []:
        text = path.read_text(encoding="utf-8")
        title = next((ln[2:].strip() for ln in text.splitlines() if ln.startswith("# ")), path.stem)
        paras = [p.strip() for p in text.split("\n\n") if p.strip() and not p.lstrip().startswith("#")]
        summary = paras[0].replace("\n", " ") if paras else ""
        out[path.stem] = {"title": title, "description": summary[:300], "text": text}
    return out


class McpError(Exception):
    def __init__(self, code: int, message: str, data: Any = None):
        super().__init__(message)
        self.code = code
        self.data = data


class McpServer:
    """Answers MCP requests for one engine session. Transports call `handle`."""

    def __init__(self, session: Session):
        self.session = session
        self._tools = {tool_name(c.name): c for c in REGISTRY.commands() if c.mcp}

    # -- dispatch -------------------------------------------------------------------

    def handle(self, message: Any, client: dict[str, Any] | None = None) -> Any:
        """Handle one JSON-RPC message (or a batch). Returns the response, or None for notifications."""
        if isinstance(message, list):
            replies = [r for r in (self.handle(m, client) for m in message) if r is not None]
            return replies or None
        if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
            return _error(None, INVALID_REQUEST, "invalid request")
        if "method" not in message:
            return None  # a response to something we never send
        msg_id = message.get("id")
        notification = "id" not in message
        method = message["method"]
        params = message.get("params") or {}
        try:
            if not isinstance(method, str) or not isinstance(params, dict):
                raise McpError(INVALID_REQUEST, "invalid request")
            result = self._dispatch(method, params, client if client is not None else {})
        except McpError as exc:
            return None if notification else _error(msg_id, exc.code, str(exc), exc.data)
        except Exception as exc:  # keep serving
            traceback.print_exc(file=sys.stderr)
            return None if notification else _error(msg_id, INTERNAL_ERROR, f"internal error: {exc}")
        if notification:
            return None
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    def _dispatch(self, method: str, params: dict[str, Any], client: dict[str, Any]) -> Any:
        if method.startswith("notifications/"):
            return None
        handler = {
            "initialize": self._initialize,
            "ping": lambda p, c: {},
            "tools/list": self._tools_list,
            "tools/call": self._tools_call,
            "resources/list": self._resources_list,
            "resources/templates/list": self._templates_list,
            "resources/read": self._resources_read,
            "prompts/list": self._prompts_list,
            "prompts/get": self._prompts_get,
            "logging/setLevel": lambda p, c: {},
        }.get(method)
        if handler is None:
            raise McpError(METHOD_NOT_FOUND, f"method not found: {method}")
        return handler(params, client)

    # -- lifecycle ------------------------------------------------------------------

    def _initialize(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        requested = params.get("protocolVersion")
        version = requested if requested in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0]
        info = params.get("clientInfo")
        if isinstance(info, dict):
            client["name"] = str(info.get("title") or info.get("name") or "AI client")[:80]
        self.session.emit("mcp.connected", origin="mcp", client=client.get("name", "AI client"))
        return {
            "protocolVersion": version,
            "capabilities": {
                "tools": {"listChanged": False},
                "resources": {"subscribe": False, "listChanged": False},
                "prompts": {"listChanged": False},
                "logging": {},
            },
            "serverInfo": SERVER_INFO,
            "instructions": INSTRUCTIONS,
        }

    def _origin(self, client: dict[str, Any]) -> dict[str, Any]:
        return {"origin": "mcp", "client": client.get("name", "AI client")}

    # -- tools --------------------------------------------------------------------------

    def _tools_list(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        tools = []
        for name, cmd in self._tools.items():
            description = cmd.description + (". Undoable in the app." if cmd.mutates else "")
            tools.append({
                "name": name,
                "title": cmd.name,
                "description": description,
                "inputSchema": cmd.schema(for_mcp=True),
                "annotations": {
                    "readOnlyHint": not cmd.mutates,
                    "destructiveHint": cmd.name == "font.close",
                    "idempotentHint": not cmd.mutates,
                    "openWorldHint": False,
                },
            })
        return {"tools": tools}

    def _tools_call(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        name = params.get("name")
        cmd = self._tools.get(name) if isinstance(name, str) else None
        if cmd is None:
            raise McpError(INVALID_PARAMS, f"unknown tool: {name}")
        args = params.get("arguments") or {}
        if not isinstance(args, dict):
            raise McpError(INVALID_PARAMS, "arguments must be an object")
        hidden = [k for k in args if k in cmd.params and not cmd.params[k].mcp]
        try:
            if hidden:
                raise EngineError(f"{cmd.name}: unknown parameter(s) {sorted(hidden)}", "invalid_params")
            result = self.session.call(cmd.name, args, self._origin(client))
        except EngineError as exc:
            self.session.emit("mcp.activity", **self._origin(client), tool=cmd.name, ok=False)
            detail = {"error": str(exc), "code": exc.code, **exc.data}
            return {"isError": True, "content": [{"type": "text", "text": json.dumps(detail, ensure_ascii=False)}]}
        self.session.emit("mcp.activity", **self._origin(client), tool=cmd.name, ok=True)
        return {"content": _content(result)}

    # -- resources ------------------------------------------------------------------------

    def _resources_list(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        resources = [
            {"uri": f"skill://{stem}", "name": stem, "title": s["title"], "description": s["description"],
             "mimeType": "text/markdown"}
            for stem, s in _skills().items()
        ]
        resources += [
            {"uri": "bilic://fonts", "name": "fonts", "title": "Open fonts",
             "description": "Fonts open in the engine, with their ids", "mimeType": "application/json"},
            {"uri": "bilic://designkit/reference", "name": "designkit-reference", "title": "Designkit reference",
             "description": "Built-in parts with their parameters, archetypes, Design Spec fields and recipe variables",
             "mimeType": "application/json"},
        ]
        return {"resources": resources}

    def _templates_list(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        return {"resourceTemplates": [
            {"uriTemplate": "bilic://font/{fontId}/info", "name": "font-info", "title": "Font info",
             "description": "Names, metrics and glyph count of an open font", "mimeType": "application/json"},
            {"uriTemplate": "bilic://font/{fontId}/designkit", "name": "font-designkit", "title": "Design Spec and recipes",
             "description": "The font's Design Spec, derived variables, recipes, parts and locked glyphs",
             "mimeType": "application/json"},
            {"uriTemplate": "bilic://font/{fontId}/qa", "name": "font-qa", "title": "QA report",
             "description": "Measured problems and scores for the font's glyphs", "mimeType": "application/json"},
        ]}

    def _resources_read(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        uri = params.get("uri")
        if not isinstance(uri, str):
            raise McpError(INVALID_PARAMS, "uri is required")
        origin = self._origin(client)
        if uri.startswith("skill://"):
            skill = _skills().get(uri[len("skill://"):])
            if not skill:
                raise McpError(RESOURCE_NOT_FOUND, f"resource not found: {uri}", {"uri": uri})
            return {"contents": [{"uri": uri, "mimeType": "text/markdown", "text": skill["text"]}]}
        if uri == "bilic://fonts":
            data = self.session.call("font.list", {}, origin)
        elif uri == "bilic://designkit/reference":
            data = _designkit_reference(self.session, origin)
        else:
            m = re.fullmatch(r"bilic://font/([^/]+)/(info|designkit|qa)", uri)
            if not m:
                raise McpError(RESOURCE_NOT_FOUND, f"resource not found: {uri}", {"uri": uri})
            command = {"info": "font.info", "designkit": "designkit.get", "qa": "qa.report"}[m.group(2)]
            try:
                data = self.session.call(command, {"fontId": m.group(1)}, origin)
            except EngineError as exc:
                raise McpError(RESOURCE_NOT_FOUND, str(exc), {"uri": uri}) from exc
        return {"contents": [{"uri": uri, "mimeType": "application/json", "text": _json(data)}]}

    # -- prompts ----------------------------------------------------------------------------

    def _prompts_list(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        return {"prompts": [
            {"name": name, "title": p["title"], "description": p["description"],
             "arguments": [{"name": a, "description": d, "required": r} for a, d, r in p["arguments"]]}
            for name, p in PROMPTS.items()
        ]}

    def _prompts_get(self, params: dict[str, Any], client: dict[str, Any]) -> dict[str, Any]:
        name = params.get("name")
        prompt = PROMPTS.get(name) if isinstance(name, str) else None
        if prompt is None:
            raise McpError(INVALID_PARAMS, f"unknown prompt: {name}")
        args = params.get("arguments") or {}
        if not isinstance(args, dict):
            raise McpError(INVALID_PARAMS, "arguments must be an object")
        values = {}
        for arg, _doc, required in prompt["arguments"]:
            value = args.get(arg)
            if required and not value:
                raise McpError(INVALID_PARAMS, f"missing argument: {arg}")
            values[arg] = str(value) if value else ""
        text = prompt["build"](values)
        return {"description": prompt["description"],
                "messages": [{"role": "user", "content": {"type": "text", "text": text}}]}


# -- helpers --------------------------------------------------------------------------------

def _error(msg_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": msg_id, "error": err}


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def _content(result: Any) -> list[dict[str, Any]]:
    """Tool output: PNGs as images, everything else as compact JSON text."""
    content: list[dict[str, Any]] = []
    if isinstance(result, dict) and isinstance(result.get("png"), str):
        result = dict(result)
        content.append({"type": "image", "data": result.pop("png"), "mimeType": result.pop("mimeType", "image/png")})
    text = _json(result)
    if len(text) > MAX_TEXT:
        text = text[:MAX_TEXT] + f"\n[truncated: {len(text)} characters in all; ask for fewer glyphs or fields]"
    content.insert(0, {"type": "text", "text": text})
    return content


def _designkit_reference(session: Session, origin: dict[str, Any]) -> dict[str, Any]:
    from ..designkit import spec as spec_mod

    parts = session.call("designkit.parts", {}, origin)["builtin"]
    return {
        "parts": parts,
        "archetypes": {k: v for k, v in spec_mod.ARCHETYPES.items()},
        "specFields": spec_mod.SPEC_FIELDS,
        "variables": sorted(spec_mod.derived_vars(spec_mod.spec_for_em(1000, "geometric-sans"), 1000)),
        "functions": ["min", "max", "abs", "round", "sqrt", "sin", "cos", "tan"],
        "note": "em-relative spec fields are fractions of 1000 units; the font's own em scales them.",
    }


def _design_new_font(v: dict[str, str]) -> str:
    target = f"the open font {v['fontId']}" if v.get("fontId") else "a new font (font_new)"
    return f"""Design a typeface in BilicFont Editor for this brief:

{v['brief']}

Work in {target}. Follow skill://workflow, and read skill://type-fundamentals and skill://dsl-reference first.

1. Restate the brief in a few lines: use, mood, character set. Pick the closest archetype
   (bilic://designkit/reference) and explain the choice.
2. designkit_start with that archetype, then adjust the Design Spec with designkit_setSpec until the
   control glyphs (H O n o) fit the brief. Render a proof (render_proof) and read qa_report after each change.
3. Show me the proof and wait for my approval before building more glyphs.
4. Then propagate by construction group (n -> h m u r; o -> c e b d p q; H -> E F L T I; O -> C;
   diagonals v w x z A V), writing recipes with designkit_setRecipe. Lock glyphs I approve (designkit_lock).
5. Check spacing with strings such as HOHOH nonon, then kerning (skill://spacing-kerning).

Change recipes and spec values, never raw coordinates, unless a small manual fix is the only way.
When you judge a glyph, quote the measurements from qa_report."""


def _critique(v: dict[str, str]) -> str:
    glyphs = f" Focus on: {v['glyphs']}." if v.get("glyphs") else ""
    return f"""Critique the glyphs of font {v['fontId']} in BilicFont Editor.{glyphs}

Use skill://critique-rubric. Render a proof (render_proof) and read the QA report (qa_report).
Name each problem with the glyph, what you see, the measured numbers, and the change you propose
(a Design Spec value or a recipe edit). Order the list by how much each problem hurts the text color
and rhythm. Do not change anything yet; wait for me to pick what to fix."""


def _space(v: dict[str, str]) -> str:
    return f"""Space and kern font {v['fontId']} in BilicFont Editor, following skill://spacing-kerning.

1. Set the sidebearings of the control glyphs H O n o first (glyph_setSidebearings or the spec's
   spacing values when the glyphs have recipes), then the rest by shape group.
2. Check with render_proof strings such as HHOHH, nnonn, HOHOH nonon and real words.
3. Kern only the pairs spacing cannot fix (font_kerning, kerning_set), starting with the priority list.
Report what you changed and show the final proof."""


def _masters(v: dict[str, str]) -> str:
    goal = v.get("goal") or "add a Bold master (wght 700) to this Regular, with SemiBold and Medium instances"
    return f"""Build a family of masters from font {v['fontId']} in BilicFont Editor, following skill://masters-interpolation.
Goal: {goal}

1. family_ofFont: if the font is not in a family yet, family_create with the axes the goal needs.
2. family_addMaster copies the default master to each new master (a new .sfd next to the font; ask the
   user for the folder if the font has never been saved). Then draw each new master by moving points only.
3. family_checkCompatibility after each master; family_fixCompatibility for start points, direction and
   order. Fix point-structure differences glyph by glyph.
4. family_preview at the masters, the middle of each axis and every instance, with real words; render_proof
   per master for the eye.
5. Add named instances with family_update, then family_save. Export (family_exportInstance,
   family_exportVariable) only when the user asks, to the path they choose.
Report the masters, the instances and any glyph that still does not interpolate."""


def _colors(v: dict[str, str]) -> str:
    goal = v.get("goal") or "a two-colour version of the capitals: the body in the text colour, a drop shadow in one colour"
    glyphs = v.get("glyphs") or "the glyphs the goal names"
    return f"""Make colour glyphs in font {v['fontId']} in BilicFont Editor, following skill://color-fonts.
Goal: {goal}
Glyphs: {glyphs}

1. color_info: the palettes and colour glyphs there are already. Keep what the user made unless the goal says otherwise.
2. color_setPalettes with as few colours as the goal needs (two to four), with clear contrast between them; add a
   second palette for dark backgrounds if the goal mentions them.
3. For each glyph: color_addLayer with copyOutline for the base layer, then a layer per extra part (shadow, inline,
   highlight), drawn on its layer glyph (A.color1, ...) with the glyph tools. Keep the same layer order in every
   glyph and the plain glyph as the fallback.
4. color_setLayerPaint only where the goal asks for gradients (they need COLR version 1).
5. Check each glyph with color_info and qa_measureGlyph on the layer glyphs; render_proof shows outlines only.
Export (font_export with colorFormat) only when the user asks, to the path they choose.
Report the palettes, the layers of each glyph and anything left to do."""


PROMPTS: dict[str, dict[str, Any]] = {
    "design_new_font": {
        "title": "Design a new typeface",
        "description": "Staged type design from a brief: spec, control glyphs, propagation, spacing",
        "arguments": [("brief", "What the typeface is for and how it should feel", True),
                      ("fontId", "An open font to work in; leave empty for a new font", False)],
        "build": _design_new_font,
    },
    "critique_glyphs": {
        "title": "Critique glyphs",
        "description": "Measured critique of a font's glyphs with proposed recipe or spec changes",
        "arguments": [("fontId", "The open font's id (see bilic://fonts)", True),
                      ("glyphs", "Glyph names to focus on, e.g. 'a e s'", False)],
        "build": _critique,
    },
    "space_font": {
        "title": "Space and kern a font",
        "description": "Sidebearings from the control glyphs, then kerning for the pairs that need it",
        "arguments": [("fontId", "The open font's id (see bilic://fonts)", True)],
        "build": _space,
    },
    "build_masters": {
        "title": "Build masters and instances",
        "description": "Turn a font into a family of compatible masters, with named instances, ready for a variable font",
        "arguments": [("fontId", "The open font's id (see bilic://fonts)", True),
                      ("goal", "Which masters and instances, e.g. 'Light 300 and Bold 700, instances every 100'", False)],
        "build": _masters,
    },
    "color_glyphs": {
        "title": "Make colour glyphs",
        "description": "Palettes and colour layers (and gradients) on chosen glyphs, with a plain fallback, for a COLR colour font",
        "arguments": [("fontId", "The open font's id (see bilic://fonts)", True),
                      ("goal", "What the colour design is, e.g. 'gold capitals with a dark red shadow'", False),
                      ("glyphs", "Which glyphs, e.g. 'A-Z' or 'the figures'", False)],
        "build": _colors,
    },
}
