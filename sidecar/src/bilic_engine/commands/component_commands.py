"""Components (references to other glyphs) and anchors: add, move, remove, decompose; attach marks by anchor."""

from __future__ import annotations

from typing import Any

from ..model import decomposed_contours
from .glyph_commands import DEFAULT_LAYER, _commit, _glyph, _glyph_payload, _restore, _snapshot, _write
from .registry import EngineError, Param, command
from .session import OpenFont, Session

ANCHOR_TYPES = {"base", "mark", "basemark", "entry", "exit", "ligature"}
MARK_LOOKUP = "BilicFont mark"
MARK_SUBTABLE = "BilicFont mark-1"
MKMK_LOOKUP = "BilicFont mkmk"
MKMK_SUBTABLE = "BilicFont mkmk-1"


def _state(glyph) -> dict[str, Any]:
    """Everything these commands change: outline, components, anchors, width."""
    return {
        "outline": _snapshot(glyph, DEFAULT_LAYER),
        "refs": [(n, tuple(m)) for n, m, *_ in glyph.references],
        "anchors": [tuple(a) for a in glyph.anchorPoints],
    }


def _set_refs(glyph, refs: list) -> None:
    glyph.references = tuple(reversed([(n, tuple(m)) for n, m in refs]))  # FontForge reverses what it is given


def _apply(session: Session, entry: OpenFont, name: str, state: dict[str, Any]) -> None:
    _restore(session, entry, name, state["outline"])
    glyph = entry.font[name]
    _set_refs(glyph, state["refs"])
    glyph.anchorPoints = tuple(state["anchors"])


def _record(session: Session, entry: OpenFont, name: str, before: dict, label: str) -> dict[str, Any]:
    after = _state(entry.font[name])
    _commit(session, entry, f"{label} in {name}", [name],
            lambda: _apply(session, entry, name, before), lambda: _apply(session, entry, name, after))
    return _glyph_payload(entry, name, DEFAULT_LAYER)


def _uses(font, name: str, target: str, depth: int = 0) -> bool:
    """Whether glyph `name` contains `target` through its components, at any depth."""
    if name == target:
        return True
    if depth > 8 or name not in font:
        return False
    return any(_uses(font, ref, target, depth + 1) for ref, *_ in font[name].references)


def _check_components(font, name: str, components: Any) -> list[tuple[str, tuple]]:
    if not isinstance(components, list):
        raise EngineError("components must be a list of {glyph, transform}", "invalid_params")
    out = []
    for c in components:
        if not isinstance(c, dict) or not isinstance(c.get("glyph"), str):
            raise EngineError("each component needs a glyph name", "invalid_params")
        g = c["glyph"]
        if g not in font:
            raise EngineError(f"glyph '{g}' not found", "unknown_glyph", {"glyph": g})
        if _uses(font, g, name):
            raise EngineError(f"'{g}' contains '{name}', so it can't be its component", "invalid_params")
        m = c.get("transform", [1, 0, 0, 1, 0, 0])
        if not (isinstance(m, list) and len(m) == 6 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in m)):
            raise EngineError("transform must be six numbers [xx, xy, yx, yy, dx, dy]", "invalid_params")
        out.append((g, tuple(float(v) for v in m)))
    return out


@command(
    "glyph.setComponents",
    "Replace the components of a glyph: [{glyph, transform: [xx, xy, yx, yy, dx, dy]}], in order. Use it to move, "
    "scale or remove components; a glyph can't contain itself. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), components=Param(list, True, "[{glyph, transform}]"),
)
def glyph_set_components(session: Session, fontId: str, name: str, components: list) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    refs = _check_components(entry.font, name, components)
    before = _state(glyph)
    _set_refs(glyph, refs)
    return _record(session, entry, name, before, "Components")


