"""Families of masters (M15.1): Light and Bold as their own .sfd files, the family kept as a .designspace file.

A family has axes (tag, name, minimum, default, maximum), masters (open fonts with a location on the axes) and named
instances. The master at the default location of every axis is the default master. The .designspace file is the
standard XML other tools read (fontmake, Glyphs, FontLab); masters are referred to by file name, relative to it.
FontForge keeps width and kerning per font, not per layer, so each master is a font of its own.
"""

from __future__ import annotations

import itertools
import os
import shutil
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any

from ..model import save_copy
from .registry import EngineError, Param, command
from .session import Session

REGISTERED = {"wght": "Weight", "wdth": "Width", "opsz": "Optical size", "slnt": "Slant", "ital": "Italic"}
WEIGHT_NAMES = {100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold",
                700: "Bold", 800: "ExtraBold", 900: "Black"}
_ids = itertools.count(1)


@dataclass
class Master:
    font_id: str | None
    name: str
    location: dict[str, float]
    path: str | None = None  # the .sfd, when the master is not open


@dataclass
class Family:
    id: str
    axes: list[dict[str, Any]]
    masters: list[Master] = field(default_factory=list)
    instances: list[dict[str, Any]] = field(default_factory=list)
    path: str | None = None
    family_name: str = ""

    def default_location(self) -> dict[str, float]:
        return {a["name"]: float(a["default"]) for a in self.axes}

    def full(self, location: dict[str, float] | None) -> dict[str, float]:
        loc = self.default_location()
        for k, v in (location or {}).items():
            if k in loc:
                loc[k] = float(v)
        return loc

    def default_master(self) -> Master | None:
        d = self.default_location()
        return next((m for m in self.masters if self.full(m.location) == d), None)


def _families(session: Session) -> dict[str, Family]:
    if not hasattr(session, "families"):
        session.families = {}
    return session.families


def get_family(session: Session, family_id: str) -> Family:
    fam = _families(session).get(family_id)
    if fam is None:
        raise EngineError(f"no family with id '{family_id}'", "unknown_family")
    return fam


def family_of(session: Session, font_id: str) -> Family | None:
    return next((f for f in _families(session).values() if any(m.font_id == font_id for m in f.masters)), None)


def master_entries(session: Session, fam: Family) -> list[tuple[Master, Any]]:
    """(master, open font entry) for the masters that are open."""
    return [(m, session.fonts[m.font_id]) for m in fam.masters if m.font_id in session.fonts]


def _check_axes(axes: list) -> list[dict[str, Any]]:
    out, seen = [], set()
    for a in axes:
        tag = str(a.get("tag", "")).strip()
        name = str(a.get("name") or REGISTERED.get(tag, "")).strip()
        if len(tag) != 4 or not name:
            raise EngineError("each axis needs a 4-letter tag (wght, wdth, …) and a name", "invalid_params")
        lo, de, hi = float(a["minimum"]), float(a["default"]), float(a["maximum"])
        if not lo <= de <= hi or lo == hi:
            raise EngineError(f"axis {name}: minimum ≤ default ≤ maximum, and minimum < maximum", "invalid_params")
        if tag in seen or name in seen:
            raise EngineError(f"axis {name} is given twice", "invalid_params")
        seen |= {tag, name}
        out.append({"tag": tag, "name": name, "minimum": lo, "default": de, "maximum": hi})
    if not out:
        raise EngineError("a family needs at least one axis", "invalid_params")
    return out


def _check_location(fam: Family, location: dict | None) -> dict[str, float]:
    loc = fam.full(location)
    for a in fam.axes:
        v = loc[a["name"]]
        if not a["minimum"] <= v <= a["maximum"]:
            raise EngineError(f"{a['name']} {v:g} is outside {a['minimum']:g}–{a['maximum']:g}", "invalid_params")
    return loc


def _style_of(fam: Family, location: dict[str, float]) -> str:
    wght = next((a for a in fam.axes if a["tag"] == "wght"), None)
    if wght:
        v = round(location.get(wght["name"], wght["default"]))
        if v in WEIGHT_NAMES:
            return WEIGHT_NAMES[v]
    return " ".join(f"{a['name']} {location[a['name']]:g}" for a in fam.axes)


def _name_font(font, family_name: str, style: str, fam: Family, location: dict[str, float]) -> None:
    font.familyname = family_name
    font.fullname = f"{family_name} {style}"
    font.fontname = f"{family_name.replace(' ', '')}-{style.replace(' ', '')}"
    font.weight = style
    wght = next((a for a in fam.axes if a["tag"] == "wght"), None)
    if wght:
        font.os2_weight = int(round(location[wght["name"]]))


