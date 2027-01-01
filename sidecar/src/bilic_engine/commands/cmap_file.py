"""Reading a PostScript CMap file (Adobe's cmap-resources, such as UniJIS-UTF32-H): which character codes map to
which CIDs of a character collection.

FontForge can read these itself, but a file it cannot parse crashes it outright, and its results by CMap are not
safe (see cid_commands), so the engine reads the file here, checks it, and does the mapping on its own.

Only what a CID mapping needs is read: the CMap's name, its ROS (CIDSystemInfo), its writing mode, its code space,
and its cidrange / cidchar entries. `usecmap` (a -V CMap builds on its -H one) is followed to files in the same
folder. For a Unicode CMap (Uni…, …UTF8/16/32…, …UCS2…) the codes are read as Unicode values.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from .registry import EngineError

MAX_BYTES = 16 * 1024 * 1024  # Adobe's largest CMaps are a few MB
MAX_CODES = 2_000_000
MAX_CID = 65535
MAX_DEPTH = 4  # usecmap chains

_COMMENT = re.compile(r"%[^\n]*")
_BLOCK = re.compile(r"(\d+)\s+begin(codespacerange|cidrange|cidchar|notdefrange|notdefchar|bfrange|bfchar)\b(.*?)"
                    r"\bend\2\b", re.S)
_HEX = r"<\s*([0-9A-Fa-f\s]*)>"
_RANGE = re.compile(_HEX + r"\s*" + _HEX + r"\s*(\d+)")
_CHAR = re.compile(_HEX + r"\s*(\d+)")
_SPACE = re.compile(_HEX + r"\s*" + _HEX)
_NAME = re.compile(r"/CMapName\s+/([A-Za-z0-9._+-]+)\s+def")
_USE = re.compile(r"/([A-Za-z0-9._+-]+)\s+usecmap")
_WMODE = re.compile(r"/WMode\s+(\d+)\s+def")
_STR = r"\(([^()\\]*)\)"
_REG = re.compile(r"/Registry\s+" + _STR)
_ORD = re.compile(r"/Ordering\s+" + _STR)
_SUP = re.compile(r"/Supplement\s+(\d+)")
_FILE = re.compile(r"^[A-Za-z0-9._+-]{1,120}$")


@dataclass
class CMap:
    name: str
    registry: str
    ordering: str
    supplement: int
    wmode: int
    unicode: str | None  # "utf8" | "utf16" | "utf32" (UCS-2 and UTF-32 read the same) | None
    codes: dict[bytes, int] = field(default_factory=dict)  # character code (its bytes) -> CID

    def by_unicode(self) -> dict[int, int]:
        """Unicode value -> CID, for a Unicode CMap (codes that are not whole characters are left out)."""
        out: dict[int, int] = {}
        for code, cid in self.codes.items():
            u = decode(code, self.unicode)
            if u is not None and u not in out:
                out[u] = cid
        return out

    def by_cid(self) -> dict[int, list[int]]:
        """CID -> its Unicode values, lowest first (a CMap may map several characters to one glyph)."""
        out: dict[int, list[int]] = {}
        for u, cid in sorted(self.by_unicode().items()):
            out.setdefault(cid, []).append(u)
        return out

    def info(self) -> dict:
        cids = set(self.codes.values())
        return {"name": self.name, "registry": self.registry, "ordering": self.ordering,
                "supplement": self.supplement, "vertical": self.wmode == 1, "unicode": self.unicode is not None,
                "codes": len(self.codes), "cids": len(cids), "maxCid": max(cids, default=0)}


def unicode_kind(name: str) -> str | None:
    n = name.upper()
    if "UTF8" in n or "UTF-8" in n:
        return "utf8"
    if "UTF16" in n or "UTF-16" in n:
        return "utf16"
    if "UTF32" in n or "UTF-32" in n or "UCS2" in n or "UCS-2" in n or n.startswith("UNI"):
        return "utf32"  # a plain number either way
    return None


def decode(code: bytes, kind: str | None) -> int | None:
    """A code's Unicode value, or None if it is not one whole character."""
    try:
        if kind == "utf8":
            s = code.decode("utf-8")
        elif kind == "utf16":
            s = code.decode("utf-16-be")
        elif kind == "utf32":
            u = int.from_bytes(code, "big")
            return u if u <= 0x10FFFF and not 0xD800 <= u <= 0xDFFF else None
        else:
            return None
    except UnicodeDecodeError:
        return None
    return ord(s) if len(s) == 1 else None


def _bytes(h: str, what: str) -> bytes:
    h = re.sub(r"\s+", "", h)
    if not h or len(h) % 2 or len(h) > 8:
        raise EngineError(f"the CMap has a code of the wrong length ({what})", "bad_cmap")
    return bytes.fromhex(h)


