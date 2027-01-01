"""Engine commands as Claude tools, per role.

The agent works on one font, so `fontId` is left out of every schema and filled in when the tool
runs: the model cannot touch other open fonts. Family commands (M15) reach the other masters of that
font's family and no other family: `familyId` must be its family, and master font ids must be its masters.
Saving, opening and exporting files stay with the user (and MCP clients), as for single fonts. Tools run through Session.call with the "ai" origin,
which tags their events so the editor updates live and the user can undo each step.
"""

from __future__ import annotations

import json
from typing import Any

from ..commands import REGISTRY, EngineError, Session
from ..mcp.protocol import _skills, tool_name

ORIGIN = {"origin": "ai", "client": "BilicFont AI"}
MAX_RESULT_TEXT = 60_000

READ = [
    "font.info", "glyph.get", "designkit.get", "designkit.parts", "qa.report", "qa.measureGlyph",
    "render.proof", "font.preview", "font.kerning", "kerning.groups", "kerning.suggestGroups", "metrics.keys", "kerning.suggest", "family.get", "family.ofFont", "family.checkCompatibility", "family.preview", "font.validate", "font.problemChecks", "font.exportCheck", "glyph.dependents", "glyphs.compareLayers", "font.compare",
    "color.info", "fontInfo.get", "glyph.find", "glyph.select", "font.anchorPairs", "font.ligatures",
    "hints.get", "hints.private", "instr.get", "instr.tables", "hints.gridFit", "hints.hintedWidths", "hints.histogram",
    "math.get", "base.get", "jstf.get",
    "vmetrics.get", "vkern.get",
]
DESIGN = READ + [
    "designkit.start", "designkit.setSpec", "designkit.setRecipe", "designkit.removeRecipe",
    "designkit.definePart", "designkit.build", "glyph.setOutline", "glyph.setWidth",
    "glyph.setSidebearings", "glyph.fix", "glyph.pathOp", "glyphs.pathOp", "glyph.transform", "glyphs.transform", "glyphs.nonlinear", "glyphs.perspective", "glyph.knife", "glyph.erase", "glyph.brush", "shapes.regions", "shapes.build", "glyph.offset", "glyph.outlineStroke", "glyph.setComponents", "glyph.addComponent", "glyph.decompose", "glyph.pasteReference", "glyph.orderContours", "glyph.setDirection", "glyphs.canonical", "glyphs.copyLayer", "glyphs.clearLayer", "glyph.sameAs", "glyph.buildDuplicates", "glyph.setAnchors", "glyph.buildComposites", "glyph.setBackground", "guides.set", "svg.toContours", "font.addGlyphs", "glyph.create", "glyph.rename", "glyph.setUnicode", "glyph.duplicate", "glyph.delete", "glyph.setColor", "glyph.pasteOutline", "kerning.set", "kerning.remove", "kerning.removeAll", "kerning.setGroups", "kerning.setGroupPair", "kerning.setAt", "metrics.setKey", "metrics.update", "spacing.center", "spacing.setWidth", "spacing.setBearings", "spacing.fromControls", "kerning.applySuggestions", "family.create", "family.addMaster", "family.update", "family.fixCompatibility", "family.copyGlyph",
    "color.setPalettes", "color.addLayer", "color.removeLayer", "color.moveLayer", "color.setLayerColor",
    "color.setLayerPaint", "color.removeColor", "fontInfo.set",
    "style.changeWeight", "style.condenseExtend", "style.oblique", "style.italic", "style.changeXHeight",
    "style.changeGlyph",
    "style.smallCaps",
    "style.subSuper",
    "style.outline",
    "style.inline",
    "style.shadow",
    "glyphInfo.get",
    "glyphInfo.set",
    "glyph.replaceShapes", "glyph.replaceWithReference",
    "glyph.massRename", "glyph.applyNamelist", "glyph.detachUnicode",
    "font.addLayer", "font.removeLayer", "font.removeLookups", "font.merge", "font.interpolate",
    "hints.auto", "hints.set", "hints.clear", "hints.setManual", "instr.set", "instr.setTables", "instr.removeTables",
    "math.set", "base.set", "jstf.set",
    "vmetrics.set", "vmetrics.setAdvance", "vkern.set", "vkern.setClasses", "vkern.fromHKern", "vkern.removeAll",
]
ROLE_COMMANDS = {"orchestrator": READ, "designer": DESIGN, "critic": READ}

