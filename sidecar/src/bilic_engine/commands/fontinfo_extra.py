"""Font Info, stage 2 (M17.8): grid fitting (gasp), the optical size feature, style set names, mark classes, OS/2
Unicode ranges and code pages, and the layers and lookups lists.

Each value here is read by `read(font, key)` and written by `write(font, key, value)` after `coerce(font, key, value)`
checked it, so fontInfo.set can put any of them in its one undo step. Layers and lookups change the font's structure
and have commands of their own (font.addLayer, font.removeLayer, font.removeLookups).

FontForge always works out the OS/2 Unicode ranges and code pages itself when it writes a font, so custom ones are
kept in the BilicFont data block and written into the exported file afterwards (see apply_os2_ranges)."""

from __future__ import annotations

from typing import Any

from .metrics_keys import read_data, write_data
from .registry import EngineError

GASP_FLAGS = ("gridfit", "antialias", "symmetric-smoothing", "gridfit+smoothing")
STYLE_SETS = [f"ss{i:02d}" for i in range(1, 21)]

# OS/2 code page bits (OpenType spec); the others are reserved.
CODE_PAGES = {
    0: "1252 Latin 1", 1: "1250 Latin 2: Eastern Europe", 2: "1251 Cyrillic", 3: "1253 Greek", 4: "1254 Turkish",
    5: "1255 Hebrew", 6: "1256 Arabic", 7: "1257 Windows Baltic", 8: "1258 Vietnamese", 16: "874 Thai",
    17: "932 JIS/Japan", 18: "936 Chinese: Simplified", 19: "949 Korean Wansung", 20: "950 Chinese: Traditional",
    21: "1361 Korean Johab", 29: "Macintosh Character Set (US Roman)", 30: "OEM Character Set", 31: "Symbol",
    48: "869 IBM Greek", 49: "866 MS-DOS Russian", 50: "865 MS-DOS Nordic", 51: "864 Arabic",
    52: "863 MS-DOS Canadian French", 53: "862 Hebrew", 54: "861 MS-DOS Icelandic", 55: "860 MS-DOS Portuguese",
    56: "857 IBM Turkish", 57: "855 IBM Cyrillic", 58: "852 Latin 2", 59: "775 MS-DOS Baltic", 60: "737 Greek",
    61: "708 Arabic; ASMO 708", 62: "850 WE/Latin 1", 63: "437 US",
}

EXTRA_KEYS = ("gasp", "sizeFeature", "styleSetNames", "markClasses", "os2Ranges")


def _invalid(message: str) -> EngineError:
    return EngineError(message, "invalid_params")


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _unicode_range_names() -> list[str]:
    try:
        from fontTools.ttLib.tables.O_S_2f_2 import OS2_UNICODE_RANGES
    except ImportError:  # pragma: no cover - fontTools is a dependency
        return [f"Bit {i}" for i in range(128)]
    names = [", ".join(n for n, _ in ranges) for ranges in OS2_UNICODE_RANGES]
    return names + ["Reserved"] * (128 - len(names))


def _auto_ranges(font) -> tuple[list[int], list[int]]:
    """The Unicode range and code page bits the font's characters call for (what an export would set)."""
    try:
        from fontTools.ttLib.tables.O_S_2f_2 import calcCodePageRanges, intersectUnicodeRanges
    except ImportError:  # pragma: no cover
        return [], []
    chars = {g.unicode for g in font.glyphs() if g.unicode >= 0}
    pages = sorted(calcCodePageRanges(chars))
    # FontForge falls back to Latin 1 when no code page matches (a font of plain ASCII, say), so do the same here.
    if not pages and chars:
        pages = [0]
    return sorted(intersectUnicodeRanges(chars)), pages


def custom_ranges(font) -> dict[str, list[int]] | None:
    raw = read_data(font).get("os2Ranges")
    if not isinstance(raw, dict):
        return None
    uni = [b for b in raw.get("unicode") or [] if isinstance(b, int) and 0 <= b < 128]
    cps = [b for b in raw.get("codePages") or [] if isinstance(b, int) and 0 <= b < 64]
    return {"unicode": sorted(set(uni)), "codePages": sorted(set(cps))}


