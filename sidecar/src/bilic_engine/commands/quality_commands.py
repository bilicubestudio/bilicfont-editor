"""OpenType features, validation and outline fixes for M3."""

from __future__ import annotations

import os
import tempfile
from contextlib import contextmanager
from typing import Any, Iterator

from .glyph_commands import _commit, _glyph, _restore, _snapshot
from .registry import EngineError, Param, command
from .session import HistoryEntry, Session


# -- capturing FontForge's error output -------------------------------------------

@contextmanager
def captured_stderr() -> Iterator[list[str]]:
    """Collect what FontForge's C code writes to stderr (fd 2) while the block runs.

    FontForge reports feature-file errors there instead of raising.
    """
    lines: list[str] = []
    fd, path = tempfile.mkstemp(suffix=".log")
    saved = os.dup(2)
    try:
        os.dup2(fd, 2)
        yield lines
    finally:
        os.dup2(saved, 2)
        os.close(saved)
        os.close(fd)
        with open(path, encoding="utf-8", errors="replace") as fh:
            lines.extend(line.rstrip() for line in fh if line.strip())
        os.unlink(path)


# -- features --------------------------------------------------------------------

def _lookups(font) -> list[dict[str, Any]]:
    out = []
    for table, names in (("GSUB", font.gsub_lookups), ("GPOS", font.gpos_lookups)):
        for name in names:
            kind, _flags, features = font.getLookupInfo(name)
            subs = font.getLookupSubtables(name)
            out.append({
                "name": name,
                "table": table,
                "type": kind,
                "features": [
                    {"tag": tag, "scripts": [{"script": s, "languages": list(langs)} for s, langs in scripts]}
                    for tag, scripts in features
                ],
                "subtables": [
                    {"name": s, "kerningClass": table == "GPOS" and bool(font.isKerningClass(s))} for s in subs
                ],
            })
    return out


def feature_code(font) -> str:
    fd, path = tempfile.mkstemp(suffix=".fea")
    os.close(fd)
    try:
        font.generateFeatureFile(path)
        with open(path, encoding="utf-8", errors="replace") as fh:
            return fh.read()
    finally:
        os.unlink(path)


def _merge(font, code: str) -> list[str]:
    """Merge feature code; returns FontForge's error lines (empty on success)."""
    fd, path = tempfile.mkstemp(suffix=".fea")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(code)
    try:
        with captured_stderr() as log:
            try:
                font.mergeFeature(path)
            except (OSError, EnvironmentError) as exc:
                log.append(str(exc))
        return [line.replace(path, "<features>") for line in log]
    finally:
        os.unlink(path)


def _remove_all_lookups(font) -> None:
    for name in list(font.gsub_lookups) + list(font.gpos_lookups):
        font.removeLookup(name)


def _replace_features(font, code: str) -> list[str]:
    _remove_all_lookups(font)
    return _merge(font, code) if code.strip() else []


@command("font.features", "GSUB and GPOS lookups with their features, scripts and subtables", fontId=Param(str))
def font_features(session: Session, fontId: str) -> dict[str, Any]:
    return {"lookups": _lookups(session.get(fontId).font)}


@command("font.featureCode", "The font's OpenType features as Adobe feature file (.fea) code", fontId=Param(str))
def font_feature_code(session: Session, fontId: str) -> dict[str, Any]:
    return {"code": feature_code(session.get(fontId).font)}


