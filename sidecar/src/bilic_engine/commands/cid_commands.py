"""CID-keyed fonts (the CID menu): the font format of large Chinese, Japanese and Korean fonts.

A CID-keyed font numbers its glyphs (CIDs) instead of naming them, against a character collection named by its ROS:
Registry, Ordering and Supplement (Adobe-Japan1-7, or Adobe-Identity-0 for a font that defines its own order). Its
glyphs sit in one or more subfonts, each with its own PostScript hinting values; the app shows the glyphs of the
current subfont. Glyph 0 (CID 0) is always .notdef.

The headless FontForge build cannot convert a font itself: it asks what to do with glyphs it cannot map, takes the
first answer (delete them) and leaves an empty font. So Convert to CID writes the font as a CID-keyed .sfd here and
opens that: each glyph keeps its place as its CID (.notdef first), and FontForge sorts out the rest on opening.

Converting, flattening and adding or removing a subfont change the font's whole structure, so their undo swaps the
whole font: the font before the change is kept, and undo puts it back (redo puts the changed one back).
"""

from __future__ import annotations

import os
import re
import shutil
import tempfile
from typing import Any

from ..model import ensure_cid_subfonts_safe, save_copy
from .cmap_file import CMap, read as read_cmap
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

_ENC = re.compile(r"^Encoding: (-?\d+) (-?\d+) (-?\d+)$", re.M)
_REFER = re.compile(r"^Refer: (\d+) ", re.M)
_KERNS = re.compile(r"^(V?Kerns2:)(.*)$", re.M)
_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_.-]{0,62}$")
MAX_SUPPLEMENT = 99


def is_cid(font) -> bool:
    return bool(font.is_cid)


def _glyph_count(font) -> int:
    """Glyphs in every subfont of a CID font (the current one's are all Python sees at a time), else in the font."""
    if not font.is_cid:
        return sum(1 for _ in font.glyphs())
    current = font.cidsubfont
    total = 0
    try:
        for i in range(font.cidsubfontcnt):
            font.cidsubfont = i
            total += sum(1 for _ in font.glyphs())
    finally:
        font.cidsubfont = current
    return total


def cid_info(font) -> dict[str, Any]:
    if not font.is_cid:
        return {"isCid": False}
    current = font.cidsubfont
    subfonts = []
    try:
        for i, name in enumerate(font.cidsubfontnames):
            font.cidsubfont = i
            subfonts.append({"index": i, "name": name, "glyphs": sum(1 for _ in font.glyphs())})
    finally:
        font.cidsubfont = current
    return {
        "isCid": True,
        "registry": font.cidregistry,
        "ordering": font.cidordering,
        "supplement": int(font.cidsupplement),
        "subfonts": subfonts,
        "current": current,
    }


# -- writing a font as a CID-keyed .sfd ------------------------------------------------

def _renumber_kerns(rest: str, new: dict[int, int]) -> str:
    """Kerns2: <glyph> <offset> "<subtable>" [{device}] ... : renumber each glyph, keep the rest as it is."""
    out, i, n = [], 0, len(rest)
    while i < n:
        m = re.compile(r"\s*(\d+) (-?\d+) ").match(rest, i)
        if not m:
            out.append(rest[i:])
            break
        out.append(rest[i:m.start(1)] + f"{new[int(m.group(1))]} {m.group(2)} ")
        i = m.end()
        if i < n and rest[i] == '"':  # the subtable name, quoted (FontForge writes quotes inside it encoded)
            j = rest.index('"', i + 1) + 1
            out.append(rest[i:j])
            i = j
        if rest.startswith(" {", i):  # a device table
            j = rest.index("}", i) + 1
            out.append(rest[i:j])
            i = j
    return "".join(out)


_ALTUNI = re.compile(r"^AltUni2:(.*)$", re.M)


def _unicodes(block: str, main: int) -> list[int]:
    """A glyph's Unicode values in its .sfd block: its own, then its alternates (AltUni2: uni.vs.flag …)."""
    out = [main] if main >= 0 else []
    m = _ALTUNI.search(block)
    if m:
        for item in m.group(1).split():
            u = int(item.split(".")[0], 16)
            if u not in out:
                out.append(u)
    return out


