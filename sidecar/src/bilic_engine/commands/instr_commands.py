"""TrueType instructions by hand (M20.2): a glyph's instructions as text, the font-wide tables fpgm (function
definitions), prep (the control program run at every size), cvt (the control values instructions refer to) and the
maxp limits they need, and Remove instruction tables.

Instructions are written the way FontForge shows them, one instruction or pushed number per line, such as
SVTCA[y-axis], PUSHB_1 followed by its number, MDAP[rnd]. They only apply to quadratic (TrueType) outlines.
Everything here is one undo step and is saved with the font and written into exported TrueType fonts.

The cvt table is read and written as its bytes (big-endian 16-bit values): FontForge's font.cvt object keeps
showing the old values after the table is removed.
"""

from __future__ import annotations

import struct
from typing import Any

from .glyph_commands import _glyph
from .hint_commands import _apply, _quadratic
from .registry import EngineError, Param, command
from .session import HistoryEntry, OpenFont, Session

CODE_TABLES = ("fpgm", "prep")
MAXP = {  # FontForge attribute: (key, the largest value it takes)
    "zones": ("maxp_zones", 2), "twilightPoints": ("maxp_twilightPtCnt", 65535),
    "storage": ("maxp_storageCnt", 65535), "stackDepth": ("maxp_maxStackDepth", 65535),
    "functionDefs": ("maxp_FDEFs", 65535), "instructionDefs": ("maxp_IDEFs", 65535),
}
MAX_CODE = 65535  # bytes in one table or one glyph's instructions


def _need_truetype(entry: OpenFont) -> None:
    if not _quadratic(entry):
        raise EngineError("TrueType instructions need quadratic (TrueType) outlines; this font's outlines are cubic "
                          "(PostScript), which use hints instead", "not_truetype")


def to_text(session: Session, code: bytes | None) -> str | None:
    if code is None:
        return None
    if not code:
        return ""
    text = session.fontforge.unParseTTInstrs(bytes(code))
    return (text.decode("utf-8", "replace") if isinstance(text, bytes) else text).rstrip("\n")


def parse(session: Session, text: str, where: str) -> bytes:
    if not isinstance(text, str):
        raise EngineError(f"{where}: instructions are text", "invalid_params")
    if not text.strip():
        return b""
    # FontForge reads any word it does not know as SVTCA[y-axis] (byte 0) without a word of warning, so each word is
    # checked first: one that reads as byte 0 on its own must be an SVTCA.
    for word in text.split():
        if word.lstrip("+-").isdigit():
            continue
        try:
            alone = bytes(session.fontforge.parseTTInstrs(word))
        except (TypeError, ValueError):
            continue  # a known instruction that wants what follows it (NPUSHB and its count, say)
        if alone == b"\x00" and not word.upper().startswith("SVTCA"):
            raise EngineError(f"{where}: '{word}' is not a TrueType instruction", "invalid_instructions")
    try:
        code = bytes(session.fontforge.parseTTInstrs(text))
    except (TypeError, ValueError) as exc:
        raise EngineError(f"{where}: the instructions could not be read. Check the brackets of each instruction and "
                          "that pushed numbers fit (0 to 255 after PUSHB, -32768 to 32767 after PUSHW)",
                          "invalid_instructions") from exc
    if len(code) > MAX_CODE:
        raise EngineError(f"{where}: at most {MAX_CODE} bytes of instructions", "invalid_params")
    return code