@command(
    "font.setFeatureCode",
    "Apply .fea code. mode 'replace' (default) rebuilds every lookup from the code (kerning included, as the "
    "code from font.featureCode contains it); 'merge' adds the code to the existing lookups",
    mutates=True,
    fontId=Param(str), code=Param(str), mode=Param(str, False, "replace or merge"),
)
def font_set_feature_code(session: Session, fontId: str, code: str, mode: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    mode = mode or "replace"
    if mode not in ("replace", "merge"):
        raise EngineError("mode must be 'replace' or 'merge'", "invalid_params")
    before = feature_code(font)
    errors = _replace_features(font, code) if mode == "replace" else _merge(font, code)
    if errors:
        # FontForge applies nothing when the code has errors; put the old lookups back in replace mode.
        if mode == "replace":
            _replace_features(font, before)
        raise EngineError("the feature code has errors: " + " ".join(errors[:5]), "invalid_feature_code",
                          {"errors": errors})
    after = feature_code(font)
    entry.record(HistoryEntry("Edit features", [],
                              lambda: _replace_features(font, before),
                              lambda: _replace_features(font, after)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, fields=["features"])
    return {"lookups": _lookups(font), "history": entry.history()}


# -- validation ------------------------------------------------------------------

# FontForge validation_state bits (fontforge/splinefont.h). The maxp_* bits are for
# fontlint only and are fixed by FontForge when it generates a font, so they are left out.
PROBLEMS = {
    0x2: ("openContour", "Open contour"),
    0x4: ("selfIntersecting", "Self-intersecting outline"),
    0x8: ("wrongDirection", "Contour in the wrong direction"),
    0x10: ("flippedReference", "Flipped component"),
    0x20: ("missingExtrema", "Missing points at extrema"),
    0x40: ("unknownGlyphInFeature", "Feature refers to a missing glyph"),
    0x80: ("tooManyPoints", "Too many points"),
    0x100: ("tooManyHints", "Too many hints"),
    0x200: ("badGlyphName", "Glyph name not valid in PostScript"),
    0x40000: ("pointsTooFarApart", "Points too far apart"),
    0x80000: ("nonIntegral", "Coordinates are not whole numbers"),
    0x100000: ("missingAnchor", "Missing anchor"),
    0x200000: ("duplicateName", "Duplicate glyph name"),
    0x400000: ("duplicateUnicode", "Duplicate Unicode value"),
    0x800000: ("overlappedHints", "Overlapping hints"),
}
MASK_PS = 0x3FE | 0x40000 | 0x100000 | 0x200000 | 0x400000 | 0x800000
MASK_TT = 0x7E | 0x40000 | 0x80000 | 0x100000 | 0x400000

FIXES = {
    "openContour": None,
    "selfIntersecting": "removeOverlap",
    "wrongDirection": "correctDirection",
    "flippedReference": "correctDirection",
    "missingExtrema": "addExtrema",
    "nonIntegral": "round",
}


@command("font.validate", "Check every glyph and the font for problems that break or degrade the exported font",
         fontId=Param(str))
def font_validate(session: Session, fontId: str) -> dict[str, Any]:
    font = session.get(fontId).font
    mask = MASK_TT if font.is_quadratic else MASK_PS
    glyphs = []
    counts: dict[str, int] = {}
    empty_mapped = []
    for g in font.glyphs():
        state = g.validate(True) & mask
        problems = [code for bit, (code, _) in PROBLEMS.items() if state & bit]
        if problems:
            glyphs.append({"name": g.glyphname, "problems": problems})
            for p in problems:
                counts[p] = counts.get(p, 0) + 1
        if g.unicode > 0x20 and not g.foreground and not g.references:
            empty_mapped.append(g.glyphname)

    font_issues = []
    if ".notdef" not in font:
        font_issues.append({"code": "missingNotdef", "level": "warning",
                            "message": "No .notdef glyph. It is shown for characters the font lacks."})
    if not any(g.unicode == 0x20 for g in font.glyphs()):
        font_issues.append({"code": "missingSpace", "level": "warning", "message": "No space glyph (U+0020)."})
    if empty_mapped:
        font_issues.append({"code": "emptyGlyphs", "level": "info",
                            "message": f"{len(empty_mapped)} glyph(s) with a Unicode value have no outline yet.",
                            "glyphs": empty_mapped[:200]})
    if not font.familyname.strip():
        font_issues.append({"code": "missingFamilyName", "level": "error", "message": "The family name is empty."})
    if font.ascent + font.descent != font.em and not font.is_quadratic:
        font_issues.append({"code": "metricsSum", "level": "info",
                            "message": f"Ascender + descender ({font.ascent + font.descent}) differs from units per em ({font.em})."})
    from .kern_checks import kerning_issues

    font_issues.extend(kerning_issues(font))
    return {
        "glyphs": glyphs,
        "counts": counts,
        "font": font_issues,
        "labels": {code: label for code, label in PROBLEMS.values()},
        "fixes": {code: op for code, op in FIXES.items() if op},
    }


@command(
    "glyph.fix",
    "Run outline clean-ups on glyphs in one undo step. operations: removeOverlap, correctDirection, addExtrema, "
    "round, simplify",
    mutates=True,
    fontId=Param(str), names=Param(list), operations=Param(list),
)
def glyph_fix(session: Session, fontId: str, names: list, operations: list) -> dict[str, Any]:
    entry = session.get(fontId)
    allowed = {"removeOverlap", "correctDirection", "addExtrema", "round", "simplify"}
    bad = [op for op in operations if op not in allowed]
    if bad or not operations:
        raise EngineError(f"unknown operation(s) {bad}; use {sorted(allowed)}", "invalid_params")
    names = list(dict.fromkeys(n for n in names if isinstance(n, str)))
    for n in names:
        _glyph(entry, n)
    befores = {n: _snapshot(entry.font[n], "Fore") for n in names}
    for n in names:
        g = entry.font[n]
        for op in operations:
            {"removeOverlap": g.removeOverlap, "correctDirection": g.correctDirection, "addExtrema": g.addExtrema,
             "round": g.round, "simplify": g.simplify}[op]()
    afters = {n: _snapshot(entry.font[n], "Fore") for n in names}

    def restore(snaps):
        return lambda: [_restore(session, entry, n, s) for n, s in snaps.items()]

    if names:
        label = f"Fix {names[0]}" if len(names) == 1 else f"Fix {len(names)} glyphs"
        _commit(session, entry, label, names, restore(befores), restore(afters))
    return {"fixed": names, "history": entry.history()}
