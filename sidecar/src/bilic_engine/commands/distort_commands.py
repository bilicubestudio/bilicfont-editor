"""Non-linear transform, perspective and text outlines (M19.4).

glyphs.nonlinear   x and y formulas for every point (FontForge's expression language), one undo step.
glyphs.perspective the glyphs tilted back and turned, seen from a viewer at a distance: the same projection worked
                   out as a formula, so FontForge refits the curves as it does for any formula.
system.fonts       the fonts installed on this computer, for Insert text outlines.
glyph.insertText   a line (or lines) of text set in an installed font or another open font, as outlines in a glyph.

Components cannot bend, so glyphs.nonlinear and glyphs.perspective turn the components of the glyphs they change into
outlines first; undo brings the components back."""

from __future__ import annotations

import builtins
import math
import os
import sys
from pathlib import Path
from typing import Any

from .component_commands import _apply as _apply_outline, _state as _outline_state
from .glyph_commands import _commit, _glyph, _restore, _snapshot, contour_to_dict
from .registry import EngineError, Param, command
from .session import OpenFont, Session
from .spacing_commands import Kerner

MAX_FORMULA = 500
MAX_TEXT = 500
MAX_PREVIEW = 3
FONT_EXT = {".ttf", ".otf", ".ttc", ".otc", ".pfb", ".pfa", ".dfont", ".woff", ".woff2"}
LIMIT = 1e6  # a point further than this from the origin means the formula ran away


# --- shared --------------------------------------------------------------------------------------------------------

def _names(entry: OpenFont, glyphs: list) -> list[str]:
    names = list(dict.fromkeys(n for n in glyphs if isinstance(n, str)))
    if not names:
        raise EngineError("glyphs must name at least one glyph", "invalid_params")
    for n in names:
        _glyph(entry, n)
    return names


def _state(glyph) -> dict[str, Any]:
    return {**_outline_state(glyph), "background": _snapshot(glyph, "Back"), "width": glyph.width}


def _put(session: Session, entry: OpenFont, name: str, st: dict[str, Any]) -> None:
    _apply_outline(session, entry, name, st)
    _restore(session, entry, name, st["background"])
    entry.font[name].width = st["width"]


def _layer_bad(layer) -> bool:
    for c in layer:
        for p in c:
            if not (math.isfinite(p.x) and math.isfinite(p.y)) or abs(p.x) > LIMIT or abs(p.y) > LIMIT:
                return True
    return False


def _flat(after: tuple, before: tuple) -> bool:
    """An outline that had both width and height and lost one of them."""
    had = before[2] - before[0] >= 1 and before[3] - before[1] >= 1
    return had and (after[2] - after[0] < 1 or after[3] - after[1] < 1)


def _contours(glyph, layer: str = "Fore") -> list[dict]:
    return [contour_to_dict(c) for c in glyph.layers[layer]]


def _distort(session: Session, entry: OpenFont, names: list[str], label: str, formula, background: bool,
             round_: bool, dry_run: bool) -> dict[str, Any]:
    """formula(glyph) -> (x expression, y expression) for that glyph. Components become outlines first."""
    font = entry.font
    all_names = names
    if dry_run:  # the preview needs only the first glyphs
        names = names[:MAX_PREVIEW]
    before = {n: _state(font[n]) for n in names}
    unlinked: list[str] = []
    preview = []
    try:
        for n in names:
            g = font[n]
            if g.references:
                g.unlinkRef()
                unlinked.append(n)
            xe, ye = formula(g)
            shown = len(preview) < MAX_PREVIEW
            if shown:
                item = {"name": n, "width": g.width, "before": _contours(g)}
            box0 = g.boundingBox()
            try:
                g.nltransform(xe, ye)
            except TypeError as e:
                raise EngineError("the formula can't be read: check the brackets and the names in it",
                                  "invalid_params") from e
            if _layer_bad(g.foreground):
                raise EngineError(f"the formula gives no usable number for some points of {n} (for example log(0), "
                                  "a division by 0, or a point sent very far away)", "invalid_params", {"glyph": n})
            box1 = g.boundingBox()
            if _flat(box1, box0):
                raise EngineError(f"the formula flattens {n} to a line: check it for a value that can't be worked out "
                                  "(FontForge uses 0 there, for example for log(0))", "invalid_params", {"glyph": n})
            if background and not g.background.isEmpty():
                bg = g.background
                bg.nltransform(xe, ye)
                if _layer_bad(bg):
                    raise EngineError(f"the formula gives no usable number for the background of {n}",
                                      "invalid_params", {"glyph": n})
                if round_:
                    bg.round()
                g.background = bg
            if round_:
                g.round()
            if shown:
                item["after"] = _contours(g)
                preview.append(item)
    except Exception:
        for n, st in before.items():
            _put(session, entry, n, st)
        raise
    result = {"glyphs": all_names, "components": unlinked, "preview": preview}
    if dry_run:
        for n, st in before.items():
            _put(session, entry, n, st)
        result["components"] = [n for n in all_names if font[n].references]
        return result
    after = {n: _state(font[n]) for n in names}

    def undo() -> None:
        for n, st in before.items():
            if n in entry.font:
                _put(session, entry, n, st)

    def redo() -> None:
        for n, st in after.items():
            if n in entry.font:
                _put(session, entry, n, st)

    who = names[0] if len(names) == 1 else f"{len(names)} glyphs"
    _commit(session, entry, f"{label} {who}", names, undo, redo)
    return {**result, "history": entry.history()}


