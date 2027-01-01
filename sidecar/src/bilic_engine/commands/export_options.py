"""Export options and the check before exporting (M17.11).

- Glyph names: keep the font's own, or write production names (the Adobe Glyph List name where there is one, uniXXXX
  for every other glyph with a Unicode value), as FontForge's namelists do on generate. The font itself keeps its names.
- Extra tables: a dummy DSIG (some old Windows apps want one), an old-style 'kern' table next to GPOS kerning (for
  apps that read no GPOS), a short 'post' table without glyph names (smaller TrueType files), and leaving out the FFTM
  table FontForge adds with its timestamps.
- WOFF 2: FontForge leaves the WOFF metadata and version from Font info out of .woff2 files (it keeps them in .woff), so
  they are written in afterwards.
- font.exportCheck: what would go wrong in the exported file. Errors break the font or make it behave badly in apps;
  warnings degrade it. The Export dialog shows them and asks before exporting a font with errors.
"""

from __future__ import annotations

from typing import Any

from .registry import EngineError, Param, command
from .session import Session
from ..model import HIDDEN

GLYPH_NAMES = ("keep", "production")
PRODUCTION_NAMELIST = "AGL For New Fonts"

# Problems from font.validate that break the exported font, with what goes wrong.
ERRORS = {
    "openContour": "Open contours are closed or dropped in the exported font.",
    "duplicateName": "Two glyphs share a name; the second one is lost.",
    "duplicateUnicode": "Two glyphs have the same Unicode value; apps show only one of them.",
    "unknownGlyphInFeature": "A feature refers to a glyph that doesn't exist; the feature may not work.",
    "badGlyphName": "A glyph name isn't valid in PostScript; some apps refuse the font.",
}
FONT_ERRORS = {"missingFamilyName"}


def flags_for(round_: bool, dsig: bool, old_kern: bool, short_post: bool, omit_fftm: bool) -> tuple[str, ...]:
    flags = ["opentype"]
    for on, flag in ((round_, "round"), (dsig, "dummy-dsig"), (old_kern, "old-kern"), (short_post, "short-post"),
                     (omit_fftm, "no-FFTM-table")):
        if on:
            flags.append(flag)
    return tuple(flags)


def namelist_for(glyph_names: str) -> str | None:
    if glyph_names not in GLYPH_NAMES:
        raise EngineError(f"glyphNames is one of {', '.join(GLYPH_NAMES)}", "invalid_params")
    return PRODUCTION_NAMELIST if glyph_names == "production" else None


def woff2_metadata(font, path: str) -> bool:
    """Put the WOFF metadata and version from Font info into a .woff2 file; False when there is nothing to add."""
    meta = font.woffMetadata or ""
    major, minor = font.woffMajor, font.woffMinor
    if not meta and major is None:
        return False
    from fontTools.ttLib import TTFont
    from fontTools.ttLib.woff2 import WOFF2FlavorData

    tt = TTFont(path)
    data = tt.flavorData or WOFF2FlavorData()
    if meta:
        data.metaData = meta.encode("utf-8")
    if major is not None:
        data.majorVersion, data.minorVersion = major, minor or 0
    tt.flavorData = data
    tt.save(path)
    return True


@command(
    "font.exportCheck",
    "What would go wrong in the exported font: errors (open contours, duplicate names or Unicode values, features "
    "naming missing glyphs, names not valid in PostScript, no family name) and a count of other problems. "
    "glyphNames 'production' writes valid names, so bad names are then no error",
    fontId=Param(str), glyphNames=Param(str, False, "keep (default) or production"),
)
def font_export_check(session: Session, fontId: str, glyphNames: str = "keep") -> dict[str, Any]:
    from .quality_commands import font_validate

    namelist_for(glyphNames)
    report = font_validate(session, fontId)
    errors: list[dict[str, Any]] = []
    for code, message in ERRORS.items():
        if code == "badGlyphName" and glyphNames == "production":
            continue
        names = [g["name"] for g in report["glyphs"] if code in g["problems"]]
        if names:
            errors.append({"code": code, "message": message, "glyphs": names[:200], "count": len(names)})
    for issue in report["font"]:
        if issue["code"] in FONT_ERRORS or issue.get("level") == "error":
            errors.append({"code": issue["code"], "message": issue["message"], "glyphs": [], "count": 1})
    warned = [g for g in report["glyphs"] if any(p not in ERRORS for p in g["problems"])]
    # Shapes hidden in the editor (Objects panel) are still exported; say so, as they are easy to forget.
    font = session.get(fontId).font
    hidden = [g.glyphname for g in font.glyphs()
              if any(HIDDEN in (p.name or "").split() for c in g.foreground for p in c if p.on_curve)]
    return {"errors": errors, "warningGlyphs": len(warned), "hiddenGlyphs": hidden[:200],
            "fontWarnings": len([i for i in report["font"] if i.get("level") == "warning"])}