def to_cid_sfd(text: str, registry: str, ordering: str, supplement: int, em: int,
               by_unicode: dict[int, int] | None = None) -> tuple[str, int, dict[str, list[str]]]:
    """A font's .sfd text as a CID-keyed one, its glyph count and how glyphs were placed: .notdef becomes CID 0, and
    components and kerning are renumbered to match.

    Without `by_unicode` the other glyphs follow in their order. With it (Unicode value -> CID, from a CMap) each glyph
    takes the CID of its first Unicode value the CMap knows; glyphs it doesn't know, and glyphs whose CID another
    glyph already has, follow after the highest CID, so nothing is lost."""
    head, sep, rest = text.partition("\nBeginChars: ")
    if not sep:
        raise EngineError("the font has no glyphs to convert", "no_glyphs")
    _first, _, body = rest.partition("\n")
    chars, end, tail = body.rpartition("\nEndChars\n")
    if not end or tail.strip() != "EndSplineFont":
        raise EngineError("the font could not be read for converting", "convert_failed")
    if "\nBeginBitmapFont:" in head + chars:
        raise EngineError("fonts with bitmap strikes cannot be converted to CID", "has_bitmaps")

    blocks = chars.split("\nStartChar: ")
    lead, glyphs = blocks[0], ["StartChar: " + b for b in blocks[1:]]
    olds = []
    for g in glyphs:
        m = _ENC.search(g)
        if not m:
            raise EngineError("a glyph without an encoding line: the font could not be converted", "convert_failed")
        olds.append(int(m.group(3)))
    names = [g.split("\n", 1)[0][len("StartChar: "):].strip() for g in glyphs]
    order = sorted(range(len(glyphs)), key=lambda k: olds[k])
    notdef = names.index(".notdef") if ".notdef" in names else None
    seq = ([notdef] if notdef is not None else []) + [k for k in order if k != notdef]
    base = 0 if notdef is not None else 1  # no .notdef: a blank one is added as CID 0
    placed: dict[str, list[str]] = {"mapped": [], "unmapped": []}
    if by_unicode is None:
        new = {olds[k]: base + i for i, k in enumerate(seq)}
    else:
        new, taken = {}, {0}
        later = []
        for k in seq:
            if k == notdef:
                new[olds[k]] = 0
                continue
            m = _ENC.search(glyphs[k])
            cid = next((by_unicode[u] for u in _unicodes(glyphs[k], int(m.group(2))) if u in by_unicode), None)
            if cid is None or cid in taken:
                later.append(k)
                continue
            new[olds[k]] = cid
            taken.add(cid)
            placed["mapped"].append(names[k])
        nxt = max([*by_unicode.values(), *taken]) + 1
        for k in later:
            new[olds[k]] = nxt
            nxt += 1
            placed["unmapped"].append(names[k])
        seq = [k for k in seq if k == notdef] + sorted((k for k in seq if k != notdef), key=lambda k: new[olds[k]])

    out = []
    if notdef is None:
        out.append(f"StartChar: .notdef\nEncoding: 0 -1 0\nWidth: {em // 2}\nFlags: W\nLayerCount: 2\nEndChar\n")  # W: the width is set, so it counts as a glyph
    for k in seq:
        g = _ENC.sub(lambda m: f"Encoding: {new[int(m.group(3))]} {m.group(2)} {new[int(m.group(3))]}", glyphs[k], 1)
        g = _REFER.sub(lambda m: f"Refer: {new[int(m.group(1))]} ", g)
        g = _KERNS.sub(lambda m: m.group(1) + _renumber_kerns(m.group(2), new), g)
        out.append(g if g.endswith("\n") else g + "\n")
    count = len(seq) + base  # glyphs written
    slots = max([count, *(c + 1 for c in new.values())])  # CIDs: a CMap leaves gaps

    lines = head.split("\n")
    if not lines[0].startswith("SplineFontDB:"):
        raise EngineError("the font could not be read for converting", "convert_failed")
    keep = [ln for ln in lines[1:] if not ln.startswith(("Encoding:", "Registry:", "Ordering:", "Supplement:",
                                                         "CIDVersion:"))]
    ros = [f"Registry: {registry}", f"Ordering: {ordering}", f"Supplement: {supplement}", "CIDVersion: 1"]
    sfd = "\n".join(
        [lines[0], *keep, *ros, f"BeginSubFonts: 1 {slots}", *keep, "Encoding: Custom",
         f"BeginChars: {slots} -1", lead.rstrip("\n"), "".join(out).rstrip("\n"),
         "EndChars", "EndSubSplineFont", "EndSubFonts", "EndSplineFont", ""])
    return sfd, count, placed


# -- history: swapping the whole font -----------------------------------------------------

