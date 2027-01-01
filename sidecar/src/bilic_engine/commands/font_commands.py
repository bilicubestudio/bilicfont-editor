"""Font-level commands for M1: create, open, inspect, save, export, close."""

from __future__ import annotations

import os
import shutil
import tempfile
from typing import Any

from .. import __version__, bfp, jstf
from ..model import font_to_dict, glyph_summary, is_skeleton, save_copy
from ..nesting import ring_inside
from . import export_options
from .color_export import COLOR_FORMATS, COLR_VERSIONS, add_color_tables
from .fontinfo_extra import apply_os2_ranges
from .registry import REGISTRY, EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

EXPORT_FORMATS = {".otf", ".ttf", ".woff", ".woff2", ".ufo", ".svg"}


def _summary(entry: OpenFont) -> dict[str, Any]:
    return {
        "id": entry.id,
        "dirty": entry.dirty,
        "sourcePath": entry.source_path,
        "savePath": entry.save_path,
        **font_to_dict(entry.font),
        # FontForge moves a font's own path to wherever it was last saved, recovery copies included; ours stays put.
        "path": entry.save_path or entry.source_path,
    }


def _mark_changed(session: Session, entry: OpenFont, **details: Any) -> None:
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, **details)


# -- engine --------------------------------------------------------------------

@command("engine.info", "Engine and FontForge versions, and the list of commands")
def engine_info(session: Session) -> dict[str, Any]:
    ff = session.fontforge
    try:  # variable font export (M15) needs fontTools, and brotli for WOFF2
        import brotli  # noqa: F401
        import fontTools

        variable = fontTools.version
    except ImportError:
        variable = None
    return {"engineVersion": __version__, "fontforgeVersion": ff.version(), "commands": REGISTRY.names(),
            "variableFonts": variable}


@command("engine.commands", "Describe every command with its parameter schema", mcp=False)
def engine_commands(session: Session) -> list[dict[str, Any]]:
    return REGISTRY.describe()


# -- fonts ---------------------------------------------------------------------

@command(
    "font.new", "Create a new empty font", mutates=True,
    familyName=Param(str, False, "family name, default 'Untitled'"),
    unitsPerEm=Param(int, False, "units per em, default 1000"),
)
def font_new(session: Session, familyName: str | None = None, unitsPerEm: int | None = None) -> dict[str, Any]:
    font = session.fontforge.font()
    family = familyName or "Untitled"
    font.familyname = family
    font.fontname = family.replace(" ", "") + "-Regular"
    font.fullname = f"{family} Regular"
    if unitsPerEm:
        if not 16 <= unitsPerEm <= 16384:
            raise EngineError("unitsPerEm must be between 16 and 16384", "invalid_params")
        font.em = unitsPerEm
    # x-height and cap height from the start, so the editor shows all five metric lines (FontForge leaves them 0).
    font.os2_xheight = round(font.em * 0.5)
    font.os2_capheight = round(font.em * 0.7)
    entry = session.add_font(font, None, None)
    entry.dirty = True
    session.emit("font.opened", fontId=entry.id)
    return _summary(entry)


@command("font.open", "Open a font file (.bfp, .sfd, .otf, .ttf, .woff, .woff2, .ufo, ...)", path=Param(str, True, "absolute path"))
def font_open(session: Session, path: str) -> dict[str, Any]:
    if not os.path.exists(path):
        raise EngineError(f"file not found: {path}", "not_found", {"path": path})
    project: dict[str, Any] = {}
    unpacked = None
    try:
        if bfp.is_bfp(path):
            sfd, project, unpacked = bfp.read(path)
            font = session.fontforge.open(sfd)
        else:
            font = session.fontforge.open(path)
    except bfp.BfpError as exc:
        raise EngineError(str(exc), exc.code, {"path": path}) from exc
    except OSError as exc:
        raise EngineError(f"could not open {path}: {exc}", "open_failed", {"path": path}) from exc
    finally:
        if unpacked:
            shutil.rmtree(unpacked, ignore_errors=True)  # FontForge has read the whole .sfd by now
    # FontForge hands back the font it already has for a file that is loaded (opened or saved there);
    # a second entry would share it, and closing one would close both.
    for existing in session.fonts.values():
        if existing.font is font:
            return {**_summary(existing), "alreadyOpen": True}
    # A file we already have open, which FontForge no longer links to its font once a recovery copy was saved.
    same = os.path.normcase(os.path.abspath(path))
    for existing in session.fonts.values():
        if any(p and os.path.normcase(os.path.abspath(p)) == same for p in (existing.save_path, existing.source_path)):
            session.close_font(font)  # the newest font: closed the safe way
            return {**_summary(existing), "alreadyOpen": True}
    save_path = path if path.lower().endswith((".sfd", ".bfp")) else None
    entry = session.add_font(font, path, save_path)
    entry.project = project
    session.emit("font.opened", fontId=entry.id)
    if entry.renamed_glyphs:  # duplicate glyph names were made unique: the app tells the user
        return {**_summary(entry), "renamedGlyphs": entry.renamed_glyphs}
    return _summary(entry)


