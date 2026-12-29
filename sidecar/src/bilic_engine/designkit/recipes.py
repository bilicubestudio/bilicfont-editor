"""Glyph recipes: validation, the dependency graph between glyphs, and building outlines.

A recipe (JSON, or YAML text when PyYAML is installed):

    {
      "unicode": 110, "class": "lower", "shape": "straight",
      "vars": {"right": "n_width - stem"},
      "parts": [
        {"part": "stem", "top": "xheight"},
        {"part": "arch", "width": "n_width"}
      ],
      "spacing": {"left": "straight", "right": "straight"}
    }

Each part entry names a part from the library (or a part defined in the font),
gives parameters that differ from the defaults, and may set "op" to "subtract"
or "intersect" to cut the parts before it. A "glyph" part reuses another glyph's
outline, which makes that glyph a dependency: it is built first, and rebuilding
it rebuilds this glyph too.
"""

from __future__ import annotations

from typing import Any, Callable

from ..model import contour_to_dict, contours_to_layer
from . import geometry as geo
from .expr import ExprError, evaluate
from .parts import LIBRARY, PartContext

CLASSES = ("upper", "lower", "figure", "punctuation", "space", "other")
SHAPES = ("straight", "round", "diagonal", "mixed", "none")
OPS = ("add", "subtract", "intersect")
SPACING_NAMES = {"straight": "sb_straight", "round": "sb_round", "diagonal": "sb_diagonal"}
MAX_DEPTH = 8


class RecipeError(ValueError):
    def __init__(self, glyph: str | None, message: str):
        super().__init__(f"{glyph}: {message}" if glyph else message)
        self.glyph = glyph
        self.message = message


def parse_recipe(source: Any) -> dict[str, Any]:
    """Accept a dict, or JSON/YAML text."""
    if isinstance(source, dict):
        return source
    if not isinstance(source, str):
        raise RecipeError(None, "a recipe must be an object or JSON/YAML text")
    import json

    try:
        data = json.loads(source)
    except ValueError:
        try:
            import yaml  # optional
        except ImportError:
            raise RecipeError(None, "the recipe is not valid JSON (YAML needs PyYAML)") from None
        try:
            data = yaml.safe_load(source)
        except yaml.YAMLError as exc:
            raise RecipeError(None, f"the recipe is not valid JSON or YAML: {exc}") from None
    if not isinstance(data, dict):
        raise RecipeError(None, "a recipe must be an object")
    return data


def _check_entries(glyph: str, entries: Any, parts: dict[str, Any], where: str) -> None:
    if not isinstance(entries, list):
        raise RecipeError(glyph, f"{where} must be a list of parts")
    for i, e in enumerate(entries):
        at = f"{where}[{i}]"
        if not isinstance(e, dict) or not isinstance(e.get("part"), str):
            raise RecipeError(glyph, f"{at} needs a 'part' name")
        name = e["part"]
        if e.get("op", "add") not in OPS:
            raise RecipeError(glyph, f"{at}: op must be one of {list(OPS)}")
        if name in LIBRARY:
            allowed = LIBRARY[name].params
            for k, v in e.items():
                if k in ("part", "op"):
                    continue
                if k not in allowed:
                    raise RecipeError(glyph, f"{at}: part '{name}' has no parameter '{k}' (has {sorted(allowed)})")
                spec = allowed[k]
                if spec.choices and v not in spec.choices:
                    raise RecipeError(glyph, f"{at}.{k} must be one of {list(spec.choices)}")
            for k, spec in allowed.items():
                if spec.default is None and k not in e:
                    raise RecipeError(glyph, f"{at}: part '{name}' needs '{k}'")
        elif name in parts:
            allowed_params = parts[name].get("params", {})
            for k in e:
                if k not in ("part", "op") and k not in allowed_params:
                    raise RecipeError(glyph, f"{at}: part '{name}' has no parameter '{k}'")
        else:
            raise RecipeError(glyph, f"{at}: unknown part '{name}'")


def validate_recipe(glyph: str, recipe: dict[str, Any], parts: dict[str, Any]) -> dict[str, Any]:
    allowed = {"unicode", "class", "shape", "vars", "parts", "spacing", "width", "note"}
    extra = set(recipe) - allowed
    if extra:
        raise RecipeError(glyph, f"unknown recipe field(s) {sorted(extra)}")
    u = recipe.get("unicode")
    if u is not None and (isinstance(u, bool) or not isinstance(u, int) or not 0 <= u <= 0x10FFFF):
        raise RecipeError(glyph, "unicode must be a code point")
    if recipe.get("class", "other") not in CLASSES:
        raise RecipeError(glyph, f"class must be one of {list(CLASSES)}")
    if recipe.get("shape", "mixed") not in SHAPES:
        raise RecipeError(glyph, f"shape must be one of {list(SHAPES)}")
    if not isinstance(recipe.get("vars", {}), dict):
        raise RecipeError(glyph, "vars must be an object of name: expression")
    _check_entries(glyph, recipe.get("parts", []), parts, "parts")
    spacing = recipe.get("spacing", {})
    if not isinstance(spacing, dict) or set(spacing) - {"left", "right"}:
        raise RecipeError(glyph, "spacing must be {left, right}")
    return recipe


