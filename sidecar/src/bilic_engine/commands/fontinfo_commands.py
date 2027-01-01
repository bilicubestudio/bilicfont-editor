"""Font Info: the font's names, general metrics, OS/2 values, name table, comment and FONTLOG (M17.7).

fontInfo.get reads everything the Font Info dialog shows; fontInfo.set changes any of it in one undo step. Keys are
the camelCase names in FIELDS below. The name table (sfntNames) lists every entry FontForge would write, including the
English ones it derives from the PS names: writing those back unchanged is harmless, because FontForge updates entries
that still match the old names when a PS name changes, so the name table is applied before the PS names.
"""

from __future__ import annotations

from typing import Any, Callable

from .registry import EngineError, Param, command
from .session import HistoryEntry, Session

# key: (FontForge attribute, kind). Kinds: str, name (PostScript name), optstr, int, uint, float, bool, panose.
FIELDS: dict[str, tuple[str, str]] = {
    # Names
    "fontName": ("fontname", "name"),
    "familyName": ("familyname", "str"),
    "fullName": ("fullname", "str"),
    "weight": ("weight", "str"),
    "version": ("version", "str"),
    "sfntRevision": ("sfntRevision", "optfloat"),
    "copyright": ("copyright", "str"),
    "baseFilename": ("default_base_filename", "optstr"),
    # General
    "unitsPerEm": ("em", "em"),
    "ascent": ("ascent", "uint"),
    "descent": ("descent", "uint"),
    "italicAngle": ("italicangle", "angle"),
    "underlinePosition": ("upos", "float"),
    "underlineHeight": ("uwidth", "ufloat"),
    "hasVerticalMetrics": ("hasvmetrics", "bool"),
    # OS/2: misc
    "os2Version": ("os2_version", "os2version"),
    "weightClass": ("os2_weight", "weightclass"),
    "widthClass": ("os2_width", "widthclass"),
    "embedding": ("os2_fstype", "uint16"),
    "vendor": ("os2_vendor", "vendor"),
    "styleMap": ("os2_stylemap", "uint16"),
    "useTypoMetrics": ("os2_use_typo_metrics", "bool"),
    "weightWidthSlopeOnly": ("os2_weight_width_slope_only", "bool"),
    "familyClass": ("os2_family_class", "uint16"),
    # OS/2: metrics (the *IsOffset flags make a value relative to the font's bounding box)
    "winAscent": ("os2_winascent", "int"),
    "winAscentIsOffset": ("os2_winascent_add", "bool"),
    "winDescent": ("os2_windescent", "int"),
    "winDescentIsOffset": ("os2_windescent_add", "bool"),
    "typoAscent": ("os2_typoascent", "int"),
    "typoAscentIsOffset": ("os2_typoascent_add", "bool"),
    "typoDescent": ("os2_typodescent", "int"),
    "typoDescentIsOffset": ("os2_typodescent_add", "bool"),
    "typoLineGap": ("os2_typolinegap", "uint"),
    "hheaAscent": ("hhea_ascent", "int"),
    "hheaAscentIsOffset": ("hhea_ascent_add", "bool"),
    "hheaDescent": ("hhea_descent", "int"),
    "hheaDescentIsOffset": ("hhea_descent_add", "bool"),
    "hheaLineGap": ("hhea_linegap", "uint"),
    "capHeight": ("os2_capheight", "int"),
    "xHeight": ("os2_xheight", "int"),
    # OS/2: subscript, superscript, strikeout
    "subscriptXSize": ("os2_subxsize", "int"),
    "subscriptYSize": ("os2_subysize", "int"),
    "subscriptXOffset": ("os2_subxoff", "int"),
    "subscriptYOffset": ("os2_subyoff", "int"),
    "superscriptXSize": ("os2_supxsize", "int"),
    "superscriptYSize": ("os2_supysize", "int"),
    "superscriptXOffset": ("os2_supxoff", "int"),
    "superscriptYOffset": ("os2_supyoff", "int"),
    "strikeoutSize": ("os2_strikeysize", "int"),
    "strikeoutPosition": ("os2_strikeypos", "int"),
    "panose": ("os2_panose", "panose"),
    # Text
    "comment": ("comment", "text"),
    "fontlog": ("fontlog", "text"),
}