def summary(session: Session, fam: Family) -> dict[str, Any]:
    for m in fam.masters:  # remember each master's file, so it is still known after the font is closed
        if m.font_id in session.fonts and session.fonts[m.font_id].save_path:
            m.path = session.fonts[m.font_id].save_path
    default = fam.default_master()
    return {
        "id": fam.id,
        "path": fam.path,
        "familyName": fam.family_name,
        "axes": fam.axes,
        "masters": [{
            "fontId": m.font_id if m.font_id in session.fonts else None,
            "name": m.name,
            "location": fam.full(m.location),
            "path": (session.fonts[m.font_id].save_path if m.font_id in session.fonts else None) or m.path,
            "isDefault": m is default,
            "dirty": bool(m.font_id in session.fonts and session.fonts[m.font_id].dirty),
        } for m in fam.masters],
        "instances": fam.instances,
        "defaultFontId": default.font_id if default and default.font_id in session.fonts else None,
    }


def _emit(session: Session, fam: Family) -> dict[str, Any]:
    out = summary(session, fam)
    session.emit("family.changed", familyId=fam.id)
    return out


# -- the .designspace file ---------------------------------------------------------

def _loc_xml(parent, location: dict[str, float]) -> None:
    loc = ET.SubElement(parent, "location")
    for name, v in location.items():
        ET.SubElement(loc, "dimension", name=name, xvalue=f"{v:g}")


def write_designspace(session: Session, fam: Family, path: str) -> None:
    base = os.path.dirname(os.path.abspath(path))
    root = ET.Element("designspace", format="4.1")
    axes = ET.SubElement(root, "axes")
    for a in fam.axes:
        ET.SubElement(axes, "axis", tag=a["tag"], name=a["name"], minimum=f"{a['minimum']:g}",
                      default=f"{a['default']:g}", maximum=f"{a['maximum']:g}")
    sources = ET.SubElement(root, "sources")
    for m in fam.masters:
        mpath = (session.fonts[m.font_id].save_path if m.font_id in session.fonts else None) or m.path
        if not mpath or not mpath.lower().endswith(".sfd"):
            raise EngineError(f"save master {m.name} as .sfd first", "needs_path", {"master": m.name})
        src = ET.SubElement(sources, "source", filename=os.path.relpath(mpath, base).replace(os.sep, "/"),
                            name=f"{fam.family_name} {m.name}", familyname=fam.family_name, stylename=m.name)
        _loc_xml(src, fam.full(m.location))
    if fam.instances:
        insts = ET.SubElement(root, "instances")
        for inst in fam.instances:
            el = ET.SubElement(insts, "instance", name=f"{fam.family_name} {inst['name']}", familyname=fam.family_name,
                               stylename=inst["name"])
            _loc_xml(el, fam.full(inst["location"]))
    ET.indent(root)
    ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def read_designspace(path: str) -> dict[str, Any]:
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError) as exc:
        raise EngineError(f"could not read {path}: {exc}", "open_failed", {"path": path}) from exc
    base = os.path.dirname(os.path.abspath(path))

    def loc(el) -> dict[str, float]:
        out = {}
        for d in el.findall("location/dimension"):
            out[d.get("name")] = float(d.get("xvalue", 0))
        return out

    axes = [{"tag": a.get("tag"), "name": a.get("name"), "minimum": float(a.get("minimum")),
             "default": float(a.get("default")), "maximum": float(a.get("maximum"))} for a in root.findall("axes/axis")]
    sources = [{"path": os.path.normpath(os.path.join(base, s.get("filename"))), "name": s.get("stylename") or s.get("name"),
                "family": s.get("familyname"), "location": loc(s)} for s in root.findall("sources/source")]
    instances = [{"name": i.get("stylename") or i.get("name"), "location": loc(i)} for i in root.findall("instances/instance")]
    return {"axes": axes, "sources": sources, "instances": instances}


# -- commands --------------------------------------------------------------------

def _new_family(session: Session, axes: list, family_name: str) -> Family:
    fam = Family(f"fam{next(_ids)}", _check_axes(axes), family_name=family_name)
    _families(session)[fam.id] = fam
    return fam