def read(font, key: str) -> Any:
    if key == "gasp":
        return {"version": int(font.gasp_version), "ranges": [{"ppem": p, "flags": list(f)} for p, f in font.gasp]}
    if key == "sizeFeature":
        sf = font.size_feature
        if not sf:
            return None
        size = float(sf[0])
        if len(sf) == 1:
            return {"designSize": size, "low": 0, "high": 0, "styleId": 0, "names": []}
        return {"designSize": size, "low": float(sf[1]), "high": float(sf[2]), "styleId": int(sf[3]),
                "names": [{"language": lang, "value": v} for lang, v in sf[4]]}
    if key == "styleSetNames":
        return [{"language": lang, "tag": tag, "value": v} for lang, tag, v in font.style_set_names or ()]
    if key == "markClasses":
        return [{"name": n, "glyphs": list(gs)} for n, gs in font.markClasses or ()]
    if key == "os2Ranges":
        return custom_ranges(font)
    raise KeyError(key)


def extra_info(font) -> dict[str, Any]:
    """Everything stage 2 adds to fontInfo.get, with the lists the dialog needs to show the choices."""
    auto_uni, auto_cp = _auto_ranges(font)
    return {
        **{key: read(font, key) for key in EXTRA_KEYS},
        "autoOs2Ranges": {"unicode": auto_uni, "codePages": auto_cp},
        "unicodeRangeNames": _unicode_range_names(),
        "codePageNames": {str(k): v for k, v in CODE_PAGES.items()},
        "gaspFlags": list(GASP_FLAGS),
        "styleSetTags": STYLE_SETS,
    }


def _try(font, attr: str, value: Any, what: str) -> None:
    """Assign on a probe: FontForge refuses languages it does not know; find out before anything changes."""
    saved = getattr(font, attr)
    try:
        setattr(font, attr, value)
    except Exception as exc:  # noqa: BLE001 - FontForge raises plain errors
        raise _invalid(f"{what}: {exc}") from exc
    finally:
        setattr(font, attr, saved)


def coerce(font, key: str, value: Any) -> Any:
    """Check a stage-2 value and return it as `write` takes it."""
    if key == "gasp":
        if not isinstance(value, dict) or not isinstance(value.get("ranges"), list):
            raise _invalid("gasp is {version, ranges: [{ppem, flags}]}")
        version = value.get("version", 1)
        if version not in (0, 1):
            raise _invalid("gasp version is 0 or 1")
        rows, last = [], 0
        for r in value["ranges"]:
            ppem, flags = (r.get("ppem"), r.get("flags")) if isinstance(r, dict) else (None, None)
            if not isinstance(ppem, int) or isinstance(ppem, bool) or not last < ppem <= 65535:
                raise _invalid("gasp sizes are whole numbers up to 65535, each larger than the one before")
            if not isinstance(flags, list) or not all(f in GASP_FLAGS for f in flags):
                raise _invalid(f"gasp flags are: {', '.join(GASP_FLAGS)}")
            if version == 0 and any(f in ("symmetric-smoothing", "gridfit+smoothing") for f in flags):
                raise _invalid("symmetric smoothing needs gasp version 1")
            rows.append((ppem, tuple(dict.fromkeys(flags))))
            last = ppem
        if rows and last != 65535:
            raise _invalid("the last gasp size must be 65535, so every size is covered")
        return (version, tuple(rows))
    if key == "sizeFeature":
        if value is None:
            return None
        if not isinstance(value, dict) or not _is_num(value.get("designSize")) or not 0 < value["designSize"] <= 1000:
            raise _invalid("the design size is a number of points from 0.1 to 1000")
        size = round(float(value["designSize"]), 1)
        low, high = value.get("low") or 0, value.get("high") or 0
        if not _is_num(low) or not _is_num(high):
            raise _invalid("the size range is two numbers of points")
        if not low and not high:
            return (size,)
        if not 0 < low < size <= high <= 1000 and not (0 < low <= size < high <= 1000):
            raise _invalid("the size range must go from below the design size to above it")
        style = value.get("styleId") or 0
        if not isinstance(style, int) or isinstance(style, bool) or not 0 <= style <= 65535:
            raise _invalid("the style ID is a whole number from 0 to 65535")
        names = value.get("names") or []
        if not isinstance(names, list) or not all(isinstance(n, dict) and isinstance(n.get("language"), str)
                                                  and isinstance(n.get("value"), str) for n in names):
            raise _invalid("size names are [{language, value}]")
        table = tuple((n["language"], n["value"]) for n in names if n["value"].strip())
        if not table:
            raise _invalid("a size range needs a name for the style, e.g. 'Regular' in English (US)")
        out = (size, round(float(low), 1), round(float(high), 1), style, table)
        _try(font, "size_feature", out, "size feature")
        return out
    if key == "styleSetNames":
        if not isinstance(value, list):
            raise _invalid("styleSetNames is [{language, tag, value}]")
        out, seen = [], set()
        for e in value:
            if not isinstance(e, dict) or not all(isinstance(e.get(k), str) for k in ("language", "tag", "value")):
                raise _invalid("each style set name needs language, tag and value as text")
            if e["tag"] not in STYLE_SETS:
                raise _invalid(f"style set tags are ss01 to ss20, not '{e['tag']}'")
            if (e["language"], e["tag"]) in seen:
                raise _invalid(f"{e['tag']} is named twice for {e['language']}")
            seen.add((e["language"], e["tag"]))
            if e["value"].strip():
                out.append((e["language"], e["tag"], e["value"]))
        table = tuple(out)
        _try(font, "style_set_names", table, "style set names")
        return table
    if key == "markClasses":
        if not isinstance(value, list):
            raise _invalid("markClasses is [{name, glyphs}]")
        out, seen = [], set()
        for e in value:
            name, glyphs = (e.get("name"), e.get("glyphs")) if isinstance(e, dict) else (None, None)
            if not isinstance(name, str) or not name or any(c.isspace() for c in name):
                raise _invalid("a mark class needs a name without spaces")
            if name in seen:
                raise _invalid(f"mark class '{name}' is listed twice")
            seen.add(name)
            if not isinstance(glyphs, list) or not glyphs or not all(isinstance(g, str) for g in glyphs):
                raise _invalid(f"mark class '{name}' needs at least one glyph")
            missing = [g for g in glyphs if g not in font]
            if missing:
                raise EngineError(f"mark class '{name}': no glyph named {missing[0]}", "unknown_glyph", {"glyph": missing[0]})
            out.append((name, tuple(dict.fromkeys(glyphs))))
        return tuple(out)
    if key == "os2Ranges":
        if value is None:
            return None
        if not isinstance(value, dict):
            raise _invalid("os2Ranges is null (worked out from the characters) or {unicode: [bits], codePages: [bits]}")
        uni, cps = value.get("unicode") or [], value.get("codePages") or []
        if not all(isinstance(b, int) and not isinstance(b, bool) and 0 <= b < 128 for b in uni):
            raise _invalid("Unicode range bits are 0 to 127")
        if not all(isinstance(b, int) and not isinstance(b, bool) and 0 <= b < 64 for b in cps):
            raise _invalid("code page bits are 0 to 63")
        return {"unicode": sorted(set(uni)), "codePages": sorted(set(cps))}
    raise KeyError(key)