def validate_part_def(name: str, definition: dict[str, Any], parts: dict[str, Any]) -> dict[str, Any]:
    if name in LIBRARY:
        raise RecipeError(None, f"'{name}' is a built-in part")
    if not name.replace("_", "").isalnum():
        raise RecipeError(None, "part names use letters, digits and _")
    if set(definition) - {"doc", "params", "parts"}:
        raise RecipeError(None, "a part definition has doc, params and parts")
    if not isinstance(definition.get("params", {}), dict):
        raise RecipeError(None, "params must be an object of name: default")
    _check_entries(f"part {name}", definition.get("parts", []), {**parts, name: definition}, "parts")
    return definition


# -- dependencies --------------------------------------------------------------------

def _refs(entries: list, parts: dict[str, Any], seen: frozenset = frozenset()) -> set[str]:
    out: set[str] = set()
    for e in entries:
        if e["part"] == "glyph" and isinstance(e.get("name"), str):
            out.add(e["name"])
        elif e["part"] in parts and e["part"] not in seen:
            out |= _refs(parts[e["part"]].get("parts", []), parts, seen | {e["part"]})
    return out


def dependencies(recipes: dict[str, dict], parts: dict[str, Any]) -> dict[str, set[str]]:
    return {g: _refs(r.get("parts", []), parts) for g, r in recipes.items()}


def build_order(recipes: dict[str, dict], parts: dict[str, Any]) -> list[str]:
    deps = dependencies(recipes, parts)
    order: list[str] = []
    state: dict[str, int] = {}

    def visit(g: str, path: list[str]) -> None:
        if state.get(g) == 2:
            return
        if state.get(g) == 1:
            raise RecipeError(g, "circular reference: " + " -> ".join(path + [g]))
        state[g] = 1
        for d in sorted(deps.get(g, ())):
            if d in recipes:
                visit(d, path + [g])
        state[g] = 2
        order.append(g)

    for g in sorted(recipes):
        visit(g, [])
    return order


def dependents(recipes: dict[str, dict], parts: dict[str, Any], names: set[str]) -> set[str]:
    deps = dependencies(recipes, parts)
    out = set(names)
    changed = True
    while changed:
        changed = False
        for g, ds in deps.items():
            if g not in out and ds & out:
                out.add(g)
                changed = True
    return out


# -- building -------------------------------------------------------------------------

def _drop_zero_lines(contour: dict[str, Any]) -> dict[str, Any]:
    """Remove on-curve points that repeat the point before them with nothing in between.

    Rounding can collapse two nearby points into one place; the zero-length line left
    behind makes FontForge report the contour as self-intersecting.
    """
    points = contour["points"]
    out: list[dict[str, Any]] = []
    for p in points:
        if out and "type" in p and "type" in out[-1] and (p["x"], p["y"]) == (out[-1]["x"], out[-1]["y"]):
            continue
        out.append(p)
    if contour.get("closed", True) and len(out) > 2 and "type" in out[0] and "type" in out[-1] \
            and (out[0]["x"], out[0]["y"]) == (out[-1]["x"], out[-1]["y"]):
        out.pop()
    return {**contour, "points": out}