# Name table string IDs, in the order of the OpenType spec. The first seven are filled in from the PS names.
NAME_IDS = [
    "Copyright", "Family", "SubFamily", "UniqueID", "Fullname", "Version", "PostScriptName", "Trademark",
    "Manufacturer", "Designer", "Descriptor", "Vendor URL", "Designer URL", "License", "License URL",
    "Preferred Family", "Preferred Styles", "Compatible Full", "Sample Text", "WWS Family", "WWS Subfamily",
]
DERIVED_NAME_IDS = NAME_IDS[:7]
# Languages offered in the dialog; FontForge knows many more, and any it knows is accepted.
LANGUAGES = [
    "English (US)", "English (UK)", "Indonesian", "Malay", "Dutch", "French French", "German German", "Italian",
    "Spanish (Modern Sort) Spain", "Portuguese (Portugal)", "Portuguese (Brazil)", "Russian", "Turkish", "Arabic",
    "Hebrew", "Thai", "Vietnamese", "Japanese", "Korean", "Chinese (PRC)", "Chinese (Taiwan)",
]
# PS names are applied after the name table (see the module note); em goes first, since it rescales the metrics.
PS_NAME_KEYS = ("fontName", "familyName", "fullName", "weight", "version", "copyright")

def _num(value: Any) -> Any:
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def _read(font, key: str) -> Any:
    attr, kind = FIELDS[key]
    value = getattr(font, attr)
    if kind == "bool":
        return bool(value)
    if kind == "panose":
        return list(value)
    if kind == "text":
        return value or ""
    if kind in ("float", "ufloat", "angle", "optfloat"):
        return None if value is None else _num(round(float(value), 4))
    return value


def font_info_data(font) -> dict[str, Any]:
    data = {key: _read(font, key) for key in FIELDS}
    data["sfntNames"] = [{"language": lang, "id": sid, "value": value} for lang, sid, value in font.sfnt_names]
    data["created"] = getattr(font, "creationtime", None) or None
    data["isQuadratic"] = bool(font.is_quadratic)
    data["nameIds"] = NAME_IDS
    data["derivedNameIds"] = DERIVED_NAME_IDS
    data["languages"] = LANGUAGES
    return data


def _invalid(message: str) -> EngineError:
    return EngineError(message, "invalid_params")


def _coerce(key: str, value: Any) -> Any:
    """Check one value against its field's kind and return it as FontForge wants it."""
    attr, kind = FIELDS[key]
    is_num = isinstance(value, (int, float)) and not isinstance(value, bool)
    if kind in ("str", "text"):
        if not isinstance(value, str):
            raise _invalid(f"{key} must be text")
        return value
    if kind == "name":
        if not isinstance(value, str) or not value or any(c.isspace() for c in value) or len(value) > 63:
            raise _invalid(f"{key} must be 1 to 63 characters with no spaces")
        if any(c in value for c in "[](){}<>/%"):
            raise _invalid(f"{key} must not contain [ ] ( ) {{ }} < > / %")
        return value
    if kind == "optstr":
        if value in (None, ""):
            return None
        if not isinstance(value, str):
            raise _invalid(f"{key} must be text")
        return value
    if kind == "optfloat":
        if value in (None, ""):
            return None
        if not is_num or value < 0:
            raise _invalid(f"{key} must be a positive number or empty")
        return float(value)
    if kind == "bool":
        if not isinstance(value, bool):
            raise _invalid(f"{key} must be true or false")
        return 1 if value else 0
    if kind == "panose":
        if (not isinstance(value, list) or len(value) != 10
                or not all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 255 for v in value)):
            raise _invalid("panose must be 10 whole numbers from 0 to 255")
        return tuple(value)
    if kind == "vendor":
        if not isinstance(value, str) or len(value) > 4 or not all(32 <= ord(c) < 127 for c in value):
            raise _invalid("vendor must be up to 4 plain ASCII characters")
        return value
    if not is_num:
        raise _invalid(f"{key} must be a number")
    if kind in ("float", "ufloat", "angle"):
        if kind == "ufloat" and value < 0:
            raise _invalid(f"{key} must not be negative")
        if kind == "angle" and not -45 <= value <= 45:
            raise _invalid(f"{key} must be between -45 and 45")
        return float(value)
    if value != int(value):
        raise _invalid(f"{key} must be a whole number")
    value = int(value)
    limits = {
        "int": (-32768, 32767), "uint": (0, 32767), "uint16": (0, 65535), "em": (16, 16384),
        "os2version": (0, 5), "weightclass": (1, 1000), "widthclass": (1, 9),
    }
    low, high = limits[kind]
    if not low <= value <= high:
        raise _invalid(f"{key} must be between {low} and {high}")
    return value