def _cid(v: str) -> int:
    n = int(v)
    if n > MAX_CID:
        raise EngineError(f"the CMap maps to CID {n}; CIDs go up to {MAX_CID}", "bad_cmap")
    return n


def _step(lo: bytes, i: int) -> bytes:
    return (int.from_bytes(lo, "big") + i).to_bytes(len(lo), "big")


def parse(text: str, name_hint: str = "") -> tuple[CMap, str | None]:
    """A CMap's own entries, and the name of the CMap it builds on (usecmap), if any."""
    text = _COMMENT.sub("", text)
    if "begincmap" not in text or "endcmap" not in text:
        raise EngineError("this is not a CMap file (it has no begincmap … endcmap)", "bad_cmap")
    m = _NAME.search(text)
    name = m.group(1) if m else name_hint
    reg, ordr, sup = _REG.search(text), _ORD.search(text), _SUP.search(text)
    wm = _WMODE.search(text)
    use = _USE.search(text)
    cm = CMap(name=name, registry=reg.group(1) if reg else "", ordering=ordr.group(1) if ordr else "",
              supplement=int(sup.group(1)) if sup else 0, wmode=int(wm.group(1)) if wm else 0,
              unicode=unicode_kind(name))
    for b in _BLOCK.finditer(text):
        kind, body = b.group(2), b.group(3)
        if kind == "cidrange":
            for r in _RANGE.finditer(body):
                lo, hi, cid = _bytes(r.group(1), "cidrange"), _bytes(r.group(2), "cidrange"), _cid(r.group(3))
                if len(lo) != len(hi) or hi < lo:
                    raise EngineError("the CMap has a cidrange whose end comes before its start", "bad_cmap")
                n = int.from_bytes(hi, "big") - int.from_bytes(lo, "big") + 1
                if len(cm.codes) + n > MAX_CODES:
                    raise EngineError(f"the CMap maps more than {MAX_CODES:,} codes", "bad_cmap")
                if cid + n - 1 > MAX_CID:
                    raise EngineError(f"the CMap maps past CID {MAX_CID}", "bad_cmap")
                for i in range(n):
                    cm.codes[_step(lo, i)] = cid + i
        elif kind == "cidchar":
            for r in _CHAR.finditer(body):
                cm.codes[_bytes(r.group(1), "cidchar")] = _cid(r.group(2))
                if len(cm.codes) > MAX_CODES:
                    raise EngineError(f"the CMap maps more than {MAX_CODES:,} codes", "bad_cmap")
        elif kind in ("bfrange", "bfchar"):
            raise EngineError("this is a ToUnicode CMap (it maps to text, not to CIDs)", "bad_cmap")
    return cm, use.group(1) if use else None


def read(path: str) -> CMap:
    """Read a CMap file and the CMaps it builds on (from the same folder)."""
    chain: list[CMap] = []
    seen: set[str] = set()
    cur: str | None = path
    while cur:
        if len(chain) > MAX_DEPTH:
            raise EngineError("the CMap builds on too many others (usecmap)", "bad_cmap")
        key = os.path.normcase(os.path.abspath(cur))
        if key in seen:
            raise EngineError("the CMap builds on itself (usecmap)", "bad_cmap")
        seen.add(key)
        try:
            size = os.path.getsize(cur)
        except OSError:
            if chain:
                raise EngineError(f"the CMap builds on {os.path.basename(cur)}, which is not in the same folder",
                                  "cmap_missing") from None
            raise EngineError(f"no file at {cur}", "not_found") from None
        if size > MAX_BYTES:
            raise EngineError("the file is too large to be a CMap", "bad_cmap")
        with open(cur, "rb") as fh:
            raw = fh.read()
        try:
            text = raw.decode("latin-1")
        except UnicodeDecodeError:  # pragma: no cover - latin-1 reads any bytes
            raise EngineError("this is not a CMap file", "bad_cmap") from None
        if "\x00" in text:
            raise EngineError("this is not a CMap file (it is binary)", "bad_cmap")
        cm, use = parse(text, os.path.basename(cur))
        chain.append(cm)
        if use:
            if not _FILE.match(use):
                raise EngineError("the CMap builds on a file with an odd name", "bad_cmap")
            cur = os.path.join(os.path.dirname(cur), use)
        else:
            cur = None
    top = chain[0]
    codes: dict[bytes, int] = {}
    for cm in reversed(chain):  # the CMap built on first; its own entries win
        codes.update(cm.codes)
    if not codes:
        raise EngineError("the CMap maps no codes to CIDs", "bad_cmap")
    base = chain[-1]
    return CMap(name=top.name, registry=top.registry or base.registry, ordering=top.ordering or base.ordering,
                supplement=top.supplement or base.supplement, wmode=top.wmode, unicode=top.unicode, codes=codes)
