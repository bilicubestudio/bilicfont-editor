"""Designkit, QA and proof commands (M4).

Every change to the design (spec, recipes, parts, locks) and the outlines it
rebuilds go into one undo step, so the UI, MCP clients and the AI agent can try
a change and take it back.
"""

from __future__ import annotations

import base64
import copy
from typing import Any

from ..designkit import proof as proof_mod
from ..designkit import qa as qa_mod
from ..designkit import spec as spec_mod
from ..designkit import store
from ..designkit.parts import describe as describe_parts
from ..designkit.recipes import (
    Builder,
    RecipeError,
    build_glyphs,
    build_order,
    dependents,
    parse_recipe,
    validate_part_def,
    validate_recipe,
)
from ..designkit.starter import STARTER
from ..model import vertical_metrics
from .glyph_commands import _commit, _restore, _snapshot
from .registry import EngineError, Param, command
from .session import OpenFont, Session
from .spacing_commands import Kerner


def _state(entry: OpenFont, required: bool = True) -> dict[str, Any] | None:
    state = store.load(entry.font)
    if state is None and required:
        raise EngineError("this font has no design spec yet; start one with designkit.start", "designkit_off")
    return state


def _vars(entry: OpenFont, state: dict[str, Any]) -> dict[str, float]:
    return spec_mod.derived_vars(state["spec"], entry.font.em)


def _fields(em: int) -> list[dict[str, Any]]:
    out = []
    for f in spec_mod.SPEC_FIELDS:
        f = dict(f)
        if f.pop("em", False):
            f["min"], f["max"], f["step"] = round(f["min"] * em), round(f["max"] * em), 1
        out.append(f)
    return out


def _summary(entry: OpenFont, state: dict[str, Any] | None) -> dict[str, Any]:
    if state is None:
        return {"enabled": False, "archetypes": sorted(spec_mod.ARCHETYPES), "fields": _fields(entry.font.em)}
    try:
        order = build_order(state["recipes"], state["parts"])
    except RecipeError:
        order = sorted(state["recipes"])
    return {
        "enabled": True,
        "archetype": state.get("archetype"),
        "spec": state["spec"],
        "vars": {k: round(v, 2) for k, v in _vars(entry, state).items()},
        "fields": _fields(entry.font.em),
        "archetypes": sorted(spec_mod.ARCHETYPES),
        "recipes": state["recipes"],
        "parts": state["parts"],
        "locked": state["locked"],
        "order": order,
        "history": entry.history(),
    }


def _apply(session: Session, entry: OpenFont, label: str, new_state: dict[str, Any],
           rebuild: str | set[str] | None) -> dict[str, Any]:
    """Store new_state, rebuild glyphs ("all", a set of changed glyphs plus their dependents, or None)
    and record it all as one undo step."""
    font, ff = entry.font, session.fontforge
    old_state = store.load(font)
    recipes, parts, locked = new_state["recipes"], new_state["parts"], set(new_state["locked"])
    try:
        order = build_order(recipes, parts)
    except RecipeError as exc:
        raise EngineError(str(exc), "invalid_recipe", {"glyph": exc.glyph}) from exc
    if rebuild == "all":
        targets = order
    elif rebuild:
        wanted = dependents(recipes, parts, set(rebuild))
        targets = [g for g in order if g in wanted]
    else:
        targets = []
    targets = [g for g in targets if g not in locked]

    before = {g: (_snapshot(font[g], "Fore"), font[g].unicode) for g in targets if g in font}
    old_metrics = (font.os2_xheight, font.os2_capheight)
    m = new_state["spec"]["metrics"]
    new_metrics = (m["xheight"], m["cap"])

    store.save(font, new_state)
    font.os2_xheight, font.os2_capheight = new_metrics
    errors: list[dict[str, str]] = []
    builder = Builder(ff, font, new_state, spec_mod.derived_vars(new_state["spec"], font.em))
    try:
        built, created = build_glyphs(builder, targets, lambda g, msg: errors.append({"glyph": g, "message": msg}))
    finally:
        builder.close()
    after = {g: (_snapshot(font[g], "Fore"), font[g].unicode) for g in built}
    created_info = [(g, font[g].unicode) for g in created]

    def undo() -> None:
        store.save(font, old_state)
        font.os2_xheight, font.os2_capheight = old_metrics
        for g in created:
            if g in font:
                font.removeGlyph(g)
        for g, (snap, u) in before.items():
            if g in font:
                _restore(session, entry, g, snap)
                font[g].unicode = u

    def redo() -> None:
        store.save(font, new_state)
        font.os2_xheight, font.os2_capheight = new_metrics
        for g, u in created_info:
            if g not in font:
                font.createChar(u, g)
        for g, (snap, u) in after.items():
            _restore(session, entry, g, snap)
            font[g].unicode = u

    _commit(session, entry, label, built, undo, redo)
    session.emit("font.changed", fontId=entry.id, dirty=True, fields=["designkit", "xHeight", "capHeight"])
    return {"built": built, "created": created, "errors": errors, "designkit": _summary(entry, new_state)}