READ_SKILL = {
    "name": "read_skill",
    "description": "Read one of BilicFont's type design guides in full. Names: {names}.",
    "input_schema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"],
                     "additionalProperties": False},
}


def _schema(command: str) -> dict[str, Any]:
    schema = REGISTRY.get(command).schema(for_mcp=True)
    props = {k: v for k, v in schema["properties"].items() if k != "fontId"}
    return {**schema, "properties": props, "required": [r for r in schema["required"] if r != "fontId"]}


def engine_tools(role: str) -> list[dict[str, Any]]:
    tools = []
    for command in ROLE_COMMANDS[role]:
        cmd = REGISTRY.get(command)
        tools.append({"name": tool_name(command), "description": cmd.description, "input_schema": _schema(command)})
    names = ", ".join(sorted(_skills()))
    tools.append({**READ_SKILL, "description": READ_SKILL["description"].format(names=names)})
    return tools


def command_for(role: str, name: str) -> str | None:
    for command in ROLE_COMMANDS[role]:
        if tool_name(command) == name:
            return command
    return None


def validate(schema: dict[str, Any], args: Any) -> str | None:
    """Check a streamed tool input against its schema (eager streaming can deliver truncated input)."""
    if not isinstance(args, dict):
        return "input must be an object"
    missing = [r for r in schema.get("required", []) if r not in args]
    if missing:
        return f"missing required field(s) {missing}"
    if schema.get("additionalProperties") is False:
        extra = sorted(set(args) - set(schema.get("properties", {})))
        if extra:
            return f"unknown field(s) {extra}"
    return None


def run_engine_tool(session: Session, font_id: str, command: str, args: dict[str, Any]) -> tuple[list[dict], bool, Any]:
    """Run a command; returns (tool_result content blocks, is_error, raw result or error message)."""
    cmd = REGISTRY.get(command)
    hidden = [k for k in args if k in cmd.params and not cmd.params[k].mcp]
    try:
        if hidden or "fontId" in args:
            raise EngineError(f"unknown field(s) {sorted(hidden + (['fontId'] if 'fontId' in args else []))}",
                              "invalid_params")
        _check_family_scope(session, font_id, args)
        params = {**args, "fontId": font_id} if "fontId" in cmd.params else dict(args)
        result = session.call(command, params, ORIGIN)
    except EngineError as exc:
        return [{"type": "text", "text": f"{exc.code}: {exc}"}], True, str(exc)
    return result_blocks(result), False, result


def _check_family_scope(session: Session, font_id: str, args: dict[str, Any]) -> None:
    """Family commands may only reach the family of the agent's own font and its masters."""
    if "familyId" not in args and "fromFontId" not in args and "toFontIds" not in args:
        return
    from ..commands.family import family_of

    fam = family_of(session, font_id)
    if fam is None or args.get("familyId", fam.id) != fam.id:
        raise EngineError("this font's family only: call family_ofFont for its id (or family_create to start one)",
                          "invalid_params")
    masters = {m.font_id for m in fam.masters if m.font_id}
    ids = ([args["fromFontId"]] if "fromFontId" in args else []) + list(args.get("toFontIds") or [])
    outside = [i for i in ids if i not in masters]
    if outside:
        raise EngineError(f"not a master of this font's family: {outside}", "invalid_params")


def result_blocks(result: Any) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    if isinstance(result, dict) and isinstance(result.get("png"), str):
        result = dict(result)
        data = result.pop("png")
        media = result.pop("mimeType", "image/png")
        blocks.append({"type": "image", "source": {"type": "base64", "media_type": media, "data": data}})
    text = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    if len(text) > MAX_RESULT_TEXT:
        text = text[:MAX_RESULT_TEXT] + f"\n[truncated: {len(text)} characters; ask for fewer glyphs or fields]"
    return [{"type": "text", "text": text}] + blocks


def read_skill(name: Any) -> tuple[list[dict], bool]:
    skills = _skills()
    if not isinstance(name, str) or name not in skills:
        return [{"type": "text", "text": f"unknown skill; choose one of {sorted(skills)}"}], True
    return [{"type": "text", "text": skills[name]["text"]}], False


def skill_text(*names: str) -> str:
    skills = _skills()
    return "\n\n".join(skills[n]["text"] for n in names if n in skills)