def _swap(session: Session, entry: OpenFont, label: str, before, after) -> None:
    def put(font):
        def run() -> None:
            entry.font = font
        return run

    entry.font = after
    entry.record(HistoryEntry(label, [], put(before), put(after), reload=True))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=[], reload=True)


def font_copy(session: Session, font):
    """An independent copy of a font. FontForge links a font to the file it saved last and opening that file hands
    back the same font (closing the "copy" would close the font itself), so the copy opens a second file."""
    with tempfile.TemporaryDirectory(prefix="bilic-copy-") as d:
        saved, copy = os.path.join(d, "font.sfd"), os.path.join(d, "copy.sfd")
        save_copy(font, saved)
        shutil.copyfile(saved, copy)
        return session.fontforge.open(copy)


def _copy(session: Session, entry: OpenFont):
    return font_copy(session, entry.font)


def _check_ros(registry: Any, ordering: Any, supplement: Any) -> tuple[str, str, int]:
    for label, v in (("registry", registry), ("ordering", ordering)):
        if not isinstance(v, str) or not _NAME.match(v):
            raise EngineError(f"the {label} is a name of letters, digits, '.', '_' or '-' (like Adobe or Japan1)",
                              "invalid_params")
    if not isinstance(supplement, int) or isinstance(supplement, bool) or not 0 <= supplement <= MAX_SUPPLEMENT:
        raise EngineError(f"the supplement is a whole number from 0 to {MAX_SUPPLEMENT}", "invalid_params")
    return registry, ordering, supplement


def _result(entry: OpenFont) -> dict[str, Any]:
    return {"cid": cid_info(entry.font), "history": entry.history()}


# -- commands ------------------------------------------------------------------------------

@command("cid.info", "Whether the font is CID-keyed, its ROS (registry, ordering, supplement) and its subfonts",
         fontId=Param(str))
def cid_info_command(session: Session, fontId: str) -> dict[str, Any]:
    return cid_info(session.get(fontId).font)