def current(font, key: str) -> Any:
    """The value as `write` takes it, for the undo step."""
    if key == "gasp":
        return (int(font.gasp_version), tuple(font.gasp))
    if key == "sizeFeature":
        return font.size_feature or None
    if key == "styleSetNames":
        return tuple(font.style_set_names or ())
    if key == "markClasses":
        return tuple(font.markClasses or ())
    if key == "os2Ranges":
        return custom_ranges(font)
    raise KeyError(key)


def write(font, key: str, value: Any) -> None:
    if key == "gasp":
        version, rows = value
        font.gasp_version = version
        font.gasp = rows
    elif key == "sizeFeature":
        font.size_feature = value
    elif key == "styleSetNames":
        font.style_set_names = value
    elif key == "markClasses":
        font.markClasses = value or None
    elif key == "os2Ranges":
        data = read_data(font)
        data["os2Ranges"] = value
        write_data(font, data)
    else:
        raise KeyError(key)


def _bits(bits: list[int], words: int) -> list[int]:
    out = [0] * words
    for b in bits:
        out[b // 32] |= 1 << (b % 32)
    return out


def apply_os2_ranges(font, path: str) -> bool:
    """Write custom Unicode ranges and code pages into an exported OTF/TTF/WOFF/WOFF2; False when there are none."""
    ranges = custom_ranges(font)
    if ranges is None:
        return False
    from fontTools.ttLib import TTFont

    tt = TTFont(path)
    os2 = tt["OS/2"]
    (os2.ulUnicodeRange1, os2.ulUnicodeRange2, os2.ulUnicodeRange3, os2.ulUnicodeRange4) = _bits(ranges["unicode"], 4)
    if os2.version >= 1:
        os2.ulCodePageRange1, os2.ulCodePageRange2 = _bits(ranges["codePages"], 2)
    tt.save(path)
    return True