@command("font.list", "List open fonts")
def font_list(session: Session) -> list[dict[str, Any]]:
    return [
        {"id": e.id, "familyName": e.font.familyname, "dirty": e.dirty, "savePath": e.save_path, "sourcePath": e.source_path}
        for e in session.fonts.values()
    ]


@command("font.info", "Font summary: names, metrics, glyph order", fontId=Param(str))
def font_info(session: Session, fontId: str) -> dict[str, Any]:
    return _summary(session.get(fontId))


@command(
    "font.setInfo", "Change font naming fields", mutates=True,
    fontId=Param(str),
    familyName=Param(str, False), fontName=Param(str, False), fullName=Param(str, False), weight=Param(str, False),
)
def font_set_info(session: Session, fontId: str, familyName: str | None = None, fontName: str | None = None,
                  fullName: str | None = None, weight: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    changes = {"familyname": familyName, "fontname": fontName, "fullname": fullName, "weight": weight}
    changes = {attr: value for attr, value in changes.items() if value is not None}
    if "fontname" in changes and (not changes["fontname"] or " " in changes["fontname"]):
        raise EngineError("fontName must be non-empty and contain no spaces", "invalid_params")
    before = {attr: getattr(entry.font, attr) for attr in changes}

    def apply(values: dict[str, str]):
        def run() -> None:
            for attr, value in values.items():
                setattr(entry.font, attr, value)
        return run

    apply(changes)()
    if changes:
        entry.record(HistoryEntry("Change font info", [], apply(before), apply(changes)))
        _mark_changed(session, entry, fields=list(changes))
    return _summary(entry)


@command(
    "font.glyphs", "All glyphs with unicode, width and (optionally) an SVG outline for the overview grid",
    fontId=Param(str), outlines=Param(bool, False, "include svgPath, default true"),
    names=Param(list, False, "only these glyphs (missing names are skipped)"),
)
def font_glyphs(session: Session, fontId: str, outlines: bool = True, names: list | None = None) -> dict[str, Any]:
    font = session.get(fontId).font
    glyphs = font.glyphs() if names is None else (font[n] for n in names if isinstance(n, str) and n in font)
    return {
        "fontId": fontId,
        "unitsPerEm": font.em,
        "ascent": font.ascent,
        "descent": font.descent,
        "glyphs": [glyph_summary(g, outlines) for g in glyphs],
    }


@command(
    "font.save", "Save the font as a BilicFont project (.bfp) or FontForge source (.sfd). Without path, saves to its current file",
    fontId=Param(str), path=Param(str, False, "absolute .bfp or .sfd path"),
)
def font_save(session: Session, fontId: str, path: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    target = path or entry.save_path
    if not target:
        raise EngineError("this font has no project or .sfd file yet; pass a path", "needs_path")
    if not target.lower().endswith((".sfd", ".bfp")):
        raise EngineError("font.save writes .bfp and .sfd files; use font.export for .otf/.ttf/.woff2/.ufo", "invalid_params")
    try:
        if bfp.is_bfp(target):
            bfp.write(entry.font, target, entry.project, __version__)
        else:
            entry.font.save(target)
            if "jstf" in entry.project:
                jstf.put(target, entry.project["jstf"])
    except OSError as exc:
        raise EngineError(f"could not save {target}: {exc}", "save_failed", {"path": target}) from exc
    entry.save_path = target
    entry.dirty = False
    session.emit("font.saved", fontId=entry.id, path=target)
    return _summary(entry)


@command(
    "font.export",
    "Generate a font file; the format follows the extension (.otf .ttf .woff .woff2 .ufo .svg). "
    "autohint adds PostScript hints (and TrueType instructions for quadratic fonts) before generating",
    fontId=Param(str), path=Param(str, True, "absolute output path"),
    autohint=Param(bool, False, "default false"),
    round=Param(bool, False, "round coordinates to integers, default true"),
    correctDirection=Param(bool, False, "turn every contour the way its nesting asks (outlines out, counters in), so "
                           "shapes drawn the other way don't cut holes where they overlap; default true"),
    colorFormat=Param(str, False, "colour glyphs (OTF, TTF, WOFF, WOFF2): auto (default: COLR version 1 when a layer "
                      "has a gradient, else version 0), colr0, colr1 or none"),
    svgGlyphs=Param(bool, False, "also add SVG-in-OpenType colour glyphs built from the same layers; default false"),
    glyphNames=Param(str, False, "keep (default) the font's glyph names, or production: Adobe Glyph List names and "
                     "uniXXXX for the rest (the font keeps its own names)"),
    dsig=Param(bool, False, "add a dummy DSIG table; default false"),
    oldKern=Param(bool, False, "also write an old-style kern table from the GPOS kerning; default false"),
    shortPost=Param(bool, False, "leave glyph names out of the post table (smaller TrueType); default false"),
    omitFFTM=Param(bool, False, "leave out the FFTM table FontForge adds; default false"),
)
def font_export(session: Session, fontId: str, path: str, autohint: bool = False,
                round: bool = True, correctDirection: bool = True, colorFormat: str = "auto",
                svgGlyphs: bool = False, glyphNames: str = "keep", dsig: bool = False, oldKern: bool = False,
                shortPost: bool = False, omitFFTM: bool = False) -> dict[str, Any]:
    # FontForge's 'no-hints' flag writes unreadable fonts (20251009), so hints already in
    # the font are always written; autohint replaces them with fresh ones.
    entry = session.get(fontId)
    font = entry.font
    ext = os.path.splitext(path)[1].lower()
    if ext not in EXPORT_FORMATS:
        raise EngineError(f"unsupported export format '{ext}'", "invalid_params", {"formats": sorted(EXPORT_FORMATS)})
    if colorFormat not in COLR_VERSIONS:
        raise EngineError(f"colorFormat is one of {', '.join(COLR_VERSIONS)}", "invalid_params")
    namelist = export_options.namelist_for(glyphNames)
    if autohint and ext not in (".ufo", ".svg"):
        font.selection.all()
        font.autoHint()
        if font.is_quadratic or ext == ".ttf":
            font.autoInstr()
        font.selection.none()
    flags = export_options.flags_for(round, dsig, oldKern, shortPost, omitFFTM)
    # Stroke skeletons not yet expanded are left out of the exported font, and with correctDirection every contour is
    # turned the way its nesting asks; the glyphs are put back as they were afterwards, so the font itself is unchanged.
    # Replacing a glyph's outline drops its TrueType instructions in FontForge, so they are kept aside and put back;
    # glyphs with instructions are never turned, as instructions refer to their points by number.
    instrs = {g.glyphname: bytes(g.ttinstrs) for g in font.glyphs() if g.ttinstrs}
    held = _hold_skeletons(session.fontforge, font)
    skipped = sorted(held)
    if correctDirection:
        for g in font.glyphs():
            if g.glyphname not in instrs and any(c.closed for c in g.foreground):
                held.setdefault(g.glyphname, g.foreground.dup())
                g.foreground = _orient_by_nesting(session.fontforge, g.foreground)
    for name in held:
        if name in instrs:
            font[name].ttinstrs = instrs[name]
    try:
        source, scratch = font, None
        if "jstf" in entry.project and ext not in (".ufo", ".svg"):
            # Justification set here reaches FontForge through a .sfd copy of the font (see jstf.py).
            scratch = tempfile.mkdtemp(prefix="bilic-export-")
            sfd = os.path.join(scratch, "font.sfd")
            save_copy(font, sfd)
            # Saving names the open font after the file, and FontForge's open hands back a font already open under
            # that name, so the copy is opened under another one.
            justified = os.path.join(scratch, "justified.sfd")
            os.replace(sfd, justified)
            jstf.put(justified, entry.project["jstf"])
            source = session.fontforge.open(justified)
        try:
            if namelist and ext not in (".ufo", ".svg"):
                source.generate(path, flags=flags, namelist=namelist)
            else:
                source.generate(path, flags=flags)
        finally:
            if scratch:
                if source is not font:
                    source.close()
                shutil.rmtree(scratch, ignore_errors=True)
    except OSError as exc:
        raise EngineError(f"could not export {path}: {exc}", "export_failed", {"path": path}) from exc
    finally:
        for name, layer in held.items():
            font[name].foreground = layer
            if name in instrs:
                font[name].ttinstrs = instrs[name]
    # Colour glyphs (M16.4, M16.5): CPAL palettes, COLR layers and SVG glyphs, added to the generated font.
    color = None
    if ext in COLOR_FORMATS:
        try:
            color = add_color_tables(font, path, colorFormat, svgGlyphs)
        except ImportError as exc:
            raise EngineError("colour export needs fontTools", "missing_dependency", {"path": path}) from exc
    # Custom OS/2 Unicode ranges and code pages (Font Info): FontForge always works its own out, so they go in now.
    if ext in (".otf", ".ttf", ".woff", ".woff2"):
        apply_os2_ranges(font, path)
    if ext == ".woff2":
        export_options.woff2_metadata(font, path)
    session.emit("font.exported", fontId=entry.id, path=path)
    return {
        "fontId": entry.id, "path": path, "format": ext[1:],
        "size": os.path.getsize(path) if os.path.isfile(path) else None,
        "skippedSkeletons": skipped,
        "color": color,
    }


def _orient_by_nesting(ff, layer):
    """A copy of the layer with each closed contour turned the way its nesting asks: one wholly inside an odd number of
    others is a counter (counter-clockwise), every other one an outline (clockwise, PostScript's way). Unlike
    FontForge's correctDirection, shapes that only overlap are both outlines, so the overlap stays filled."""
    polys = [[(p.x, p.y) for p in c] if c.closed and len(c) >= 3 else None for c in layer]

    out = ff.layer()
    out.is_quadratic = layer.is_quadratic
    for ci, c in enumerate(layer):
        c = c.dup()
        poly = polys[ci]
        if poly:
            depth = sum(1 for oi, o in enumerate(polys) if oi != ci and o and ring_inside(poly, o))
            if c.isClockwise() != (depth % 2 == 0):
                c.reverseDirection()
        out += c
    return out


def _hold_skeletons(ff, font) -> dict[str, Any]:
    """Take stroke skeletons out of every glyph's foreground; returns the glyphs' layers as they were."""
    held: dict[str, Any] = {}
    for g in font.glyphs():
        layer = g.foreground
        if not any(c.closed and is_skeleton(c) for c in layer):
            continue
        held[g.glyphname] = layer.dup()
        kept = ff.layer()
        kept.is_quadratic = layer.is_quadratic
        for c in layer:
            if not (c.closed and is_skeleton(c)):
                kept += c
        g.foreground = kept
    return held


@command(
    "font.close", "Close a font. Refuses unsaved changes unless force is true",
    fontId=Param(str), force=Param(bool, False, "discard unsaved changes", mcp=False),
)
def font_close(session: Session, fontId: str, force: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    if entry.dirty and not force:
        raise EngineError("font has unsaved changes", "unsaved_changes", {"fontId": fontId})
    session.close_font(entry.font)
    del session.fonts[fontId]
    session.emit("font.closed", fontId=fontId)
    return {"fontId": fontId, "closed": True}