@command(
    "cid.convert", "Convert the font to a CID-keyed font: each glyph keeps its place as its CID, .notdef is CID 0. "
    "Use Adobe-Identity-0 (the default) unless the glyphs follow a known character collection", mutates=True,
    fontId=Param(str), registry=Param(str, False, "default Adobe"), ordering=Param(str, False, "default Identity"),
    supplement=Param(int, False, "default 0"),
)
def cid_convert(session: Session, fontId: str, registry: str = "Adobe", ordering: str = "Identity",
                supplement: int = 0) -> dict[str, Any]:
    entry = session.get(fontId)
    before = entry.font
    if before.is_cid:
        raise EngineError("the font is already CID-keyed", "already_cid")
    registry, ordering, supplement = _check_ros(registry, ordering, supplement)
    expected = _glyph_count(before)
    if expected == 0:
        raise EngineError("the font has no glyphs to convert", "no_glyphs")
    with tempfile.TemporaryDirectory(prefix="bilic-cid-") as d:
        src = os.path.join(d, "font.sfd")
        before.save(src)  # as autosave does: the app saves to entry.save_path, not the file FontForge remembers
        with open(src, encoding="utf-8", errors="surrogateescape") as fh:
            text = fh.read()
        sfd, count, _ = to_cid_sfd(text, registry, ordering, supplement, int(before.em))
        dst = os.path.join(d, "cid.sfd")
        with open(dst, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as fh:
            fh.write(sfd)
        after = session.fontforge.open(dst)
    got = _glyph_count(after) if after.is_cid else -1
    if got != count or count < expected:
        session.close_font(after)  # opened last: a plain close crashes later
        raise EngineError(f"converting kept {max(got, 0)} of {expected} glyphs, so the font was left as it was",
                          "convert_failed", {"expected": expected, "kept": got})
    _swap(session, entry, "Convert to CID", before, after)
    return _result(entry)


@command(
    "cid.setInfo", "Change a CID-keyed font's ROS: registry, ordering and supplement", mutates=True,
    fontId=Param(str), registry=Param(str, False), ordering=Param(str, False), supplement=Param(int, False),
)
def cid_set_info(session: Session, fontId: str, registry: str | None = None, ordering: str | None = None,
                 supplement: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    old = (font.cidregistry, font.cidordering, int(font.cidsupplement))
    new = _check_ros(old[0] if registry is None else registry, old[1] if ordering is None else ordering,
                     old[2] if supplement is None else supplement)
    if new == old:
        return _result(entry)

    def put(ros: tuple[str, str, int]):
        def run() -> None:
            f = entry.font
            f.cidregistry, f.cidordering, f.cidsupplement = ros
        return run

    put(new)()
    entry.record(HistoryEntry("Change CID font info", [], put(old), put(new)))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=[], fields=["cid"])
    return _result(entry)


@command("cid.selectSubfont", "Show the glyphs of another subfont of a CID-keyed font", fontId=Param(str),
         index=Param(int))
def cid_select_subfont(session: Session, fontId: str, index: int) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    if not 0 <= index < font.cidsubfontcnt:
        raise EngineError(f"the font has subfonts 0 to {font.cidsubfontcnt - 1}", "invalid_params")
    if index != font.cidsubfont:
        font.cidsubfont = index
        session.emit("font.changed", fontId=entry.id, dirty=entry.dirty, glyphs=[], reload=True)
    return _result(entry)


@command("cid.addSubfont", "Add an empty subfont to a CID-keyed font and show it", mutates=True, fontId=Param(str))
def cid_add_subfont(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    if not entry.font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    before = _copy(session, entry)
    before.cidsubfont = entry.font.cidsubfont
    after = entry.font
    after.cidInsertBlankSubFont()
    # Before anything reads the new subfont's OS/2 values, which would never return for a subfont with no glyph.
    ensure_cid_subfonts_safe(after)
    _swap(session, entry, "Add subfont", before, after)
    return _result(entry)


@command("cid.removeSubfont", "Remove a subfont, with its glyphs, from a CID-keyed font (undoable)", mutates=True,
         fontId=Param(str), index=Param(int, False, "default the subfont shown"))
def cid_remove_subfont(session: Session, fontId: str, index: int | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if not font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    if font.cidsubfontcnt < 2:
        raise EngineError("a CID-keyed font keeps at least one subfont", "last_subfont")
    index = font.cidsubfont if index is None else index
    if not 0 <= index < font.cidsubfontcnt:
        raise EngineError(f"the font has subfonts 0 to {font.cidsubfontcnt - 1}", "invalid_params")
    before = _copy(session, entry)
    before.cidsubfont = font.cidsubfont
    font.cidsubfont = index  # FontForge removes the subfont shown
    font.cidRemoveSubFont()
    _swap(session, entry, "Remove subfont", before, font)
    return _result(entry)


@command("cid.flatten", "Turn a CID-keyed font back into an ordinary font holding the glyphs of all its subfonts",
         mutates=True, fontId=Param(str))
def cid_flatten(session: Session, fontId: str) -> dict[str, Any]:
    entry = session.get(fontId)
    if not entry.font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    expected = _glyph_count(entry.font)
    before = entry.font
    after = _copy(session, entry)
    after.cidFlatten()
    got = _glyph_count(after)
    if after.is_cid or got < expected:
        session.close_font(after)  # opened last: a plain close crashes later
        raise EngineError(f"flattening kept {got} of {expected} glyphs, so the font was left as it was",
                          "flatten_failed", {"expected": expected, "kept": got})
    _swap(session, entry, "Flatten CID font", before, after)
    return _result(entry)


# -- by CMap (M20.6) -------------------------------------------------------------------------
# FontForge's own cidConvertByCmap and cidFlattenByCMap are not used: a CMap file they cannot parse crashes the
# engine, Convert matches glyphs by their place in the font's encoding (so a font in any other order loses every
# glyph but .notdef), and Flatten gives the glyphs it cannot map the code of another glyph. The CMap is read and
# checked here (cmap_file), and glyphs are matched by their Unicode values.

SAMPLE = 12  # glyph names listed in a result


def _unicode_cmap(path: str) -> CMap:
    cm = read_cmap(path)
    if cm.unicode is None:
        raise EngineError(f"{cm.name} maps a legacy encoding, not Unicode: pick a Unicode CMap (its name starts with "
                          "Uni, like UniJIS-UTF32-H)", "not_unicode_cmap", cm.info())
    return cm


@command("cid.readCMap", "Read a CMap file (like UniJIS-UTF32-H from Adobe's cmap-resources): its name, ROS, "
         "whether it is vertical and Unicode, and how many codes and CIDs it maps", path=Param(str))
def cid_read_cmap(session: Session, path: str) -> dict[str, Any]:
    return read_cmap(path).info()


@command(
    "cid.convertByCMap", "Convert the font to a CID-keyed font ordered by a Unicode CMap: each glyph takes the CID "
    "its Unicode value maps to, and the font takes the CMap's ROS. Glyphs the CMap doesn't map are kept after the "
    "last CID. dryRun reports the placing without changing the font", mutates=True,
    fontId=Param(str), path=Param(str), dryRun=Param(bool, False),
)
def cid_convert_by_cmap(session: Session, fontId: str, path: str, dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    before = entry.font
    if before.is_cid:
        raise EngineError("the font is already CID-keyed", "already_cid")
    cm = _unicode_cmap(path)
    registry, ordering, supplement = _check_ros(cm.registry or "Adobe", cm.ordering or "Identity", cm.supplement)
    expected = _glyph_count(before)
    if expected == 0:
        raise EngineError("the font has no glyphs to convert", "no_glyphs")
    with tempfile.TemporaryDirectory(prefix="bilic-cid-") as d:
        src = os.path.join(d, "font.sfd")
        before.save(src)
        with open(src, encoding="utf-8", errors="surrogateescape") as fh:
            text = fh.read()
        sfd, count, placed = to_cid_sfd(text, registry, ordering, supplement, int(before.em), cm.by_unicode())
        report = {"cmap": cm.info(), "mapped": len(placed["mapped"]), "unmapped": len(placed["unmapped"]),
                  "unmappedNames": placed["unmapped"][:SAMPLE]}
        if dryRun:
            return {"dryRun": True, **report}
        dst = os.path.join(d, "cid.sfd")
        with open(dst, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as fh:
            fh.write(sfd)
        after = session.fontforge.open(dst)
    got = _glyph_count(after) if after.is_cid else -1
    if got != count or count < expected:
        session.close_font(after)
        raise EngineError(f"converting kept {max(got, 0)} of {expected} glyphs, so the font was left as it was",
                          "convert_failed", {"expected": expected, "kept": got})
    _swap(session, entry, "Convert to CID by CMap", before, after)
    return {**_result(entry), **report}


def _cids_by_name(font) -> dict[str, int]:
    """Each glyph's CID (its place in its subfont) by glyph name, over every subfont."""
    current = font.cidsubfont
    out: dict[str, int] = {}
    try:
        for i in range(font.cidsubfontcnt):
            font.cidsubfont = i
            for g in font.glyphs():
                out[g.glyphname] = g.encoding
    finally:
        font.cidsubfont = current
    return out


@command(
    "cid.flattenByCMap", "Turn a CID-keyed font into an ordinary font and give each glyph the Unicode values a "
    "Unicode CMap maps to its CID (the first as its code, others as alternates). Glyphs the CMap doesn't map keep "
    "what they had. Use a horizontal (-H) CMap: a vertical one gives the codes to the vertical forms. dryRun reports "
    "without changing the font", mutates=True, fontId=Param(str), path=Param(str), dryRun=Param(bool, False),
)
def cid_flatten_by_cmap(session: Session, fontId: str, path: str, dryRun: bool = False) -> dict[str, Any]:
    entry = session.get(fontId)
    if not entry.font.is_cid:
        raise EngineError("the font is not CID-keyed", "not_cid")
    cm = _unicode_cmap(path)
    by_cid = cm.by_cid()
    names = _cids_by_name(entry.font)
    mapped = sorted((n for n, c in names.items() if c in by_cid and c != 0), key=lambda n: names[n])
    unmapped = sorted((n for n, c in names.items() if c not in by_cid and c != 0), key=lambda n: names[n])
    report = {"cmap": cm.info(), "mapped": len(mapped), "unmapped": len(unmapped),
              "unmappedNames": unmapped[:SAMPLE]}
    if cm.registry and (cm.registry, cm.ordering) != (entry.font.cidregistry, entry.font.cidordering):
        report["rosMismatch"] = f"{cm.registry}-{cm.ordering}"
    if dryRun:
        return {"dryRun": True, **report}
    expected = _glyph_count(entry.font)
    before = entry.font
    after = _copy(session, entry)
    after.cidFlatten()
    got = _glyph_count(after)
    if after.is_cid or got < expected:
        session.close_font(after)
        raise EngineError(f"flattening kept {got} of {expected} glyphs, so the font was left as it was",
                          "flatten_failed", {"expected": expected, "kept": got})
    wide = False
    for g in after.glyphs():
        codes = by_cid.get(names.get(g.glyphname, -1))
        if not codes or g.glyphname == ".notdef":
            continue
        g.unicode = codes[0]
        g.altuni = tuple((u, -1, 0) for u in codes[1:]) or None
        wide = wide or max(codes) > 0xFFFF
    after.encoding = "UnicodeFull" if wide else "UnicodeBmp"
    _swap(session, entry, "Flatten CID font by CMap", before, after)
    return {**_result(entry), **report}