def _names_tuple(font, entries: Any) -> tuple:
    if not isinstance(entries, list):
        raise _invalid("sfntNames must be a list of {language, id, value}")
    out, seen = [], set()
    for e in entries:
        if not isinstance(e, dict) or not all(isinstance(e.get(k), str) for k in ("language", "id", "value")):
            raise _invalid("each name entry needs language, id and value as text")
        if e["id"] not in NAME_IDS:
            raise _invalid(f"unknown name id '{e['id']}'")
        if (e["language"], e["id"]) in seen:
            raise _invalid(f"'{e['id']}' is listed twice for {e['language']}")
        seen.add((e["language"], e["id"]))
        if e["value"]:
            out.append((e["language"], e["id"], e["value"]))
    names = tuple(out)
    saved = font.sfnt_names
    try:  # FontForge rejects languages it does not know; find out before anything changes
        font.sfnt_names = names
    except Exception as exc:  # noqa: BLE001 - FontForge raises plain errors
        raise _invalid(f"name table: {exc}") from exc
    finally:
        font.sfnt_names = saved
    return names


@command(
    "fontInfo.get",
    "Everything in Font Info: names (fontName, familyName, fullName, weight, version, copyright), general metrics, "
    "OS/2 values (weight/width class, embedding, vendor, Win/Typo/hhea metrics, sub/superscript, strikeout, PANOSE), "
    "the name table (sfntNames: language, id, value), comment and FONTLOG",
    fontId=Param(str),
)
def font_info_get(session: Session, fontId: str) -> dict[str, Any]:
    return font_info_data(session.get(fontId).font)


@command(
    "fontInfo.set",
    "Change Font Info fields in one undo step. changes maps keys from fontInfo.get to new values (e.g. "
    "{\"version\": \"1.100\", \"weightClass\": 700, \"sfntNames\": [...]}). unitsPerEm rescales every glyph. "
    "sfntNames replaces the whole name table; an empty value removes that entry",
    mutates=True,
    fontId=Param(str), changes=Param(dict),
)
def font_info_set(session: Session, fontId: str, changes: dict) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    unknown = [k for k in changes if k not in FIELDS and k != "sfntNames"]
    if unknown:
        raise _invalid(f"unknown Font Info field(s): {', '.join(sorted(unknown))}")
    values = {key: _coerce(key, value) for key, value in changes.items() if key != "sfntNames"}
    names = _names_tuple(font, changes["sfntNames"]) if "sfntNames" in changes else None

    # Only what actually changes goes into the undo step.
    values = {k: v for k, v in values.items() if getattr(font, FIELDS[k][0]) != v}
    if names is not None and names == font.sfnt_names:
        names = None
    if not values and names is None:
        return {**font_info_data(font), "history": entry.history()}

    order = (["unitsPerEm"] if "unitsPerEm" in values else []) + [
        k for k in values if k != "unitsPerEm" and k not in PS_NAME_KEYS] + [k for k in PS_NAME_KEYS if k in values]
    before = {k: getattr(font, FIELDS[k][0]) for k in values}
    before_names = font.sfnt_names

    def apply(vals: dict[str, Any], table: tuple | None) -> Callable[[], None]:
        def run() -> None:
            for key in order:
                if key == "unitsPerEm" and key in vals:
                    font.em = vals[key]  # FontForge scales outlines, widths and metrics
            if table is not None:
                font.sfnt_names = table
            for key in order:
                if key != "unitsPerEm" and key in vals:
                    setattr(font, FIELDS[key][0], vals[key])
        return run

    apply(values, names)()
    entry.record(HistoryEntry("Change font info", [], apply(before, before_names if names is not None else None),
                              apply(values, names), reload="unitsPerEm" in values))
    entry.dirty = True
    fields = [FIELDS[k][0] for k in values] + (["sfnt_names"] if names is not None else [])
    session.emit("font.changed", fontId=entry.id, dirty=True, fields=fields, reload="unitsPerEm" in values)
    return {**font_info_data(font), "history": entry.history()}
