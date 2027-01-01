"""JSTF (justification) data kept as FontForge's .sfd keeps it (M20.4).

FontForge reads and writes the JSTF table, but its Python module has no way in. The .sfd file does: a `Justify:` block
in the font's header, after the lookups it names. So the justification settings are kept with the project, taken
from the font's own .sfd the first time, and written back into every .sfd the app saves (a .sfd, the one inside a
.bfp, the copy an export goes through), where FontForge picks them up and writes the table itself.

Shape: {"scripts": [{"script": "arab", "extenders": ["uni0640"], "langs": [{"lang": "dflt", "priorities": [
{"enableShrink": [lookup names], "disableShrink": [...], "maxShrink": [...], "enableExtend": [...],
"disableExtend": [...], "maxExtend": [...]}]}]}]}
"""

from __future__ import annotations

import re
from typing import Any

LISTS = ("enableShrink", "disableShrink", "maxShrink", "enableExtend", "disableExtend", "maxExtend")
_KEY = {f"Jstf{k[0].upper()}{k[1:]}:": k for k in LISTS}  # JstfEnableShrink: -> enableShrink
_TAG = re.compile(r"^[\x20-\x7e]{1,4}$")


def _quote(name: str) -> str:
    # FontForge writes lookup names in double quotes, in UTF-7 when they are not plain ASCII.
    text = name if name.isascii() else name.encode("utf-7").decode("ascii")
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _names(rest: str) -> list[str]:
    out = []
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', rest):
        raw = m.group(1).replace('\\"', '"').replace("\\\\", "\\")
        try:
            out.append(raw.encode("ascii").decode("utf-7") if "+" in raw else raw)
        except UnicodeError:
            out.append(raw)
    return out


def _tag(text: str) -> str:
    m = re.match(r"\s*'(.{1,4})'", text)
    return m.group(1).rstrip() if m else text.strip()[:4]


def block(data: dict[str, Any] | None) -> str:
    """The .sfd text for the settings ("" when there are none)."""
    scripts = (data or {}).get("scripts") or []
    if not scripts:
        return ""
    lines = []
    for s in scripts:
        lines.append(f"Justify: '{s['script']:<4}'")
        if s.get("extenders"):
            lines.append("JstfExtender: " + " ".join(s["extenders"]))
        for lang in s.get("langs") or []:
            prios = lang.get("priorities") or []
            lines.append(f"JstfLang: '{lang['lang']:<4}' {len(prios)}")
            for p in prios:
                lines.append("JstfPrio:")
                for key in LISTS:
                    if p.get(key):
                        lines.append(f"Jstf{key[0].upper()}{key[1:]}: " + " ".join(_quote(n) for n in p[key]))
    lines.append("EndJustify")
    return "\n".join(lines) + "\n"


def parse(text: str) -> dict[str, Any]:
    """The settings in a .sfd file's text (no scripts when it has no Justify block)."""
    scripts: list[dict[str, Any]] = []
    script = lang = prio = None
    inside = False
    for line in text.splitlines():
        if line.startswith("BeginChars:"):
            break
        if line.startswith("Justify:"):
            inside = True
            script = {"script": _tag(line[8:]), "extenders": [], "langs": []}
            scripts.append(script)
            lang = prio = None
        elif not inside:
            continue
        elif line.startswith("EndJustify"):
            inside = False
        elif line.startswith("JstfExtender:"):
            script["extenders"] = line[13:].split()
        elif line.startswith("JstfLang:"):
            lang = {"lang": _tag(line[9:]), "priorities": []}
            script["langs"].append(lang)
            prio = None
        elif line.startswith("JstfPrio:") and lang is not None:
            prio = {k: [] for k in LISTS}
            lang["priorities"].append(prio)
        else:
            key = next((k for k in _KEY if line.startswith(k)), None)
            if key and lang is not None:
                if prio is None:
                    prio = {k: [] for k in LISTS}
                    lang["priorities"].append(prio)
                prio[_KEY[key]] = _names(line[len(key):])
    return {"scripts": scripts}


def put(path: str, data: dict[str, Any] | None) -> None:
    """Replace the Justify block of the .sfd at `path` with `data`'s (or remove it)."""
    with open(path, encoding="utf-8", errors="surrogateescape", newline="") as f:
        text = f.read()
    # Plain line ends throughout: FontForge saves with \r\n on Windows, but its reader never gets past a JSTF lookup
    # list that ends in \r\n (it waits for a bare \n), so opening such a file hangs.
    text = text.replace("\r\n", "\n")
    text = re.sub(r"(?ms)^Justify:.*?^EndJustify[^\n]*\n", "", text)
    new = block(data)
    if new:
        at = text.find("\nBeginChars:")
        at = at + 1 if at >= 0 else text.rfind("EndSplineFont")
        if at < 0:
            raise ValueError("not a FontForge .sfd file")
        text = text[:at] + new + text[at:]
    with open(path, "w", encoding="utf-8", errors="surrogateescape", newline="") as f:
        f.write(text)


def check(data: Any, lookups: set[str], glyphs: set[str]) -> dict[str, Any]:
    """The settings as given, checked: script and language tags, known glyphs and lookups. Raises ValueError."""
    if not isinstance(data, dict) or not isinstance(data.get("scripts", []), list):
        raise ValueError("justification is {scripts: [...]}")
    out = []
    seen = set()
    for s in data.get("scripts", []):
        tag = s.get("script") if isinstance(s, dict) else None
        if not isinstance(tag, str) or not _TAG.match(tag) or tag in seen:
            raise ValueError(f"each script has its own tag of 1 to 4 letters ({tag!r})")
        seen.add(tag)
        ext = s.get("extenders") or []
        bad = [g for g in ext if g not in glyphs]
        if bad:
            raise ValueError(f"script {tag}: no glyph named {bad[0]} to use as an extender")
        langs = []
        for lang in s.get("langs") or [{"lang": "dflt", "priorities": []}]:
            ltag = lang.get("lang", "dflt")
            if not isinstance(ltag, str) or not _TAG.match(ltag):
                raise ValueError(f"script {tag}: a language tag is 1 to 4 letters ({ltag!r})")
            prios = []
            for p in lang.get("priorities") or []:
                clean = {}
                for k in LISTS:
                    names = p.get(k) or []
                    unknown = [n for n in names if n not in lookups]
                    if unknown:
                        raise ValueError(f"script {tag}: no lookup named {unknown[0]}")
                    clean[k] = list(names)
                prios.append(clean)
            if len(prios) > 20:
                raise ValueError(f"script {tag}: at most 20 priority levels")
            langs.append({"lang": ltag, "priorities": prios})
        out.append({"script": tag, "extenders": list(ext), "langs": langs})
    return {"scripts": out}