def _cvt(font) -> list[int] | None:
    data = font.getTableData("cvt ")
    if data is None:
        return None
    data = bytes(data)
    return list(struct.unpack(f">{len(data) // 2}h", data[: len(data) // 2 * 2]))


def _maxp(font) -> dict[str, int]:
    return {key: int(getattr(font, attr)) for key, (attr, _) in MAXP.items()}


def _state(font) -> dict[str, Any]:
    return {
        "fpgm": None if font.getTableData("fpgm") is None else bytes(font.getTableData("fpgm")),
        "prep": None if font.getTableData("prep") is None else bytes(font.getTableData("prep")),
        "cvt": None if font.getTableData("cvt ") is None else bytes(font.getTableData("cvt ")),
        "maxp": _maxp(font),
    }


def _put_state(entry: OpenFont, st: dict[str, Any]):
    def run() -> None:
        font = entry.font
        for tag, key in (("fpgm", "fpgm"), ("prep", "prep"), ("cvt ", "cvt")):
            font.setTableData(tag, st[key])  # None removes the table
        for key, (attr, _) in MAXP.items():
            setattr(font, attr, st["maxp"][key])
    return run


def tables_of(session: Session, entry: OpenFont) -> dict[str, Any]:
    font = entry.font
    st = _state(font)
    return {
        "fpgm": to_text(session, st["fpgm"]),
        "prep": to_text(session, st["prep"]),
        "cvt": _cvt(font),
        "maxp": st["maxp"],
        "quadratic": _quadratic(entry),
        "instructedGlyphs": sum(1 for g in font.glyphs() if g.ttinstrs),
    }


def _record(session: Session, entry: OpenFont, label: str, before: dict, glyphs: list[str] | None = None,
            glyph_before: dict | None = None) -> None:
    after = _state(entry.font)
    glyph_after = {n: bytes(entry.font[n].ttinstrs or b"") for n in (glyph_before or {})}

    def put_glyphs(states: dict[str, bytes]) -> None:
        for n, code in states.items():
            if n in entry.font:
                entry.font[n].ttinstrs = code

    def undo() -> None:
        _put_state(entry, before)()
        put_glyphs(glyph_before or {})

    def redo() -> None:
        _put_state(entry, after)()
        put_glyphs(glyph_after)

    entry.record(HistoryEntry(label, glyphs or [], undo, redo))
    entry.dirty = True
    session.emit("font.changed", fontId=entry.id, dirty=True, glyphs=glyphs or [], fields=["instructions"])


# -- one glyph ---------------------------------------------------------------------------

@command("instr.get", "One glyph's TrueType instructions as text (one instruction or pushed number per line)",
         fontId=Param(str), name=Param(str))
def instr_get(session: Session, fontId: str, name: str) -> dict[str, Any]:
    entry = session.get(fontId)
    g = _glyph(entry, name)
    code = bytes(g.ttinstrs or b"")
    return {"name": name, "text": to_text(session, code), "bytes": len(code), "quadratic": _quadratic(entry)}


@command(
    "instr.set",
    "Set one glyph's TrueType instructions from text, written as instr.get gives them (SVTCA[y-axis], PUSHB_1, 0, "
    "MDAP[rnd], one per line); empty text removes them. Undoable",
    mutates=True, fontId=Param(str), name=Param(str), text=Param(str),
)
def instr_set(session: Session, fontId: str, name: str, text: str) -> dict[str, Any]:
    entry = session.get(fontId)
    _need_truetype(entry)
    _glyph(entry, name)
    code = parse(session, text, name)
    result = _apply(session, entry, f"Instructions of {name}", [name], lambda g: setattr(g, "ttinstrs", code))
    return {**result, "bytes": len(code)}


# -- the font-wide tables --------------------------------------------------------------------

@command("instr.tables", "The TrueType instruction tables: fpgm and prep as text (null when the font has none), cvt "
         "as a list of numbers (null when none), and the maxp limits instructions need", fontId=Param(str))
def instr_tables(session: Session, fontId: str) -> dict[str, Any]:
    return tables_of(session, session.get(fontId))


@command(
    "instr.setTables",
    "Set TrueType instruction tables: fpgm and prep as instruction text (null removes the table), cvt as a list of "
    "16-bit numbers (null removes it), maxp as some of zones (1 or 2), twilightPoints, storage, stackDepth, "
    "functionDefs, instructionDefs. Only what is given changes; one undo step",
    mutates=True, fontId=Param(str), fpgm=Param(str, False, "null removes it"),
    prep=Param(str, False, "null removes it"), cvt=Param(list, False, "null removes it"), maxp=Param(dict, False),
    remove=Param(list, False, "tables to remove: some of fpgm, prep, cvt"),
)
def instr_set_tables(session: Session, fontId: str, fpgm: str | None = None, prep: str | None = None,
                     cvt: list | None = None, maxp: dict | None = None, remove: list | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    _need_truetype(entry)
    remove = remove or []
    if not isinstance(remove, list) or any(t not in ("fpgm", "prep", "cvt") for t in remove):
        raise EngineError("remove is some of fpgm, prep, cvt", "invalid_params")
    codes = {t: parse(session, v, t) for t, v in (("fpgm", fpgm), ("prep", prep)) if v is not None}
    cvt_bytes = None
    if cvt is not None:
        if len(cvt) > 32767 or any(isinstance(v, bool) or not isinstance(v, int) or not -32768 <= v <= 32767
                                   for v in cvt):
            raise EngineError("cvt values are whole numbers from -32768 to 32767", "invalid_params")
        cvt_bytes = struct.pack(f">{len(cvt)}h", *cvt)
    limits = {}
    for k, v in (maxp or {}).items():
        if k not in MAXP:
            raise EngineError(f"maxp keys are {', '.join(MAXP)}", "invalid_params")
        low = 1 if k == "zones" else 0
        if isinstance(v, bool) or not isinstance(v, int) or not low <= v <= MAXP[k][1]:
            raise EngineError(f"maxp {k} is a whole number from {low} to {MAXP[k][1]}", "invalid_params")
        limits[k] = v
    if not (codes or cvt_bytes is not None or limits or remove):
        raise EngineError("give fpgm, prep, cvt, maxp or remove", "invalid_params")

    font = entry.font
    before = _state(font)
    for t, code in codes.items():
        font.setTableData(t, code)
    if cvt_bytes is not None:
        font.setTableData("cvt ", cvt_bytes)
    for t in remove:
        font.setTableData("cvt " if t == "cvt" else t, None)
    for k, v in limits.items():
        setattr(font, MAXP[k][0], v)
    if _state(font) != before:
        _record(session, entry, "Change instruction tables", before)
    return {**tables_of(session, entry), "history": entry.history()}


@command(
    "instr.removeTables",
    "Remove instruction tables: fpgm, prep and cvt, and (glyphs true, the default) every glyph's instructions, "
    "which call into those tables. Undoable",
    mutates=True, fontId=Param(str), glyphs=Param(bool, False, "default true"),
)
def instr_remove_tables(session: Session, fontId: str, glyphs: bool = True) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    before = _state(font)
    glyph_before = {g.glyphname: bytes(g.ttinstrs) for g in font.glyphs() if g.ttinstrs} if glyphs else {}
    for tag in ("fpgm", "prep", "cvt "):
        font.setTableData(tag, None)
    for n in glyph_before:
        font[n].ttinstrs = b""
    changed = _state(font) != before or bool(glyph_before)
    if changed:
        _record(session, entry, "Remove instruction tables", before, list(glyph_before), glyph_before)
    return {**tables_of(session, entry), "changed": list(glyph_before), "history": entry.history()}
