"""Imports (M19.2): feature files into the font, artwork files into many glyphs, and a font as a new CID subfont.

- Merge feature file: .fea code, or the kerning of an .afm/.tfm/.ofm/.pfm file, added to the font's lookups.
- Import outlines: SVG, EPS and PS files, each into the glyph its file name names (A.svg, uni00C0.eps, f_i.svg).
  FontForge reads the artwork as its own Import does: the artboard is the em, its top at the ascent. This FontForge
  build cannot read PDF, not even the PDF it writes itself, so PDF files are turned away with a reason.
- Insert font (CID menu): the glyphs of a font file become a new subfont of a CID-keyed font, numbered after its last
  CID. The headless FontForge has no call for it, so the font is written as .sfd text with the new subfont added and
  opened again, as Convert to CID does; undo swaps the whole font back.
"""

from __future__ import annotations

import os
import re
import shutil
import tempfile
import unicodedata
from typing import Any

from ..default_widths import default_width
from ..model import contour_to_dict, save_copy
from .cid_commands import _ENC, _REFER, _glyph_count, _swap, cid_info
from .glyph_commands import _check_layer, _layer_names, _restore, _snapshot, _write
from .glyph_manage_commands import NAME, _new_glyph, _record
from .quality_commands import _lookups, _replace_features, captured_stderr, feature_code
from .registry import EngineError, Param, command
from .session import HistoryEntry, Session

FEATURE_FILES = (".fea", ".afm", ".tfm", ".ofm", ".pfm")
OUTLINE_FILES = (".svg", ".eps", ".ps")
MAX_CID = 65535


# -- merge feature file ----------------------------------------------------------------