class Builder:
    def __init__(self, ff, font, state: dict[str, Any], names: dict[str, float]):
        self.ff = ff
        self.font = font
        self.state = state
        self.parts = state.get("parts", {})
        self.recipes = state.get("recipes", {})
        self.base_names = names
        self.booleans = geo.Booleans(ff, font.em)
        self.cache: dict[str, geo.Shape] = {}

    def close(self) -> None:
        self.booleans.close()

    # Shapes of other glyphs, normalized so the ink starts at x = 0.
    def glyph_shape(self, name: str) -> geo.Shape:
        if name in self.cache:
            return self.cache[name]
        if name not in self.font:
            raise RecipeError(name, "referenced glyph does not exist and has no recipe")
        shape = geo.from_layer(self.font[name].foreground)
        return self._normalize(shape)

    @staticmethod
    def _normalize(shape: geo.Shape) -> geo.Shape:
        box = geo.bounds(shape)
        if box is None:
            return shape
        return geo.transform(shape, (1, 0, 0, 1, -box[0], 0))

    def _run(self, glyph: str, entries: list, names: dict[str, float], depth: int) -> geo.Shape:
        if depth > MAX_DEPTH:
            raise RecipeError(glyph, "parts are nested too deeply")
        ctx = PartContext(names, self.booleans, self.glyph_shape)
        acc: geo.Shape = []
        for i, e in enumerate(entries):
            name = e["part"]
            try:
                if name in LIBRARY:
                    pdef = LIBRARY[name]
                    args: dict[str, Any] = {}
                    for k, spec in pdef.params.items():
                        v = e.get(k, spec.default)
                        if spec.choices or spec.text:
                            args[k] = v
                        elif k == "points":
                            args[k] = [[evaluate(c, names) for c in pt] for pt in v]
                        else:
                            args[k] = evaluate(v, names)
                    shape = pdef.build(ctx, args)
                else:
                    definition = self.parts[name]
                    local = dict(names)
                    for k, default in definition.get("params", {}).items():
                        local[k] = evaluate(e.get(k, default), names)
                    shape = self._run(glyph, definition.get("parts", []), local, depth + 1)
            except ExprError as exc:
                raise RecipeError(glyph, f"parts[{i}] ({name}): {exc}") from None
            op = e.get("op", "add")
            if op == "add":
                acc = acc + shape
            elif op == "subtract":
                acc = self.booleans.subtract(acc, shape)
            else:
                acc = self.booleans.intersect(acc, shape)
        return acc

    def names_for(self, glyph: str, recipe: dict[str, Any]) -> dict[str, float]:
        names = dict(self.base_names)
        for k, v in recipe.get("vars", {}).items():
            if not isinstance(k, str) or not k.isidentifier():
                raise RecipeError(glyph, f"invalid variable name {k!r}")
            try:
                names[k] = evaluate(v, names)
            except ExprError as exc:
                raise RecipeError(glyph, f"vars.{k}: {exc}") from None
        return names

    def shape(self, glyph: str) -> tuple[geo.Shape, dict[str, float]]:
        recipe = self.recipes[glyph]
        names = self.names_for(glyph, recipe)
        raw = self._run(glyph, recipe.get("parts", []), names, 0)
        shape = self._normalize(self.booleans.union(raw))
        self.cache[glyph] = shape
        return shape, names

    def _sidebearing(self, glyph: str, recipe: dict, side: str, names: dict[str, float]) -> float:
        default = {"straight": "straight", "round": "round", "diagonal": "diagonal",
                   "mixed": "straight" if side == "left" else "round", "none": "straight"}[recipe.get("shape", "mixed")]
        v = recipe.get("spacing", {}).get(side, default)
        if isinstance(v, str) and v in SPACING_NAMES:
            v = SPACING_NAMES[v]
        try:
            return evaluate(v, names)
        except ExprError as exc:
            raise RecipeError(glyph, f"spacing.{side}: {exc}") from None

    def build(self, glyph: str) -> bool:
        """Build one glyph into the font. Returns True when the glyph was created."""
        recipe = self.recipes[glyph]
        shape, names = self.shape(glyph)
        created = False
        if glyph not in self.font:
            u = recipe.get("unicode")
            self.font.createChar(u if u is not None else -1, glyph)
            created = True
        g = self.font[glyph]
        if recipe.get("unicode") is not None and g.unicode != recipe["unicode"]:
            g.unicode = recipe["unicode"]

        lsb = self._sidebearing(glyph, recipe, "left", names)
        rsb = self._sidebearing(glyph, recipe, "right", names)
        scratch = self.booleans.font.createChar(-1, f"out-{glyph}")
        scratch.foreground = geo.to_layer(self.ff, geo.transform(shape, (1, 0, 0, 1, lsb, 0)))
        if shape:
            scratch.removeOverlap()
            scratch.correctDirection()
            scratch.addExtrema()
            scratch.round()
            scratch.correctDirection()
        contours = [_drop_zero_lines(contour_to_dict(c)) for c in scratch.foreground]
        box = scratch.boundingBox()
        self.booleans.font.removeGlyph(scratch.glyphname)

        quadratic = bool(g.layers["Fore"].is_quadratic)
        g.layers["Fore"] = contours_to_layer(self.ff, contours, quadratic)
        if "width" in recipe:
            try:
                width = evaluate(recipe["width"], names)
            except ExprError as exc:
                raise RecipeError(glyph, f"width: {exc}") from None
        elif shape:
            width = box[2] + rsb
        else:
            width = names["xheight"] * 0.5
        g.width = max(0, round(width))
        return created


def build_glyphs(builder: Builder, names: list[str], on_error: Callable[[str, str], None]) -> tuple[list[str], list[str]]:
    built, created = [], []
    for g in names:
        try:
            if builder.build(g):
                created.append(g)
            built.append(g)
        except RecipeError as exc:
            on_error(g, exc.message)
    return built, created