# -- reading ------------------------------------------------------------------------

@command("designkit.get", "The font's Design Spec, recipes, defined parts, locked glyphs and the slider ranges",
         fontId=Param(str))
def designkit_get(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    return _summary(entry, _state(entry, required=False))


@command("designkit.parts", "The part library: built-in parts with their parameters, plus parts defined in the font",
         fontId=Param(str, False))
def designkit_parts(session: Session, fontId: str | None = None) -> dict[str, Any]:
    defined = {}
    if fontId:
        state = _state(session.get(fontId), required=False)
        defined = state["parts"] if state else {}
    return {"builtin": describe_parts(), "defined": defined}


# -- changing the design ----------------------------------------------------------------

@command(
    "designkit.start",
    "Give the font a Design Spec from an archetype (geometric-sans, grotesque, light-extended), scaled to its em. "
    "starter adds recipes for a basic Latin set (H O n o and their families) and builds them",
    mutates=True,
    fontId=Param(str), archetype=Param(str, False, "default geometric-sans"),
    starter=Param(bool, False, "add the starter recipes, default true"),
)
def designkit_start(session: Session, fontId: str, archetype: str | None = None, starter: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    archetype = archetype or "geometric-sans"
    if archetype not in spec_mod.ARCHETYPES:
        raise EngineError(f"unknown archetype '{archetype}'", "invalid_params", {"archetypes": sorted(spec_mod.ARCHETYPES)})
    old = _state(entry, required=False)
    state = store.new_state(spec_mod.spec_for_em(entry.font.em, archetype), archetype)
    if old:  # keep the font's own recipes and parts when switching archetype
        state.update(recipes=old["recipes"], parts=old["parts"], locked=old["locked"])
    if starter:
        for g, r in STARTER.items():
            state["recipes"].setdefault(g, copy.deepcopy(r))
    return _apply(session, entry, f"Start design ({archetype})", state, "all")


@command(
    "designkit.setSpec",
    "Change Design Spec values, e.g. {\"stems\": {\"vertical\": 90}, \"contrast\": 0.2} or {\"metrics.xheight\": 520}. "
    "Rebuilds every glyph that has a recipe and is not locked",
    mutates=True,
    fontId=Param(str), change=Param(dict), rebuild=Param(bool, False, "default true"),
)
def designkit_set_spec(session: Session, fontId: str, change: dict, rebuild: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    try:
        state["spec"] = spec_mod.merge_spec(state["spec"], change, entry.font.em)
    except ValueError as exc:
        raise EngineError(str(exc), "invalid_spec") from exc
    return _apply(session, entry, "Change design spec", state, "all" if rebuild else None)


@command(
    "designkit.setRecipe",
    "Create or replace a glyph's recipe (object, JSON or YAML text) and build it and the glyphs that use it. "
    "See designkit.parts for the part library",
    mutates=True,
    fontId=Param(str), glyph=Param(str), recipe=Param(object), build=Param(bool, False, "default true"),
)
def designkit_set_recipe(session: Session, fontId: str, glyph: str, recipe: Any, build: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    if not glyph or len(glyph) > 63 or any(c.isspace() for c in glyph):
        raise EngineError("invalid glyph name", "invalid_params")
    try:
        r = validate_recipe(glyph, parse_recipe(recipe), state["parts"])
        state["recipes"][glyph] = r
        build_order(state["recipes"], state["parts"])
        # Try it before changing anything, so a broken recipe leaves the font as it was.
        builder = Builder(session.fontforge, entry.font, state, _vars(entry, state))
        try:
            builder.shape(glyph)
        finally:
            builder.close()
    except RecipeError as exc:
        raise EngineError(str(exc), "invalid_recipe", {"glyph": exc.glyph or glyph}) from exc
    return _apply(session, entry, f"Recipe for {glyph}", state, {glyph} if build else None)


@command("designkit.removeRecipe", "Remove a glyph's recipe; the glyph keeps its current outline", mutates=True,
         fontId=Param(str), glyph=Param(str))
def designkit_remove_recipe(session: Session, fontId: str, glyph: str) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    if glyph not in state["recipes"]:
        raise EngineError(f"'{glyph}' has no recipe", "unknown_recipe")
    users = [g for g, r in state["recipes"].items() if g != glyph and glyph in str(r.get("parts"))]
    del state["recipes"][glyph]
    state["locked"] = [g for g in state["locked"] if g != glyph]
    result = _apply(session, entry, f"Remove recipe for {glyph}", state, None)
    result["usedBy"] = users
    return result


@command(
    "designkit.definePart",
    "Define a reusable part made of other parts, with named parameters and defaults, e.g. "
    "{\"params\": {\"top\": \"xheight\"}, \"parts\": [{\"part\": \"stem\", \"top\": \"top\"}]}. "
    "Glyphs that use it are rebuilt",
    mutates=True,
    fontId=Param(str), name=Param(str), definition=Param(dict),
)
def designkit_define_part(session: Session, fontId: str, name: str, definition: dict) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    try:
        state["parts"][name] = validate_part_def(name, definition, state["parts"])
        build_order(state["recipes"], state["parts"])
    except RecipeError as exc:
        raise EngineError(str(exc), "invalid_recipe") from exc
    users = {g for g, r in state["recipes"].items() if f"'{name}'" in str(r.get("parts"))}
    return _apply(session, entry, f"Define part {name}", state, users)


@command(
    "designkit.lock", "Lock glyphs so rebuilding leaves them alone (approved designs), or unlock them",
    mutates=True,
    fontId=Param(str), glyphs=Param(list), locked=Param(bool, False, "default true"),
)
def designkit_lock(session: Session, fontId: str, glyphs: list, locked: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    current = set(state["locked"])
    current = current | set(glyphs) if locked else current - set(glyphs)
    state["locked"] = sorted(current)
    return _apply(session, entry, ("Lock " if locked else "Unlock ") + ", ".join(glyphs[:3]), state, None)


@command(
    "designkit.build", "Rebuild glyphs from their recipes (all by default; named glyphs also rebuild the glyphs "
    "that use them). Locked glyphs are skipped",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, False),
)
def designkit_build(session: Session, fontId: str, glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    state = copy.deepcopy(_state(entry))
    unknown = [g for g in glyphs or [] if g not in state["recipes"]]
    if unknown:
        raise EngineError(f"no recipe for {unknown}", "unknown_recipe")
    return _apply(session, entry, "Build glyphs", state, set(glyphs) if glyphs else "all")


# -- QA and proofs ------------------------------------------------------------------------

def _metrics(entry: OpenFont, state: dict[str, Any] | None) -> tuple[dict[str, float], dict[str, float] | None]:
    if state:
        v = _vars(entry, state)
        return v, v
    font = entry.font
    vm = vertical_metrics(font)
    return {
        "ascender": float(font.ascent), "descender": float(-font.descent),
        "xheight": float(vm["xHeight"] or font.em * 0.5), "cap": float(vm["capHeight"] or font.em * 0.7),
        "overshoot": 0.0,
    }, None


@command(
    "qa.report",
    "Measure glyphs and list concrete problems: stem weights and curve thickness against the spec, heights and "
    "overshoot, sidebearings, kinks, validation, and ink density (colour) against similar glyphs. Fonts without a "
    "spec are compared with their n, o, H and O",
    fontId=Param(str), glyphs=Param(list, False, "default: every glyph with an outline or recipe"),
)
def qa_report(session: Session, fontId: str, glyphs: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    state = _state(entry, required=False)
    metrics, spec_vars = _metrics(entry, state)
    recipes = state["recipes"] if state else {}
    if glyphs is None and not state and len(list(entry.font.glyphs())) > 400:
        glyphs = [g.glyphname for g in entry.font.glyphs() if 0x20 < g.unicode < 0x7F]
    return qa_mod.report(entry.font, metrics, recipes, glyphs, spec_vars)


@command("qa.measureGlyph", "Raw measurements of one glyph (stems, thicknesses, extents, sidebearings, density)",
         fontId=Param(str), name=Param(str))
def qa_measure_glyph(session: Session, fontId: str, name: str) -> dict[str, Any]:
    entry = session.get(fontId)
    if name not in entry.font:
        raise EngineError(f"glyph '{name}' not found", "unknown_glyph")
    state = _state(entry, required=False)
    metrics, _ = _metrics(entry, state)
    return qa_mod.measure_glyph(entry.font, name, metrics, (state or {}).get("recipes", {}).get(name))


@command(
    "render.proof",
    "Render a proof sheet PNG (base64): control glyphs on metric lines, spacing strings, a paragraph and the glyph set",
    fontId=Param(str), strings=Param(list, False), paragraph=Param(str, False), glyphs=Param(list, False),
    width=Param(int, False, "pixels, default 1600"),
)
def render_proof(session: Session, fontId: str, strings: list | None = None, paragraph: str | None = None,
                 glyphs: list | None = None, width: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    width = width or proof_mod.WIDTH
    if not 400 <= width <= 4000:
        raise EngineError("width must be between 400 and 4000", "invalid_params")
    if strings is not None and (len(strings) > 20 or any(not isinstance(s, str) or len(s) > 200 for s in strings)):
        raise EngineError("up to 20 strings of up to 200 characters", "invalid_params")
    state = _state(entry, required=False)
    metrics, _ = _metrics(entry, state)
    if glyphs is None and state:
        glyphs = [g for g in build_order(state["recipes"], state["parts"]) if g in entry.font]
    elif glyphs is None and len(list(entry.font.glyphs())) > 300:
        glyphs = [g.glyphname for g in entry.font.glyphs() if 0x20 < g.unicode < 0x7F]
    kerner = Kerner(entry.font)
    out = proof_mod.render(entry.font, kerner.value, metrics, glyphs, strings, paragraph, width)
    png = out.pop("png")
    return {**out, "png": base64.b64encode(png).decode("ascii"), "mimeType": "image/png"}
