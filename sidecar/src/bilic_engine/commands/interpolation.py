"""Interpolation between masters (M15.4): text at any location on the axes, named instances, static instance fonts.

Locations are normalized per axis (default 0, minimum -1, maximum +1), and each master gets a region of influence
the way OpenType variations and .designspace tools do it (the standard variation model), so a family with masters
at several places on one or more axes gives the same in-between shapes a variable font would. Every value (point
coordinates, widths, kerning, anchors, component offsets) is a weighted sum of the masters' values.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from typing import Any

from ..model import contours_to_svg_path, decomposed_contours
from .family import Family, _check_location, _name_font, _style_of, get_family, master_entries
from .master_compat import outline, pattern
from .registry import EngineError, Param, command
from .session import Session
from .spacing_commands import Kerner, _kern_subtables, _pairs_of, _spacing, _tokens, _write_pairs


# -- the variation model -------------------------------------------------------------

def normalize(fam: Family, location: dict[str, float]) -> dict[str, float]:
    """Axis values to -1…0…+1, axes at their default left out."""
    out = {}
    for a in fam.axes:
        v = float(location.get(a["name"], a["default"]))
        lo, de, hi = a["minimum"], a["default"], a["maximum"]
        if v < de:
            n = (max(v, lo) - de) / (de - lo) if de > lo else 0.0
        elif v > de:
            n = (min(v, hi) - de) / (hi - de) if hi > de else 0.0
        else:
            n = 0.0
        if n:
            out[a["name"]] = n
    return out


def _support_scalar(loc: dict[str, float], support: dict[str, tuple[float, float, float]]) -> float:
    s = 1.0
    for axis, (lower, peak, upper) in support.items():
        if peak == 0.0 or lower > peak or peak > upper or (lower < 0.0 < upper):
            continue
        v = loc.get(axis, 0.0)
        if v == peak:
            continue
        if v <= lower or upper <= v:
            return 0.0
        s *= (v - lower) / (peak - lower) if v < peak else (v - upper) / (peak - upper)
    return s


class VariationModel:
    """Weights of each master at a location. Masters are given as normalized locations; one must be {} (default)."""

    def __init__(self, locations: list[dict[str, float]]):
        locs = [{k: v for k, v in loc.items() if v} for loc in locations]
        if {} not in locs:
            raise EngineError("no master at the default location", "no_default")
        if len({tuple(sorted(loc.items())) for loc in locs}) != len(locs):
            raise EngineError("two masters share a location", "invalid_params")
        axis_points: dict[str, set[float]] = {}
        for loc in locs:
            if len(loc) == 1:
                (axis, v), = loc.items()
                axis_points.setdefault(axis, {0.0}).add(v)

        def key(loc: dict[str, float]):
            on_point = [a for a, v in loc.items() if a in axis_points and v in axis_points[a]]
            axes = sorted(loc)
            return (len(loc), -len(on_point), tuple(axes), tuple((v > 0) - (v < 0) for v in (loc[a] for a in axes)),
                    tuple(abs(loc[a]) for a in axes))

        self.order = sorted(range(len(locs)), key=lambda i: key(locs[i]))
        self.locations = [locs[i] for i in self.order]
        self.supports = self._supports()
        n = len(self.locations)
        # Each delta as a combination of the masters (in model order): delta_i = master_i - sum w_ij delta_j.
        self.deltas: list[list[float]] = []
        for i, loc in enumerate(self.locations):
            d = [0.0] * n
            d[i] = 1.0
            for j in range(i):
                w = _support_scalar(loc, self.supports[j])
                if w:
                    d = [a - w * b for a, b in zip(d, self.deltas[j])]
            self.deltas.append(d)

    def _supports(self) -> list[dict[str, tuple[float, float, float]]]:
        lo: dict[str, float] = {}
        hi: dict[str, float] = {}
        for loc in self.locations:
            for a, v in loc.items():
                lo[a] = min(v, lo.get(a, v))
                hi[a] = max(v, hi.get(a, v))
        regions = [{a: ((0.0, v, hi[a]) if v > 0 else (lo[a], v, 0.0)) for a, v in loc.items()} for loc in self.locations]
        for i, region in enumerate(regions):
            axes = set(region)
            for prev in regions[:i]:
                if set(prev) != axes:
                    continue
                if not all(prev[a][1] == peak or lower < prev[a][1] < upper for a, (lower, peak, upper) in region.items()):
                    continue
                best: dict[str, tuple[float, float, float]] = {}
                best_ratio = -1.0
                for a in prev:
                    val = prev[a][1]
                    lower, peak, upper = region[a]
                    if val < peak:
                        ratio, triple = (val - peak) / (lower - peak), (val, peak, upper)
                    elif peak < val:
                        ratio, triple = (val - peak) / (upper - peak), (lower, peak, val)
                    else:
                        continue
                    if ratio > best_ratio:
                        best, best_ratio = {}, ratio
                    if ratio == best_ratio:
                        best[a] = triple
                region.update(best)
        return regions

    def weights(self, loc: dict[str, float]) -> list[float]:
        """Weight of each master (in the order the masters were given) at a normalized location."""
        n = len(self.locations)
        c = [0.0] * n
        for i, support in enumerate(self.supports):
            s = _support_scalar(loc, support)
            if s:
                c = [a + s * b for a, b in zip(c, self.deltas[i])]
        out = [0.0] * n
        for model_i, master_i in enumerate(self.order):
            out[master_i] = c[model_i]
        return out


def mix(weights: list[float], values: list[float]) -> float:
    return sum(w * v for w, v in zip(weights, values) if w)


# -- interpolating a family ------------------------------------------------------------

class Interpolator:
    def __init__(self, session: Session, fam: Family):
        entries = master_entries(session, fam)
        if len(entries) != len(fam.masters):
            closed = [m.name for m in fam.masters if m.font_id not in session.fonts]
            raise EngineError(f"open every master first ({', '.join(closed)} closed)", "invalid_params")
        self.fam = fam
        self.masters = [m for m, _ in entries]
        self.fonts = [e.font for _, e in entries]
        self.default = self.fonts[[m is fam.default_master() for m in self.masters].index(True)]
        self.model = VariationModel([normalize(fam, fam.full(m.location)) for m in self.masters])
        self._kerners: list[Kerner] | None = None

    def weights(self, location: dict | None) -> list[float]:
        return self.model.weights(normalize(self.fam, _check_location(self.fam, location)))

    def compatible(self, name: str) -> bool:
        if not all(name in f for f in self.fonts):
            return False
        pats = [[pattern(c) for c in decomposed(f[name])] for f in self.fonts]
        return all(p == pats[0] for p in pats[1:])

    def contours(self, name: str, w: list[float], decompose: bool = True) -> list[dict[str, Any]] | None:
        """The interpolated outline, or None when the masters do not match for this glyph."""
        if not all(name in f for f in self.fonts):
            return None
        per = [decomposed(f[name]) if decompose else outline(f[name]) for f in self.fonts]
        if any([pattern(c) for c in p] != [pattern(c) for c in per[0]] for p in per[1:]):
            return None
        out = []
        for ci, base in enumerate(per[0]):
            pts = []
            for pi, p in enumerate(base["points"]):
                q = dict(p)
                q["x"] = round(mix(w, [m[ci]["points"][pi]["x"] for m in per]), 2)
                q["y"] = round(mix(w, [m[ci]["points"][pi]["y"] for m in per]), 2)
                q.pop("smooth", None)
                pts.append(q)
            out.append({"closed": base["closed"], "points": pts})
        return out

    def width(self, name: str, w: list[float]) -> float:
        return mix(w, [f[name].width if name in f else 0 for f in self.fonts])

    def kern(self, left: str, right: str, w: list[float]) -> float:
        if self._kerners is None:
            self._kerners = [Kerner(f) for f in self.fonts]
        return mix(w, [k.value(left, right) for k in self._kerners])


def decomposed(glyph) -> list[dict[str, Any]]:
    """Outline with components drawn in, stroke skeletons left out (what is exported)."""
    return [c for c in decomposed_contours(glyph) if c.get("stroke") is not True]


def _location_of(fam: Family, location: dict | None, instance: str | None) -> dict[str, float]:
    if instance:
        inst = next((i for i in fam.instances if i["name"] == instance), None)
        if inst is None:
            raise EngineError(f"no instance named {instance}", "invalid_params")
        return fam.full(inst["location"])
    return _check_location(fam, location)


@command(
    "family.preview",
    "Lay out text the way font.preview does, but at any location on the family's axes (or a named instance): widths, "
    "kerning and outlines interpolated between the masters. Glyphs that do not match in every master are listed in "
    "incompatible and drawn from the default master",
    familyId=Param(str), text=Param(str), location=Param(dict, False), instance=Param(str, False),
    kerning=Param(bool, False, "apply kerning, default true"),
)
def family_preview(session: Session, familyId: str, text: str, location: dict | None = None, instance: str | None = None,
                   kerning: bool = True) -> dict[str, Any]:
    fam = get_family(session, familyId)
    if len(text) > 5000:
        raise EngineError("preview text is limited to 5000 characters", "invalid_params")
    ip = Interpolator(session, fam)
    loc = _location_of(fam, location, instance)
    w = ip.weights(loc)
    font = ip.default
    cmap = {g.unicode: g.glyphname for g in font.glyphs() if g.unicode >= 0}
    notdef = ".notdef" if ".notdef" in font else None
    paths: dict[str, str] = {}
    bad: list[str] = []
    widths: dict[str, float] = {}
    lines = []
    for raw in text.split("\n"):
        x = 0.0
        prev = None
        glyphs = []
        for name, cp in _tokens(raw, cmap, font):
            shown = name or notdef
            if shown is None:
                glyphs.append({"name": None, "unicode": cp, "x": round(x), "width": 0, "kern": 0, "missing": True})
                prev = None
                continue
            if shown not in paths:
                cs = ip.contours(shown, w)
                if cs is None:
                    bad.append(shown)
                    cs = decomposed(font[shown])
                    widths[shown] = font[shown].width
                else:
                    widths[shown] = ip.width(shown, w)
                paths[shown] = contours_to_svg_path(cs)
            kern = round(ip.kern(prev, shown, w)) if (kerning and prev) else 0
            x += kern
            width = round(widths[shown])
            glyphs.append({"name": shown, "unicode": cp, "x": round(x), "width": width, "kern": kern, "missing": name is None,
                           "kernSource": None, "leftSideBearing": None, "rightSideBearing": None})
            x += widths[shown]
            prev = shown
        lines.append({"glyphs": glyphs, "width": round(x)})
    return {"unitsPerEm": font.em, "ascent": font.ascent, "descent": font.descent, "lines": lines, "paths": paths,
            "location": loc, "incompatible": sorted(set(bad))}


# -- static instances -------------------------------------------------------------------

class PairInterpolator(Interpolator):
    """Two fonts that are not a family (Element > Interpolate fonts): the first one is the default."""

    def __init__(self, a, b):  # noqa: super().__init__ needs a family; only the fonts are used here
        self.fonts = [a, b]
        self.default = a
        self._kerners = None


def build_instance(session: Session, fam: Family, location: dict[str, float], style: str):
    """A FontForge font at this location: a copy of the default master with every compatible glyph, width,
    anchor and kerning value interpolated. Returns (font, glyphs kept from the default master)."""
    ip = Interpolator(session, fam)
    font, skipped = interpolated_font(session, ip, ip.weights(location))
    _name_font(font, fam.family_name, style, fam, location)
    return font, skipped


def interpolated_font(session: Session, ip: Interpolator, w: list[float]):
    """A copy of ip's default font with every compatible glyph, width, anchor and kerning value mixed by the
    weights w. Returns (font, glyphs kept from the default font)."""
    from ..model import save_copy

    tmpdir = tempfile.mkdtemp(prefix="bilic-instance-")
    src = os.path.join(tmpdir, "default.sfd")
    save_copy(ip.default, src)  # a plain save would link the default font to this temporary file
    copy = os.path.join(tmpdir, "instance.sfd")
    shutil.copyfile(src, copy)
    font = session.fontforge.open(copy)
    from ..model import contours_to_layer

    skipped = []
    for g in list(font.glyphs()):
        name = g.glyphname
        cs = ip.contours(name, w, decompose=False)
        refs_match = all(name in f and [r[0] for r in f[name].references] == [r[0] for r in g.references] for f in ip.fonts)
        if cs is None or not refs_match:
            skipped.append(name)
            continue
        # Stroke skeletons are editor data and not exported, so the instance has only the outlines.
        g.foreground = contours_to_layer(session.fontforge, cs, bool(g.foreground.is_quadratic))
        if g.references:
            refs = []
            for k, (rname, matrix, *_rest) in enumerate(g.references):
                mats = [f[name].references[k][1] for f in ip.fonts]
                refs.append((rname, tuple(mix(w, [m[i] for m in mats]) for i in range(6))))
            g.references = tuple(refs)
        g.width = int(round(ip.width(name, w)))
        anchors = []
        for a in g.anchorPoints:
            per = [next((b for b in f[name].anchorPoints if b[0] == a[0] and b[1] == a[1]), None) for f in ip.fonts]
            if all(per):
                anchors.append((a[0], a[1], mix(w, [b[2] for b in per]), mix(w, [b[3] for b in per])))
            else:
                anchors.append(tuple(a[:4]))
        if anchors:
            g.anchorPoints = tuple(anchors)
    _interpolate_kerning(font, ip, w)
    for attr in ("os2_xheight", "os2_capheight"):
        setattr(font, attr, int(round(mix(w, [getattr(f, attr) for f in ip.fonts]))))
    return font, skipped


def _interpolate_kerning(font, ip: Interpolator, w: list[float]) -> None:
    for sub, is_class in _kern_subtables(font):
        if is_class:
            first, second, offsets = font.getKerningClass(sub)
            per = []
            for f in ip.fonts:
                try:
                    fa, fb, fo = f.getKerningClass(sub)
                except (OSError, EnvironmentError, TypeError):
                    per = None
                    break
                if list(fa) != list(first) or list(fb) != list(second):
                    per = None
                    break
                per.append(list(fo))
            if per:
                font.alterKerningClass(sub, first, second, tuple(int(round(mix(w, vals))) for vals in zip(*per)))
            continue
        for g in font.glyphs():
            pairs = _pairs_of(g, sub)
            if not pairs:
                continue
            # Each font's value for the pair as a shaper finds it: the fonts may keep their pairs in subtables with
            # other names (or have none at all).
            if ip._kerners is None:
                ip._kerners = [Kerner(f) for f in ip.fonts]
            new = {right: int(round(mix(w, [k.value(g.glyphname, right) for k in ip._kerners]))) for right in pairs}
            _write_pairs(g, sub, new)


@command(
    "family.exportInstance",
    "Export a static font (.otf .ttf .woff .woff2 .ufo) of one location of the family, or of a named instance: every "
    "glyph, width, anchor and kerning value interpolated between the masters. Glyphs that do not match in every "
    "master are taken from the default master and listed in skipped",
    familyId=Param(str), path=Param(str, True, "absolute file path; the format follows the extension"),
    instance=Param(str, False, "name of an instance of the family"), location=Param(dict, False),
    name=Param(str, False, "style name, when exporting a location"),
)
def family_export_instance(session: Session, familyId: str, path: str, instance: str | None = None,
                           location: dict | None = None, name: str | None = None) -> dict[str, Any]:
    from .font_commands import font_export

    fam = get_family(session, familyId)
    loc = _location_of(fam, location, instance)
    style = instance or name or _style_of(fam, loc)
    font, skipped = build_instance(session, fam, loc, style)
    entry = session.add_font(font, None, None)
    try:
        result = font_export(session, entry.id, path)
    finally:
        del session.fonts[entry.id]
        session.close_font(font)
    return {"path": result["path"], "format": result["format"], "style": style, "location": loc, "skipped": skipped}