def _anchors_of(font, name: str, matrix=(1, 0, 0, 1, 0, 0), depth: int = 0) -> list[tuple[str, str, float, float]]:
    """A glyph's anchors, its own and those its components bring, moved by `matrix`."""
    a, b, c, d, e, f = matrix
    glyph = font[name]
    out = [(n, t, a * x + c * y + e, b * x + d * y + f) for n, t, x, y, *_ in glyph.anchorPoints]
    if depth < 8:
        for ref, m, *_ in glyph.references:
            if ref in font:
                ra, rb, rc, rd, re_, rf = m
                composed = (ra * a + rb * c, ra * b + rb * d, rc * a + rd * c, rc * b + rd * d,
                            re_ * a + rf * c + e, re_ * b + rf * d + f)
                out += _anchors_of(font, ref, composed, depth + 1)
    return out


@command(
    "glyph.addComponent",
    "Add another glyph as a component. With no x/y it attaches by anchor when it can: a mark anchor of the new "
    "component lands on the base (or mark-to-mark) anchor of the same name already in the glyph, the last one "
    "added first, so stacked accents work; otherwise it goes at 0, 0. attachedTo names the anchor used",
    mutates=True,
    fontId=Param(str), name=Param(str), glyph=Param(str, True, "the glyph to add"),
    x=Param(float, False, "offset, font units"), y=Param(float, False, "offset, font units"),
)
def glyph_add_component(session: Session, fontId: str, name: str, glyph: str, x: float | None = None,
                        y: float | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    target = _glyph(entry, name)
    font = entry.font
    refs = [(n, tuple(m)) for n, m, *_ in target.references]
    _check_components(font, name, [{"glyph": glyph}])
    attached = None
    dx, dy = x or 0.0, y or 0.0
    if x is None and y is None:
        marks = {n: (ax, ay) for n, t, ax, ay in _anchors_of(font, glyph) if t == "mark"}
        # Bases from the glyph itself and its components, the most recently added component first.
        bases: list[tuple[str, float, float]] = []
        for ref, m in reversed(refs):
            bases += [(n, ax, ay) for n, t, ax, ay in _anchors_of(font, ref, m) if t in ("base", "basemark")]
        bases += [(n, ax, ay) for n, t, ax, ay, *_ in target.anchorPoints if t == "base"]
        for n, bx, by in bases:
            if n in marks:
                dx, dy, attached = bx - marks[n][0], by - marks[n][1], n
                break
    before = _state(target)
    _set_refs(target, refs + [(glyph, (1.0, 0.0, 0.0, 1.0, round(dx), round(dy)))])
    payload = _record(session, entry, name, before, "Add component")
    payload["attachedTo"] = attached
    return payload


@command(
    "glyph.decompose",
    "Decompose components into ordinary contours (in the foreground layer), so they can be edited: components: "
    "indices, default all. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), components=Param(list, False, "component indices, default all"),
)
def glyph_decompose(session: Session, fontId: str, name: str, components: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    font = entry.font
    refs = [(n, tuple(m)) for n, m, *_ in glyph.references]
    picked = sorted({i for i in components if isinstance(i, int)}) if components else list(range(len(refs)))
    if not refs or any(i < 0 or i >= len(refs) for i in picked):
        raise EngineError("no such component", "invalid_params", {"components": len(refs)})
    before = _state(glyph)
    added = [c for i in picked if refs[i][0] in font for c in decomposed_contours(font[refs[i][0]], refs[i][1])]
    _write(session, entry, name, DEFAULT_LAYER, before["outline"]["contours"] + added)
    glyph = entry.font[name]
    _set_refs(glyph, [r for i, r in enumerate(refs) if i not in picked])
    glyph.anchorPoints = tuple(before["anchors"])
    return _record(session, entry, name, before, "Decompose")


def _ensure_class(font, cls: str, stack: bool = False) -> None:
    """Make sure anchor class `cls` exists: in a mark-to-base lookup, or mark-to-mark (`stack`) for basemark anchors."""
    for lookup in font.gpos_lookups:
        for sub in font.getLookupSubtables(lookup):
            try:
                if cls in font.getLookupSubtableAnchorClasses(sub):
                    return
            except Exception:  # noqa: BLE001 - not an anchor subtable
                continue
    lookup, sub, kind, feature = (MKMK_LOOKUP, MKMK_SUBTABLE, "gpos_mark2mark", "mkmk") if stack else \
        (MARK_LOOKUP, MARK_SUBTABLE, "gpos_mark2base", "mark")
    if lookup not in font.gpos_lookups:
        font.addLookup(lookup, kind, (), ((feature, (("DFLT", ("dflt",)), ("latn", ("dflt",)))),))
        font.addLookupSubtable(lookup, sub)
    font.addAnchorClass(sub, cls)


@command(
    "glyph.setAnchors",
    "Replace the anchors of a glyph: [{name, type, x, y}], type base (on a base letter) or mark (on an accent), "
    "also basemark, entry, exit. A new anchor name gets its own class in a mark-to-base lookup (feature mark), "
    "so an accent with a mark anchor named like a letter's base anchor attaches to it. One undo step",
    mutates=True,
    fontId=Param(str), name=Param(str), anchors=Param(list, True, "[{name, type, x, y}]"),
)
def glyph_set_anchors(session: Session, fontId: str, name: str, anchors: list) -> dict[str, Any]:
    entry = session.get(fontId)
    glyph = _glyph(entry, name)
    points = []
    for a in anchors:
        if not isinstance(a, dict) or not isinstance(a.get("name"), str) or not a["name"].strip():
            raise EngineError("each anchor needs a name", "invalid_params")
        t = a.get("type", "base")
        if t not in ANCHOR_TYPES:
            raise EngineError(f"anchor type must be one of {sorted(ANCHOR_TYPES)}", "invalid_params")
        if not all(isinstance(a.get(k), (int, float)) and not isinstance(a.get(k), bool) for k in ("x", "y")):
            raise EngineError("anchor x and y must be numbers", "invalid_params")
        points.append((a["name"].strip(), t, float(a["x"]), float(a["y"])))
    before = _state(glyph)
    for n, t, *_ in points:
        _ensure_class(entry.font, n, stack=t == "basemark")
    try:
        glyph.anchorPoints = tuple(points)
    except Exception as err:  # noqa: BLE001 - FontForge refuses e.g. a type that doesn't fit the class
        glyph.anchorPoints = tuple(before["anchors"])
        raise EngineError(f"FontForge refused the anchors: {err}", "invalid_params") from err
    return _record(session, entry, name, before, "Anchors")


# -- accented glyphs built from components ---------------------------------------

# Spacing accents stand in for combining marks a font doesn't have (acute for U+0301 ...).
SPACING_ACCENT = {0x300: 0x60, 0x301: 0xB4, 0x302: 0x2C6, 0x303: 0x2DC, 0x304: 0xAF, 0x306: 0x2D8, 0x307: 0x2D9,
                  0x308: 0xA8, 0x30A: 0x2DA, 0x30B: 0x2DD, 0x30C: 0x2C7, 0x327: 0xB8, 0x328: 0x2DB}
# i and j drop their dot under an accent above, when the font has the dotless forms.
DOTLESS = {0x69: 0x131, 0x6A: 0x237}


def accent_parts(u: int) -> list[int]:
    """A letter and the combining marks it decomposes into (canonically, fully), or [] if it isn't one."""
    import unicodedata

    def full(c: int) -> list[int]:
        d = unicodedata.decomposition(chr(c))
        if not d or d.startswith("<"):
            return [c]
        parts = [int(x, 16) for x in d.split()]
        return full(parts[0]) + parts[1:]

    parts = full(u)
    # Only letters: a mark made of marks (U+0344) is not built.
    if len(parts) < 2 or not unicodedata.category(chr(parts[0])).startswith("L") or not all(unicodedata.category(chr(m)) == "Mn" for m in parts[1:]):
        return []
    return parts


def _stack_class(name: str) -> str:
    """The mark class a mark-to-mark anchor stacks: top_mkmk, mkmk_top and top all stack "top" accents."""
    for affix in ("_mkmk", ".mkmk", "mkmk_", "mkmk."):
        name = name.replace(affix, "")
    return name


def _bbox(font, name: str, dx: float = 0, dy: float = 0):
    x0, y0, x1, y1 = font[name].boundingBox()
    return None if x0 == x1 == y0 == y1 == 0 else (x0 + dx, y0 + dy, x1 + dx, y1 + dy)


def _plan(font, target: str, by_uni: dict[int, str]) -> dict[str, Any]:
    """How to build `target` from components: {refs, width, noAnchor} or {missing: [...]}."""
    import unicodedata

    glyph = font[target]
    parts = accent_parts(glyph.unicode) if glyph.unicode >= 0 else []
    if not parts:
        return {"skip": "not an accented letter"}
    base_u, marks = parts[0], parts[1:]
    above = lambda m: unicodedata.combining(chr(m)) >= 230  # noqa: E731
    if base_u in DOTLESS and above(marks[0]) and DOTLESS[base_u] in by_uni:
        base_u = DOTLESS[base_u]
    missing: list[str] = []
    base = by_uni.get(base_u)
    if base is None:
        missing.append(f"U+{base_u:04X} {chr(base_u)}")
    upper = unicodedata.category(chr(parts[0])) == "Lu"
    mark_names: list[str] = []
    for m in marks:
        name = by_uni.get(m) or by_uni.get(SPACING_ACCENT.get(m, -1))
        if name is None:
            missing.append(f"U+{m:04X}")
            continue
        # Capitals take the flatter .case accents when the font has them.
        mark_names.append(f"{name}.case" if upper and f"{name}.case" in font else name)
    if missing:
        return {"missing": missing}

    refs: list[tuple[str, tuple]] = [(base, (1.0, 0.0, 0.0, 1.0, 0.0, 0.0))]
    used: set[str] = set()  # anchor classes a mark already took from the letter
    no_anchor = False
    blank: list[str] = []  # accents with nothing drawn yet: placed when they are, by building again
    gap = round(font.em * 0.04)
    for m, mark in zip(marks, mark_names):
        own = {n: (ax, ay) for n, t, ax, ay in _anchors_of(font, mark) if t == "mark"}
        if not own and _bbox(font, mark) is None:
            blank.append(mark)
            refs.append((mark, (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)))
            continue
        found = None
        # The latest component first: an accent's mark-to-mark anchor carries the next accent up the stack.
        for ref, mat in reversed(refs):
            for n, t, ax, ay in _anchors_of(font, ref, mat):
                if t == "basemark" and _stack_class(n) in own:
                    found = (_stack_class(n), ax - own[_stack_class(n)][0], ay - own[_stack_class(n)][1])
                    break
                if t == "base" and n in own and n not in used:
                    found = (n, ax - own[n][0], ay - own[n][1])
                    break
            if found:
                break
        if found:
            used.add(found[0])
            dx, dy = found[1], found[2]
        else:
            # No anchors to go by: centre over the letter, then clear what is already there above or below it.
            no_anchor = True
            acc = _bbox(font, mark)
            letter = _bbox(font, base)
            dx = dy = 0.0
            if acc:
                cx = (letter[0] + letter[2]) / 2 if letter else font[base].width / 2
                dx = cx - (acc[0] + acc[2]) / 2
                boxes = [b for b in (_bbox(font, r, mt[4], mt[5]) for r, mt in refs) if b]
                ccc = unicodedata.combining(chr(m))
                if boxes and ccc >= 230:
                    top = max(b[3] for b in boxes)
                    dy = max(0.0, top + gap - acc[1])
                elif boxes and ccc in (218, 220, 222):
                    bottom = min(b[1] for b in boxes)
                    dy = min(0.0, bottom - gap - acc[3])
        refs.append((mark, (1.0, 0.0, 0.0, 1.0, float(round(dx)), float(round(dy)))))
    return {"refs": refs, "width": font[base].width, "noAnchor": no_anchor, "blank": blank}


def build_composites(session: Session, entry: OpenFont, names: list[str] | None,
                     only_ready: bool = False) -> tuple[dict[str, dict], dict[str, Any]]:
    """Build accented glyphs in place. Returns the state each changed glyph had before, and a report."""
    font = entry.font
    by_uni = {g.unicode: g.glyphname for g in font.glyphs() if g.unicode >= 0}
    explicit = names is not None
    if names is None:
        names = [g.glyphname for g in font.glyphs()
                 if g.unicode >= 0 and accent_parts(g.unicode) and not len(g.foreground)]
    report: dict[str, Any] = {"built": [], "noAnchor": [], "blankAccent": [], "missing": [], "skipped": []}
    before: dict[str, dict] = {}
    for name in names:
        if name not in font:
            raise EngineError(f"glyph '{name}' not found", "unknown_glyph", {"glyph": name})
        glyph = font[name]
        if len(glyph.foreground):
            report["skipped"].append({"glyph": name, "reason": "has its own outline"})
            continue
        plan = _plan(font, name, by_uni)
        if "skip" in plan:
            if explicit:
                report["skipped"].append({"glyph": name, "reason": plan["skip"]})
            continue
        if "missing" in plan:
            report["missing"].append({"glyph": name, "needs": plan["missing"]})
            continue
        # When glyphs are only being added, build just what their parts are already drawn for.
        if only_ready and any(not len(font[r].foreground) and not font[r].references for r, _ in plan["refs"]):
            continue
        if not explicit and glyph.references:
            # Rebuild a composite only when it was built from these same parts (accents drawn or moved since);
            # one made from other parts is the designer's own.
            have = [(r[0], tuple(round(v, 3) for v in r[1])) for r in glyph.references]
            want = [(r, tuple(round(v, 3) for v in m)) for r, m in plan["refs"]]
            if sorted(n for n, _ in have) != sorted(n for n, _ in want) or (
                    sorted(have) == sorted(want) and glyph.width == plan["width"]):
                continue
        before[name] = _with_width(_state(glyph), glyph)
        _set_refs(glyph, plan["refs"])
        glyph.width = plan["width"]
        report["built"].append(name)
        if plan["noAnchor"]:
            report["noAnchor"].append(name)
        if plan["blank"]:
            report["blankAccent"].append({"glyph": name, "accents": plan["blank"]})
    return before, report


def _with_width(state: dict[str, Any], glyph) -> dict[str, Any]:
    return {**state, "width": glyph.width}


def apply_states(session: Session, entry: OpenFont, states: dict[str, dict]) -> None:
    for n, s in states.items():
        if n in entry.font:
            _apply(session, entry, n, s)
            entry.font[n].width = s["width"]


def after_states(entry: OpenFont, names) -> dict[str, dict]:
    return {n: _with_width(_state(entry.font[n]), entry.font[n]) for n in names}


@command(
    "glyph.buildComposites",
    "Build accented letters (Á, ấ, ç ...) from their base letter and accent glyphs as components, placed by "
    "anchors: an accent's mark anchor lands on the letter's base anchor of the same name, and stacked accents ride "
    "on the accent below (its mark-to-mark anchor). Capitals use .case accents when present; i and j lose their "
    "dot under accents above. Without anchors an accent is centred above or below and listed in noAnchor. "
    "names: default every empty accented glyph; a glyph with its own outline is left alone. One undo step",
    mutates=True,
    fontId=Param(str), names=Param(list, False, "glyph names, default all empty accented glyphs"),
)
def glyph_build_composites(session: Session, fontId: str, names: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    if names is not None and not all(isinstance(n, str) for n in names):
        raise EngineError("names must be glyph names", "invalid_params")
    before, report = build_composites(session, entry, names)
    font = entry.font
    if before:
        after = {n: _with_width(_state(font[n]), font[n]) for n in before}
        built = list(before)
        _commit(session, entry, f"Build {len(built)} accented glyph{'s' if len(built) != 1 else ''}", built,
                lambda: apply_states(session, entry, before), lambda: apply_states(session, entry, after))
    report["history"] = entry.history()
    return report