@command(
    "family.create",
    "Start a family of masters with this font as its first (default) master. axes: [{tag, name, minimum, default, "
    "maximum}], e.g. wght 300–700 default 400; location: this font's place on the axes (default: the axis defaults)",
    fontId=Param(str), axes=Param(list), location=Param(dict, False), name=Param(str, False, "style name of the master"),
)
def family_create(session: Session, fontId: str, axes: list, location: dict | None = None, name: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    if family_of(session, fontId):
        raise EngineError("this font is already a master of a family", "invalid_params")
    fam = _new_family(session, axes, entry.font.familyname)
    loc = _check_location(fam, location)
    fam.masters.append(Master(fontId, name or _style_of(fam, loc), loc))
    return _emit(session, fam)


@command(
    "family.addMaster",
    "Make a new master as a copy of a master of the family (so its outlines start compatible), saved as a new .sfd at "
    "path, and open it. name is its style (e.g. Bold); location its place on the axes",
    familyId=Param(str), fromFontId=Param(str), name=Param(str), location=Param(dict), path=Param(str, True, "absolute .sfd path"),
)
def family_add_master(session: Session, familyId: str, fromFontId: str, name: str, location: dict, path: str) -> dict[str, Any]:
    from .font_commands import _summary

    fam = get_family(session, familyId)
    source = session.get(fromFontId)
    if not any(m.font_id == fromFontId for m in fam.masters):
        raise EngineError("copy a master of this family", "invalid_params")
    loc = _check_location(fam, location)
    if any(fam.full(m.location) == loc for m in fam.masters):
        raise EngineError("another master is already at that location", "invalid_params")
    if not path.lower().endswith(".sfd"):
        raise EngineError("a master is saved as .sfd", "invalid_params")
    if os.path.exists(path):
        raise EngineError(f"{os.path.basename(path)} already exists; choose another name", "exists", {"path": path})
    # FontForge links a font to the file it saved last, and opening that file hands back the same font. So the copy
    # goes through a temporary file, which the source is linked to afterwards; the new path is then a new font.
    tmp = os.path.join(tempfile.mkdtemp(prefix="bilic-master-"), "copy.sfd")
    save_copy(source.font, tmp)
    shutil.copyfile(tmp, path)
    font = session.fontforge.open(path)
    _name_font(font, fam.family_name, name, fam, loc)
    font.save(path)
    entry = session.add_font(font, path, path)
    session.emit("font.opened", fontId=entry.id)
    fam.masters.append(Master(entry.id, name, loc))
    return {**_emit(session, fam), "font": _summary(entry)}


@command(
    "family.linkMaster",
    "Add a font that is already open (drawn as another weight, say) to the family as a master at a location",
    familyId=Param(str), fontId=Param(str), name=Param(str, False), location=Param(dict),
)
def family_link_master(session: Session, familyId: str, fontId: str, location: dict, name: str | None = None) -> dict[str, Any]:
    fam = get_family(session, familyId)
    session.get(fontId)
    if family_of(session, fontId):
        raise EngineError("this font is already a master of a family", "invalid_params")
    loc = _check_location(fam, location)
    if any(fam.full(m.location) == loc for m in fam.masters):
        raise EngineError("another master is already at that location", "invalid_params")
    fam.masters.append(Master(fontId, name or _style_of(fam, loc), loc))
    return _emit(session, fam)


@command(
    "family.update",
    "Change a family: axes (the full list), masters [{fontId, name, location}] to rename or move, instances "
    "[{name, location}] (the full list), familyName",
    familyId=Param(str), axes=Param(list, False), masters=Param(list, False), instances=Param(list, False),
    familyName=Param(str, False),
)
def family_update(session: Session, familyId: str, axes: list | None = None, masters: list | None = None,
                  instances: list | None = None, familyName: str | None = None) -> dict[str, Any]:
    fam = get_family(session, familyId)
    if axes is not None:
        old = {a["name"]: a for a in fam.axes}
        fam.axes = _check_axes(axes)
        for m in fam.masters:  # a renamed axis keeps the values (matched by tag)
            by_tag = {old[n]["tag"]: v for n, v in m.location.items() if n in old}
            m.location = {a["name"]: by_tag.get(a["tag"], a["default"]) for a in fam.axes}
    for change in masters or []:
        m = next((x for x in fam.masters if x.font_id == change.get("fontId")), None)
        if m is None:
            raise EngineError(f"no master with font {change.get('fontId')}", "invalid_params")
        if change.get("location") is not None:
            loc = _check_location(fam, change["location"])
            if any(x is not m and fam.full(x.location) == loc for x in fam.masters):
                raise EngineError("another master is already at that location", "invalid_params")
            m.location = loc
        if change.get("name"):
            m.name = str(change["name"])
    if instances is not None:
        seen = set()
        out = []
        for inst in instances:
            n = str(inst.get("name", "")).strip()
            if not n or n in seen:
                raise EngineError("each instance needs its own name", "invalid_params")
            seen.add(n)
            out.append({"name": n, "location": _check_location(fam, inst.get("location"))})
        fam.instances = out
    if familyName:
        fam.family_name = familyName.strip()
    if fam.default_master() is None:
        raise EngineError("no master sits at the default of every axis: move one there, or change the defaults", "no_default")
    return _emit(session, fam)


@command("family.removeMaster", "Take a master out of the family (the font stays open)", familyId=Param(str), fontId=Param(str))
def family_remove_master(session: Session, familyId: str, fontId: str) -> dict[str, Any]:
    fam = get_family(session, familyId)
    m = next((x for x in fam.masters if x.font_id == fontId), None)
    if m is None:
        raise EngineError("that font is not a master of this family", "invalid_params")
    if m is fam.default_master() and len(fam.masters) > 1:
        raise EngineError("the default master stays; move another master to the default location first", "invalid_params")
    fam.masters.remove(m)
    if not fam.masters:
        del _families(session)[fam.id]
        session.emit("family.changed", familyId=fam.id)
        return {"id": fam.id, "removed": True}
    return _emit(session, fam)


@command("family.get", "A family: axes, masters with their locations, instances", familyId=Param(str))
def family_get(session: Session, familyId: str) -> dict[str, Any]:
    return summary(session, get_family(session, familyId))


@command("family.ofFont", "The family a font is a master of, or null", fontId=Param(str))
def family_of_font(session: Session, fontId: str) -> dict[str, Any] | None:
    fam = family_of(session, fontId)
    return summary(session, fam) if fam else None


@command("family.list", "Open families")
def family_list(session: Session) -> list[dict[str, Any]]:
    return [summary(session, f) for f in _families(session).values()]


@command(
    "family.save",
    "Save the family as a .designspace file (path, or where it was saved), and save every open master to its .sfd",
    familyId=Param(str), path=Param(str, False, "absolute .designspace path"),
)
def family_save(session: Session, familyId: str, path: str | None = None) -> dict[str, Any]:
    fam = get_family(session, familyId)
    target = path or fam.path
    if not target:
        raise EngineError("this family has no .designspace file yet; pass a path", "needs_path")
    if not target.lower().endswith(".designspace"):
        raise EngineError("a family is saved as .designspace", "invalid_params")
    for m, entry in master_entries(session, fam):
        # A .designspace lists each master's .sfd; a master kept as a .bfp project would not be read back.
        if not entry.save_path or not entry.save_path.lower().endswith(".sfd"):
            raise EngineError(f"save master {m.name} as .sfd first", "needs_path", {"master": m.name, "fontId": m.font_id})
    for _m, entry in master_entries(session, fam):
        if entry.dirty:
            _save_font(session, entry)
    write_designspace(session, fam, target)
    fam.path = target
    return _emit(session, fam)


def _save_font(session: Session, entry) -> None:
    entry.font.save(entry.save_path)
    entry.dirty = False
    session.emit("font.saved", fontId=entry.id, path=entry.save_path)


@command(
    "family.open",
    "Open a .designspace family: its masters are opened (or reused when already open). Returns the family and the "
    "fonts opened",
    path=Param(str, True, "absolute .designspace path"),
)
def family_open(session: Session, path: str) -> dict[str, Any]:
    from .font_commands import font_open

    for fam in _families(session).values():
        if fam.path and os.path.normcase(os.path.abspath(fam.path)) == os.path.normcase(os.path.abspath(path)):
            return {**summary(session, fam), "fonts": [], "alreadyOpen": True}
    data = read_designspace(path)
    if not data["sources"]:
        raise EngineError("the .designspace file lists no masters", "invalid_params")
    family_name = next((s["family"] for s in data["sources"] if s["family"]), None)
    fonts = []
    opened: list[Master] = []
    for s in data["sources"]:
        if not os.path.exists(s["path"]):
            raise EngineError(f"master {s['name']} not found: {s['path']}", "not_found", {"path": s["path"]})
        info = font_open(session, s["path"])
        fonts.append(info)
        opened.append(Master(info["id"], s["name"], s["location"], s["path"]))
        family_name = family_name or info["familyName"]
    fam = _new_family(session, data["axes"], family_name or "Untitled")
    fam.masters = opened
    for m in fam.masters:
        m.location = fam.full(m.location)
    fam.instances = [{"name": i["name"], "location": fam.full(i["location"])} for i in data["instances"]]
    fam.path = path
    return {**_emit(session, fam), "fonts": fonts}