@command(
    "font.mergeFeatureFile",
    "Merge a feature file into the font's lookups: .fea code, or the kerning pairs of an .afm, .tfm, .ofm or .pfm "
    "file (Merge feature info). A file with errors changes nothing; one undo step",
    mutates=True, fontId=Param(str), path=Param(str),
)
def font_merge_feature_file(session: Session, fontId: str, path: str) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    ext = os.path.splitext(path)[1].lower()
    if ext not in FEATURE_FILES:
        raise EngineError("merge a .fea, .afm, .tfm, .ofm or .pfm file", "invalid_params")
    if not os.path.isfile(path):
        raise EngineError(f"file not found: {path}", "not_found")
    before = feature_code(font)
    with captured_stderr() as log:
        try:
            font.mergeFeature(path)
        except (OSError, EnvironmentError) as exc:
            log.append(str(exc))
    name = os.path.basename(path)
    errors = [line.replace(path.replace("\\", "/"), name).replace(path, name) for line in log if line.strip()]
    after = feature_code(font)
    if errors and ext == ".fea":  # FontForge applies nothing from a .fea file with errors
        if after != before:
            _replace_features(font, before)
        raise EngineError("the feature file has errors: " + " ".join(errors[:5]), "invalid_feature_code",
                          {"errors": errors})
    if after == before:
        raise EngineError(f"nothing in {name} could be merged: no lookups or kerning pairs for glyphs of this font",
                          "nothing_merged", {"errors": errors})
    entry.record(HistoryEntry(f"Merge {name}", [],
                              lambda: _replace_features(entry.font, before),
                              lambda: _replace_features(entry.font, after)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, fields=["features"])
    return {"lookups": _lookups(font), "warnings": errors, "history": entry.history()}


# -- import outlines into many glyphs -------------------------------------------------

_UNI = re.compile(r"^(?:uni([0-9A-Fa-f]{4})|u([0-9A-Fa-f]{4,6})|[Uu]\+([0-9A-Fa-f]{4,6}))$")


def _code_of(stem: str) -> int | None:
    m = _UNI.match(stem)
    if m:
        value = int(next(g for g in m.groups() if g), 16)
        return value if value <= 0x10FFFF else None
    stem = unicodedata.normalize("NFC", stem)
    return ord(stem) if len(stem) == 1 else None


def import_plan(font, paths: list[str], create: bool) -> list[dict[str, Any]]:
    """Which glyph each file goes to: {path, glyph, unicode, create} or {path, why}."""
    from ..ffloader import load_fontforge

    ff = load_fontforge()
    by_code: dict[int, str] = {}
    for g in font.glyphs():
        if g.unicode >= 0:
            by_code.setdefault(g.unicode, g.glyphname)
    names = {g.glyphname for g in font.glyphs()}
    taken: dict[str, str] = {}  # glyph -> the file that goes there
    plan = []
    for path in paths:
        stem, ext = os.path.splitext(os.path.basename(path))
        ext = ext.lower()
        row: dict[str, Any] = {"path": path}
        plan.append(row)
        if ext == ".pdf":
            row["why"] = "PDF cannot be read here: save the artwork as SVG or EPS"
            continue
        if ext not in OUTLINE_FILES:
            row["why"] = "not an SVG, EPS or PS file"
            continue
        if not os.path.isfile(path):
            row["why"] = "file not found"
            continue
        glyph, code, new = None, None, False
        if stem in names:
            glyph = stem
        else:
            code = _code_of(stem)
            if code is not None:
                glyph = by_code.get(code)
                if glyph is None:
                    new = True
                    glyph = ff.nameFromUnicode(code)
                    if not NAME.match(glyph) or glyph in names:
                        glyph = f"uni{code:04X}" if code <= 0xFFFF else f"u{code:05X}"
            elif NAME.match(stem):
                glyph, new = stem, True
                value = ff.unicodeFromName(stem)
                code = value if value >= 0 and value not in by_code else None
            else:
                row["why"] = "the file name is not a glyph name, a character or a Unicode value like uni0041"
                continue
        if new and not create:
            row["why"] = f"the font has no glyph {glyph}"
            continue
        if glyph in taken:
            row["why"] = f"{os.path.basename(taken[glyph])} goes to {glyph} already"
            continue
        taken[glyph] = path
        row.update({"glyph": glyph, "unicode": code if new else None, "create": new})
    return plan


_SCRATCH: dict[tuple[int, int, int], Any] = {}


def _scratch(ff, em: int, ascent: int):
    """A private font of this em and ascent to read artwork in, opened once and kept (closing a FontForge font can
    crash the engine later)."""
    key = (id(ff), em, ascent)
    font = _SCRATCH.get(key)
    if font is None:
        font = ff.font()
        font.em = em
        font.ascent, font.descent = ascent, em - ascent
        _SCRATCH[key] = font
    return font


def read_outlines(session: Session, font, path: str) -> tuple[list[dict[str, Any]], str | None]:
    """The contours of an artwork file as this font would import them, or none and why."""
    scratch = _scratch(session.fontforge, int(font.em), int(font.ascent))
    glyph = scratch.createChar(-1, "imported")
    try:
        with captured_stderr() as log:
            try:
                glyph.importOutlines(path)
            except Exception as exc:  # FontForge raises a bare error on files it cannot read
                log.append(str(exc))
        contours = [contour_to_dict(c) for c in glyph.foreground]
        if contours:
            return contours, None
        lines = [ln for ln in log if ln.strip()]
        return [], "no outlines could be read from it" + (f" ({lines[-1].strip()[:120]})" if lines else "")
    finally:
        if "imported" in scratch:
            scratch.removeGlyph("imported")


@command(
    "glyphs.importOutlines",
    "Import SVG, EPS or PS artwork files into glyphs, each into the glyph its file name names: a glyph name (A.svg, "
    "f_i.svg), a character (é.svg) or a Unicode value (uni00E9.svg, u1F600.svg, U+00E9.svg). The artboard is the em, "
    "its top at the ascent. dryRun lists where each file would go. One undo step",
    mutates=True,
    fontId=Param(str), paths=Param(list), layer=Param(str, False, "default Fore"),
    replace=Param(bool, False, "replace the layer's outline (default) or add to it"),
    create=Param(bool, False, "create the glyphs the font lacks (default true)"),
    dryRun=Param(bool, False, "only say where each file would go"),
)
def glyphs_import_outlines(session: Session, fontId: str, paths: list, layer: str | None = None,
                           replace: bool = True, create: bool = True, dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    layer = _check_layer(font, layer or "Fore")
    if not paths or not all(isinstance(p, str) for p in paths):
        raise EngineError("give the paths of the files to import", "invalid_params")
    plan = import_plan(font, list(paths), create)
    if dryRun:
        return {"files": plan}

    todo = []
    for row in plan:
        if "glyph" not in row:
            continue
        contours, why = read_outlines(session, font, row["path"])
        if why:
            row.pop("glyph"), row.pop("unicode"), row.pop("create")
            row["why"] = why
            continue
        todo.append((row, contours))
    if not todo:
        return {"files": plan, "imported": [], "created": [], "history": entry.history()}

    before = {row["glyph"]: _snapshot(font[row["glyph"]], layer) for row, _ in todo if not row["create"]}
    widths = {row["glyph"]: (default_width(row["unicode"], font.em, font.os2_capheight, font.os2_xheight)
                             if row["unicode"] is not None else round(font.em * 0.5))
              for row, _ in todo if row["create"]}

    def do() -> None:
        f = entry.font
        for row, contours in todo:
            name = row["glyph"]
            if row["create"]:
                _new_glyph(f, name, row["unicode"], widths[name])
                _write(session, entry, name, layer, contours)
            else:
                _write(session, entry, name, layer, contours if replace else before[name]["contours"] + contours)

    def undo() -> None:
        f = entry.font
        for row, _ in todo:
            name = row["glyph"]
            if row["create"]:
                if name in f:
                    f.removeGlyph(name)
            else:
                _restore(session, entry, name, before[name])

    do()
    names = [row["glyph"] for row, _ in todo]
    _record(session, entry, f"Import {len(names)} outline{'s' if len(names) != 1 else ''}", names, undo, do)
    return {"files": plan, "imported": names, "created": [row["glyph"] for row, _ in todo if row["create"]],
            "history": entry.history()}


# -- CID: insert a font as a new subfont ------------------------------------------------

_SUBFONTS = re.compile(r"^BeginSubFonts: (\d+) (\d+)$", re.M)
_PRIVATE = re.compile(r"^BeginPrivate: \d+\n.*?^EndPrivate\n", re.M | re.S)
_GLYPH_PST = ("Kerns2:", "VKerns2:", "Position2:", "PairPos2:", "Ligature2:", "Substitution2:", "AlternateSubs2:",
              "MultipleSubs2:", "AnchorPoint:", "LCarets2:")
_HEAD_DROP = ("XUID:", "UniqueID:", "Lookup:", "AnchorClass2:", "MarkAttachClasses:", "MarkAttachSets:")


def _names_everywhere(font) -> set[str]:
    current = font.cidsubfont
    names: set[str] = set()
    try:
        for i in range(font.cidsubfontcnt):
            font.cidsubfont = i
            names.update(g.glyphname for g in font.glyphs())
    finally:
        font.cidsubfont = current
    return names


def _unique(name: str, taken: set[str]) -> str:
    if name not in taken:
        return name
    n = 2
    while f"{name[:58]}.{n}" in taken:
        n += 1
    return f"{name[:58]}.{n}"


def insert_subfont_sfd(cid_text: str, src_text: str, taken: set[str], subname: str) -> tuple[str, int, dict[str, str]]:
    """The CID font's .sfd text with the ordinary font's glyphs added as a last subfont named `subname`, numbered
    after the last CID. Returns the text, the glyph count added and the glyphs renamed (their names were taken)."""
    m = _SUBFONTS.search(cid_text)
    if not m:
        raise EngineError("the font could not be read as a CID-keyed font", "insert_failed")
    count, cidmax = int(m.group(1)), int(m.group(2))
    first = cid_text[m.end() + 1:]
    head, sep, _ = first.partition("\nBeginChars: ")
    end = cid_text.rfind("\nEndSubFonts\n")
    if not sep or end < 0:
        raise EngineError("the font could not be read as a CID-keyed font", "insert_failed")

    src_head, sep, rest = src_text.partition("\nBeginChars: ")
    if not sep:
        raise EngineError("the font has no glyphs to insert", "no_glyphs")
    chars = rest.partition("\n")[2].rpartition("\nEndChars\n")[0]
    blocks = ["StartChar: " + b for b in chars.split("\nStartChar: ")[1:]]

    # Each glyph's new CID, in glyph order; the inserted font's .notdef is left out (CID 0 is the font's own).
    rows = []
    for b in blocks:
        em = _ENC.search(b)
        if not em:
            raise EngineError("a glyph without an encoding line: the font could not be inserted", "insert_failed")
        rows.append((int(em.group(3)), b.split("\n", 1)[0][len("StartChar: "):].strip(), b))
    rows = [r for r in sorted(rows, key=lambda r: r[0]) if r[1] != ".notdef"]
    if not rows:
        raise EngineError("the font has no glyphs to insert", "no_glyphs")
    if cidmax + len(rows) > MAX_CID:
        raise EngineError(f"a CID-keyed font holds at most {MAX_CID} glyphs", "too_many_glyphs")
    new = {gid: cidmax + i for i, (gid, _, _) in enumerate(rows)}

    renamed: dict[str, str] = {}
    out = []
    for gid, name, b in rows:
        nm = _unique(name, taken)
        taken.add(nm)
        if nm != name:
            renamed[name] = nm
        lines = b.rstrip("\n").split("\n")
        lines[0] = f"StartChar: {nm}"
        kept = []
        for ln in lines:
            if ln.startswith(_GLYPH_PST):
                continue
            rm = _REFER.match(ln)
            if rm:
                if int(rm.group(1)) not in new:
                    continue  # a component of the left-out .notdef
                ln = f"Refer: {new[int(rm.group(1))]} " + ln[rm.end():]
            em = _ENC.match(ln)
            if em:
                ln = f"Encoding: {new[gid]} {em.group(2)} {new[gid]}"
            kept.append(ln)
        out.append("\n".join(kept))

    sub = [ln for ln in head.split("\n") if not ln.startswith(_HEAD_DROP)]
    sub_text = "\n".join(sub)
    for key in ("FontName", "FullName", "FamilyName"):
        sub_text = re.sub(rf"^{key}: .*$", f"{key}: {subname}" if key == "FontName" else
                          _line(src_head, key, subname), sub_text, count=1, flags=re.M)
    private = _PRIVATE.search(src_head + "\n")
    sub_text = _PRIVATE.sub(lambda _m: private.group(0) if private else "", sub_text + "\n").rstrip("\n")

    section = "\n".join([sub_text, f"BeginChars: {len(rows)} -1", "", "\n\n".join(out), "EndChars",
                         "EndSubSplineFont"])
    text = cid_text[:end + 1] + section + cid_text[end:]
    text = text[:m.start()] + f"BeginSubFonts: {count + 1} {cidmax + len(rows)}" + text[m.end():]
    return text, len(rows), renamed


def _line(head: str, key: str, fallback: str) -> str:
    m = re.search(rf"^{key}: .*$", head, re.M)
    return m.group(0) if m else f"{key}: {fallback}"


@command(
    "cid.insertFont",
    "Insert a font file as a new subfont of a CID-keyed font: its glyphs get the CIDs after the last one, with their "
    "outlines, widths and components (scaled to this font's em); its features are not brought. Undoable",
    mutates=True, fontId=Param(str), path=Param(str),
)
def cid_insert_font(session: Session, fontId: str, path: str) -> dict[str, Any]:
    entry = session.get(fontId)
    before = entry.font
    if not before.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    if not os.path.isfile(path):
        raise EngineError(f"file not found: {path}", "not_found")
    with tempfile.TemporaryDirectory(prefix="bilic-insert-") as d:
        # Open a copy: opening a file that is open in the app hands back that very font.
        src_path = os.path.join(d, "source" + os.path.splitext(path)[1])
        shutil.copyfile(path, src_path)
        try:
            src = session.fontforge.open(src_path)
        except (OSError, EnvironmentError) as exc:
            raise EngineError(f"could not open {os.path.basename(path)}: {exc}", "open_failed") from exc
        try:
            if src.is_cid:
                raise EngineError("that font is CID-keyed itself: flatten it first", "source_is_cid")
            if src.bitmapSizes:
                raise EngineError("fonts with bitmap strikes cannot be inserted", "has_bitmaps")
            subname = _unique(src.fontname or "Subfont", set(before.cidsubfontnames))
            for name in [n for n in src.layers if n not in ("Fore", "Back")]:
                src.removeLayer(name)
            if int(src.em) != int(before.em):
                src.em = int(before.em)
            if bool(src.is_quadratic) != bool(before.is_quadratic):
                src.is_quadratic = bool(before.is_quadratic)  # the subfont's outlines follow the CID font's curves
            src_sfd = os.path.join(d, "source.sfd")
            src.save(src_sfd)
            with open(src_sfd, encoding="utf-8", errors="surrogateescape") as fh:
                src_text = fh.read()
        finally:
            session.close_font(src)
        cid_sfd = os.path.join(d, "cid.sfd")
        save_copy(before, cid_sfd)
        with open(cid_sfd, encoding="utf-8", errors="surrogateescape") as fh:
            cid_text = fh.read()
        expected = _glyph_count(before)
        text, added, renamed = insert_subfont_sfd(cid_text, src_text, _names_everywhere(before), subname)
        out = os.path.join(d, "inserted.sfd")
        with open(out, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as fh:
            fh.write(text)
        after = session.fontforge.open(out)
    got = _glyph_count(after) if after.is_cid else -1
    if got != expected + added:
        session.close_font(after)
        raise EngineError(f"inserting kept {max(got, 0)} of {expected + added} glyphs, so the font was left as it was",
                          "insert_failed", {"expected": expected + added, "kept": got})
    after.cidsubfont = after.cidsubfontcnt - 1
    _swap(session, entry, f"Insert font {subname}", before, after)
    return {"cid": cid_info(entry.font), "added": added, "renamed": renamed, "subfont": subname,
            "history": entry.history()}