def _formula(text: Any, axis: str) -> str:
    if not isinstance(text, str) or not text.strip():
        raise EngineError(f"{axis} needs a formula (x or y alone leaves it as it is)", "invalid_params")
    text = text.strip()
    if len(text) > MAX_FORMULA:
        raise EngineError(f"{axis}: the formula is longer than {MAX_FORMULA} characters", "invalid_params")
    return text


# --- non-linear ----------------------------------------------------------------------------------------------------

@command(
    "glyphs.nonlinear",
    "Move every point of whole glyphs by formulas, one undo step. x and y are formulas in x and y (the point's "
    "position in font units) with + - * / ^ (power), brackets, comparisons and ?: , and sin cos tan log exp sqrt abs "
    "rint floor ceil; for example x + y/5 slants, x + sin(y/100)*30 waves. Curves are refitted. Components become "
    "outlines first. background: change the background layer too. round: whole units (default true). dryRun: "
    "change nothing and return before/after outlines of the first glyphs as preview",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, True, "glyph names"), x=Param(str, False, "default x"),
    y=Param(str, False, "default y"), background=Param(bool, False, "default false"),
    round=Param(bool, False, "default true"), dryRun=Param(bool, False, "default false"),
)
def glyphs_nonlinear(session: Session, fontId: str, glyphs: list, x: str = "x", y: str = "y",
                     background: bool = False, round: bool = True, dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    names = _names(entry, glyphs)
    xe, ye = _formula(x, "x"), _formula(y, "y")
    if xe.replace(" ", "") == "x" and ye.replace(" ", "") == "y":
        raise EngineError("x and y as they are leave the glyphs unchanged", "nothing_to_do")
    return _distort(session, entry, names, "Non-linear transform", lambda g: (xe, ye), background, round, dryRun)


# --- perspective ---------------------------------------------------------------------------------------------------

def _n(v: float) -> str:
    """A number FontForge's expressions read: fixed point, a negative one as (0-v)."""
    s = f"{abs(v):.10f}".rstrip("0").rstrip(".") or "0"
    return f"(0-{s})" if v < 0 else s


def perspective_formula(tilt: float, turn: float, distance: float, cx: float, cy: float) -> tuple[str, str]:
    """The glyph turned about the horizontal axis through (cx, cy) by tilt degrees (top going back), then about the
    vertical axis by turn degrees (right side going back), seen from distance units in front of the page."""
    sa, ca = math.sin(math.radians(tilt)), math.cos(math.radians(tilt))
    sb, cb = math.sin(math.radians(turn)), math.cos(math.radians(turn))
    X, Y = f"(x-{_n(cx)})", f"(y-{_n(cy)})"
    den = f"({_n(distance)}+{X}*{_n(sb)}+{Y}*{_n(sa * cb)})"
    xe = f"{_n(cx)}+({X}*{_n(cb)}-{Y}*{_n(sa * sb)})*{_n(distance)}/{den}"
    ye = f"{_n(cy)}+{Y}*{_n(ca)}*{_n(distance)}/{den}"
    return xe, ye


def _depth_ok(box: tuple, tilt: float, turn: float, distance: float, cx: float, cy: float) -> bool:
    """Every corner of the box stays well in front of the viewer (the projection is a plane, so corners suffice)."""
    sa = math.sin(math.radians(tilt))
    sb, cb = math.sin(math.radians(turn)), math.cos(math.radians(turn))
    x0, y0, x1, y1 = box
    return all(distance + (x - cx) * sb + (y - cy) * sa * cb > distance * 0.1 for x in (x0, x1) for y in (y0, y1))


@command(
    "glyphs.perspective",
    "Tilt and turn whole glyphs in perspective, one undo step. tilt: degrees the top goes back (negative: comes "
    "forward), turn: degrees the right side goes back, between -80 and 80. distance: how far the viewer is, in font "
    "units (default twice the em; nearer is stronger). origin: center (each glyph's outline centre, default) or "
    "baseline (the outline's middle on the baseline). Curves are refitted; components become outlines first. "
    "background, round (default true) and dryRun as for glyphs.nonlinear",
    mutates=True,
    fontId=Param(str), glyphs=Param(list, True, "glyph names"), tilt=Param(float, False, "degrees"),
    turn=Param(float, False, "degrees"), distance=Param(float, False, "font units"),
    origin=Param(str, False, "center or baseline"), background=Param(bool, False, "default false"),
    round=Param(bool, False, "default true"), dryRun=Param(bool, False, "default false"),
)
def glyphs_perspective(session: Session, fontId: str, glyphs: list, tilt: float = 0, turn: float = 0,
                       distance: float | None = None, origin: str = "center", background: bool = False,
                       round: bool = True, dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    names = _names(entry, glyphs)
    for label, v in (("tilt", tilt), ("turn", turn)):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or abs(v) > 80:
            raise EngineError(f"{label} is between -80 and 80 degrees", "invalid_params")
    if tilt == 0 and turn == 0:
        raise EngineError("a tilt or a turn is needed", "nothing_to_do")
    em = entry.font.em
    d = 2.0 * em if distance is None else distance
    if isinstance(d, bool) or not isinstance(d, (int, float)) or not math.isfinite(d) or d < em * 0.25 or d > em * 1000:
        raise EngineError(f"distance is between {em // 4} and {em * 1000} units", "invalid_params")
    if origin not in ("center", "baseline"):
        raise EngineError("origin is center or baseline", "invalid_params")

    def formula(g):
        box = g.boundingBox()
        if box == (0, 0, 0, 0) and g.foreground.isEmpty():
            return "x", "y"
        cx = (box[0] + box[2]) / 2
        cy = (box[1] + box[3]) / 2 if origin == "center" else 0.0
        boxes = [box] + ([g.background.boundingBox()] if background and not g.background.isEmpty() else [])
        if not all(_depth_ok(b, tilt, turn, d, cx, cy) for b in boxes):
            raise EngineError(f"{g.glyphname} would pass behind the viewer: make the distance bigger or the angles "
                              "smaller", "invalid_params", {"glyph": g.glyphname})
        return perspective_formula(tilt, turn, d, cx, cy)

    return _distort(session, entry, names, "Perspective", formula, background, round, dryRun)


# --- installed fonts -----------------------------------------------------------------------------------------------

_FONT_LIST: list[dict[str, Any]] | None = None


def _font_dirs() -> list[Path]:
    home = Path.home()
    if sys.platform == "win32":
        win = Path(os.environ.get("WINDIR", "C:/Windows"))
        local = Path(os.environ.get("LOCALAPPDATA", home / "AppData/Local"))
        return [win / "Fonts", local / "Microsoft/Windows/Fonts"]
    if sys.platform == "darwin":
        return [Path("/System/Library/Fonts"), Path("/Library/Fonts"), home / "Library/Fonts"]
    return [Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), home / ".local/share/fonts", home / ".fonts"]


def _describe(path: Path) -> list[dict[str, Any]]:
    from fontTools.ttLib import TTCollection, TTFont

    def info(f, index: int | None) -> dict[str, Any] | None:
        if "name" not in f:
            return None
        name = f["name"]
        fam = name.getDebugName(16) or name.getDebugName(1)
        style = name.getDebugName(17) or name.getDebugName(2) or "Regular"
        if not fam:
            return None
        return {"path": str(path), "index": index, "family": fam, "style": style,
                "name": name.getDebugName(4) or f"{fam} {style}"}

    ext = path.suffix.lower()
    try:
        if ext in (".ttc", ".otc"):
            coll = TTCollection(str(path), lazy=True)
            return [x for i, f in enumerate(coll.fonts) if (x := info(f, i))]
        if ext in (".ttf", ".otf", ".woff", ".woff2"):
            x = info(TTFont(str(path), lazy=True, fontNumber=0), None)
            return [x] if x else []
    except Exception:
        return []
    stem = path.stem  # Type 1 and others: no name table to read cheaply
    return [{"path": str(path), "index": None, "family": stem, "style": "", "name": stem}]


def installed_fonts(refresh: bool = False) -> list[dict[str, Any]]:
    global _FONT_LIST
    if _FONT_LIST is None or refresh:
        seen: set[str] = set()
        out: list[dict[str, Any]] = []
        for d in _font_dirs():
            if not d.is_dir():
                continue
            for p in sorted(d.rglob("*")):
                if p.suffix.lower() not in FONT_EXT or not p.is_file() or str(p).lower() in seen:
                    continue
                seen.add(str(p).lower())
                out.extend(_describe(p))
        plain = ("regular", "normal", "book", "roman", "")
        out.sort(key=lambda f: (f["family"].lower(), f["style"].lower() not in plain, f["style"].lower(), f["name"].lower()))
        _FONT_LIST = out
    return _FONT_LIST


@command(
    "system.fonts",
    "The fonts installed on this computer, for glyph.insertText: [{path, index (inside a collection file, else "
    "null), family, style, name}], sorted by family. refresh: read the font folders again",
    refresh=Param(bool, False, "default false"),
)
def system_fonts(session: Session, refresh: bool = False) -> dict[str, Any]:
    return {"fonts": installed_fonts(refresh)}


# --- text outlines -------------------------------------------------------------------------------------------------

_SOURCES: dict[tuple, Any] = {}


def _source_font(session: Session, source: Any):
    """The font the text is set in: {fontId} of an open font, or {path, index} of a font file."""
    if not isinstance(source, dict):
        raise EngineError("source is {fontId} or {path, index}", "invalid_params")
    if isinstance(source.get("fontId"), str):
        return session.get(source["fontId"]).font
    path = source.get("path")
    index = source.get("index")
    if not isinstance(path, str) or not path:
        raise EngineError("source is {fontId} or {path, index}", "invalid_params")
    if index is not None and (isinstance(index, bool) or not isinstance(index, int) or index < 0):
        raise EngineError("index is a whole number from 0", "invalid_params")
    p = Path(path)
    if not p.is_file():
        raise EngineError(f"font file not found: {path}", "not_found")
    # A file that is open in the app: set the text in that font (with its unsaved changes). FontForge would hand
    # back the same font object anyway, and the cache below closes what it replaces, so it must never hold one.
    if index is None:
        same = os.path.normcase(str(p.resolve()))
        for entry in session.fonts.values():
            if any(q and os.path.normcase(str(Path(q).resolve())) == same for q in (entry.source_path, entry.save_path)):
                return entry.font
    key = (str(p.resolve()).lower(), index, p.stat().st_mtime)
    if key not in _SOURCES:
        for old in [k for k in _SOURCES if k[:2] == key[:2]]:
            stale = _SOURCES.pop(old)
            if not any(e.font is stale for e in session.fonts.values()):
                try:
                    session.close_font(stale)
                except Exception:
                    pass
        target = str(p)
        if index is not None:
            from fontTools.ttLib import TTCollection
            try:
                coll = TTCollection(str(p), lazy=True)
                fullname = coll.fonts[index]["name"].getDebugName(4)
            except Exception as e:
                raise EngineError(f"no font {index} in {p.name}", "invalid_params") from e
            target = f"{p}({fullname})"
        try:
            opened = session.fontforge.open(target)
        except Exception as e:
            raise EngineError(f"FontForge could not open {p.name}", "open_failed") from e
        if any(e.font is opened for e in session.fonts.values()):
            return opened  # FontForge gave back a font the app has open: use it, never cache (and so never close) it
        _SOURCES[key] = opened
    return _SOURCES[key]


def _glyph_layer(session: Session, font, name: str, depth: int = 0):
    """The glyph's outline with its components drawn in, as one FontForge layer (cubic)."""
    g = font[name]
    layer = g.foreground.dup()
    if layer.is_quadratic:
        layer.is_quadratic = False
    if depth < 6:
        for ref, matrix, *_ in g.references:
            if ref in font:
                sub = _glyph_layer(session, font, ref, depth + 1)
                sub.transform(tuple(matrix))
                layer += sub
    return layer


@command(
    "glyph.insertText",
    "Set text as outlines in a glyph, one undo step. source: {fontId} of an open font or {path, index} of a font "
    "file (see system.fonts). size: the source's em in this font's units (default this font's em). x, y: where "
    "the first line's baseline starts (default 0, 0). tracking: units added after each letter. lineGap: the distance "
    "between baselines for text with line breaks (default 1.2 × size). kerning: use the source's kerning (default "
    "true). replace: take the glyph's outline and components away first (default false: add). width: keep "
    "(default) or fit (the advance becomes the text's width after x). Characters the source lacks are left out and "
    "listed. dryRun: change nothing and return the outline that would be added",
    mutates=True,
    fontId=Param(str), glyph=Param(str), text=Param(str), source=Param(dict),
    size=Param(float, False, "font units"), x=Param(float, False, "default 0"), y=Param(float, False, "default 0"),
    tracking=Param(float, False, "default 0"), lineGap=Param(float, False, "font units"),
    kerning=Param(bool, False, "default true"), replace=Param(bool, False, "default false"),
    width=Param(str, False, "keep or fit"), dryRun=Param(bool, False, "default false"),
)
def glyph_insert_text(session: Session, fontId: str, glyph: str, text: str, source: dict, size: float | None = None,
                      x: float = 0, y: float = 0, tracking: float = 0, lineGap: float | None = None,
                      kerning: bool = True, replace: bool = False, width: str = "keep",
                      dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    g = _glyph(entry, glyph)
    if not isinstance(text, str) or not text.strip():
        raise EngineError("type some text", "invalid_params")
    if len(text) > MAX_TEXT:
        raise EngineError(f"the text is longer than {MAX_TEXT} characters", "invalid_params")
    if width not in ("keep", "fit"):
        raise EngineError("width is keep or fit", "invalid_params")
    size = float(font.em if size is None else size)
    for label, v in (("size", size), ("x", x), ("y", y), ("tracking", tracking)) + ((("lineGap", lineGap),) if lineGap is not None else ()):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or abs(v) > font.em * 100:
            raise EngineError(f"{label} must be a number up to {font.em * 100}", "invalid_params")
    if size <= 0:
        raise EngineError("size must be more than 0", "invalid_params")
    src = _source_font(session, source)
    if src is font:
        raise EngineError("the text can't be set in the same font: choose another font", "invalid_params")
    from ..designkit.proof import _Layout

    k = size / src.em
    gap = size * 1.2 if lineGap is None else float(lineGap)
    lay = _Layout(src, Kerner(src).value if kerning else (lambda a, b: 0))
    added = session.fontforge.layer()
    right = float(x)
    for i, line in enumerate(text.replace("\r\n", "\n").split("\n")):
        base = float(y) - i * gap
        items = lay.line(line)
        # tracking after every character before the last one
        for j, (name, pos, adv) in enumerate(items):
            left = float(x) + pos * k + j * tracking
            right = max(right, left + adv * k)
            if name is None:
                continue
            part = _glyph_layer(session, src, name)
            part.transform((k, 0.0, 0.0, k, left, base))
            added += part
    missing = sorted(lay.missing)
    if added.isEmpty():
        raise EngineError("none of these characters have an outline in the chosen font", "nothing_to_do",
                          {"missing": missing})
    added.is_quadratic = bool(g.foreground.is_quadratic)
    added.round()
    preview = [contour_to_dict(c) for c in added]
    result = {"glyph": glyph, "contours": len(preview), "missing": missing, "width": int(builtins.round(right)),
              "preview": preview}
    if dryRun:
        return result

    before = _state(g)
    if replace:
        g.references = ()
        fg = added
    else:
        fg = g.foreground
        fg += added
    g.foreground = fg
    if width == "fit":
        g.width = max(0, int(builtins.round(right)))
    after = _state(g)

    def undo() -> None:
        if glyph in entry.font:
            _put(session, entry, glyph, before)

    def redo() -> None:
        if glyph in entry.font:
            _put(session, entry, glyph, after)

    _commit(session, entry, f"Insert text in {glyph}", [glyph], undo, redo)
    return {**result, "history": entry.history()}
