"""Variable font export (M15.5): one TrueType variable font (or WOFF2) from the masters of a family, with fontTools.

The masters are not exported one by one through FontForge: each would be turned to quadratic curves on its own, and
the point counts would no longer match. Instead every master is built here from the engine's data:
  * outlines with components drawn in, every cubic turned to quadratic for all masters at once (cu2qu), and every
    contour turned the way its nesting in the default master asks (outlines clockwise, counters the other way);
  * widths, vertical metrics and names;
  * kerning written as the same feature code in every master, only the numbers differing: the pairs of all masters
    (each master's value as a shaper would read it) and the default master's groups.
fontTools' varLib then merges them into fvar, gvar, HVAR, GPOS variations and STAT. Glyphs that do not match in every
master keep the default master's outline in all of them (they do not vary) and are listed.
"""

from __future__ import annotations

import io
import os
from typing import Any

from .family import Family, get_family, _style_of
from .interpolation import Interpolator, decomposed
from .master_compat import pattern
from .registry import EngineError, Param, command
from .session import Session
from .spacing_commands import Kerner, _kern_subtables, _pairs_of

MAX_ERROR = 1.0  # font units: how far a quadratic curve may stray from the cubic it replaces


def _fonttools():
    try:
        import fontTools  # noqa: F401
    except ImportError as exc:  # pragma: no cover - the packaged engine bundles it
        raise EngineError("variable font export needs the fontTools package", "missing_dependency") from exc


# -- outlines --------------------------------------------------------------------------

def _signed_area(points: list[tuple[float, float]]) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1])) / 2


def _inside(poly, x, y) -> bool:
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < xi + (y - yi) * (xj - xi) / (yj - yi):
            hit = not hit
        j = i
    return hit


def reverse_flags(contours: list[dict[str, Any]]) -> list[bool]:
    """Which contours to reverse so outlines run clockwise and counters counter-clockwise (TrueType), by nesting."""
    polys = [[(p["x"], p["y"]) for p in c["points"]] for c in contours]
    flags = []
    for i, poly in enumerate(polys):
        depth = sum(1 for j, o in enumerate(polys) if j != i and len(o) >= 3 and all(_inside(o, x, y) for x, y in poly))
        clockwise = _signed_area(poly) < 0
        flags.append(clockwise != (depth % 2 == 0))
    return flags


def _segments(contour: dict[str, Any]) -> list[tuple[str, list[tuple[float, float]]]]:
    """A closed contour as segments from its first on-curve point: ('line'|'curve'|'qcurve', points after the start)."""
    pts = contour["points"]
    first = next(i for i, p in enumerate(pts) if "type" in p)
    pts = pts[first:] + pts[:first]
    pts = pts + pts[:1]  # back to the start
    segs = []
    run: list[tuple[float, float]] = []
    for p in pts[1:]:
        run.append((p["x"], p["y"]))
        if "type" in p:
            kind = "line" if len(run) == 1 else ("curve" if p["type"] == "curve" and len(run) == 3 else "qcurve")
            segs.append((kind, run))
            run = []
    return segs


def _reverse(contour: dict[str, Any]) -> dict[str, Any]:
    pts = list(reversed(contour["points"]))
    out = []
    for i, p in enumerate(pts):
        q = {"x": p["x"], "y": p["y"]}
        if "type" in p:
            prev = pts[i - 1]
            q["type"] = "line" if "type" in prev else ("qcurve" if any(x.get("type") == "qcurve" for x in pts) else "curve")
        out.append(q)
    return {"closed": True, "points": out}


def quadratic_glyphs(per_master: list[list[dict[str, Any]]]):
    """Draw the same glyph of every master as TrueType glyphs with matching points. per_master: closed contours."""
    from fontTools.cu2qu import curves_to_quadratic
    from fontTools.pens.ttGlyphPen import TTGlyphPen

    n = len(per_master)
    pens = [TTGlyphPen(None) for _ in range(n)]
    for ci in range(len(per_master[0])):
        segs = [_segments(m[ci]) for m in per_master]
        starts = []
        for m in per_master:
            c = m[ci]["points"]
            first = next(p for p in c if "type" in p)
            starts.append((first["x"], first["y"]))
        for k in range(n):
            pens[k].moveTo(starts[k])
        cur = list(starts)
        for si in range(len(segs[0])):
            kind = segs[0][si][0]
            if kind == "line":
                for k in range(n):
                    pens[k].lineTo(segs[k][si][1][0])
            elif kind == "curve":
                curves = [[cur[k], *segs[k][si][1]] for k in range(n)]
                splines = curves_to_quadratic(curves, [MAX_ERROR] * n)
                for k in range(n):
                    pens[k].qCurveTo(*splines[k][1:])
            else:
                for k in range(n):
                    pens[k].qCurveTo(*segs[k][si][1])
            cur = [segs[k][si][1][-1] for k in range(n)]
        for k in range(n):
            pens[k].closePath()
    return [p.glyph() for p in pens]


def _closed(contours: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [c for c in contours if c["closed"] and any("type" in p for p in c["points"]) and len(c["points"]) >= 2]


# -- kerning -----------------------------------------------------------------------------

def kerning_features(ip: Interpolator, glyphs: set[str]) -> tuple[list[str], list[str]]:
    """Feature code for each master, identical but for the numbers. Returns (code per master, warnings)."""
    fonts = ip.fonts
    default = ip.default
    warnings: list[str] = []
    # Glyph pairs: every pair any master lists, read the way a shaper reads each master.
    pairs: set[tuple[str, str]] = set()
    for f in fonts:
        for sub, is_class in _kern_subtables(f):
            if is_class:
                continue
            for g in f.glyphs():
                for right in _pairs_of(g, sub):
                    if g.glyphname in glyphs and right in glyphs:
                        pairs.add((g.glyphname, right))
    kerners = [Kerner(f) for f in fonts]
    pair_list = sorted(pairs)
    # Group pairs: the default master's classes; every master must have the same groups for them to vary.
    classes = []
    for sub, is_class in _kern_subtables(default):
        if not is_class:
            continue
        first, second, offsets = default.getKerningClass(sub)
        per = []
        for f in fonts:
            try:
                fa, fb, fo = f.getKerningClass(sub)
            except (OSError, EnvironmentError, TypeError):
                fa = None
            if fa is None or [sorted(x or ()) for x in fa] != [sorted(x or ()) for x in first] \
                    or [sorted(x or ()) for x in fb] != [sorted(x or ()) for x in second]:
                warnings.append("kerning groups differ between masters; group kerning uses the default master's values")
                per.append(list(offsets))
            else:
                per.append(list(fo))
        classes.append((sub, first, second, per))
    codes = []
    for k in range(len(fonts)):
        lines = []
        defs = []
        body = []
        for pi, (sub, first, second, per) in enumerate(classes):
            ncols = len(second)
            names_l, names_r = {}, {}
            for i, members in enumerate(first):
                members = [g for g in (members or ()) if g in glyphs]
                if members:
                    names_l[i] = f"@kL{pi}_{i}"
                    defs.append(f"{names_l[i]} = [{' '.join(members)}];")
            for j, members in enumerate(second):
                members = [g for g in (members or ()) if g in glyphs]
                if members:
                    names_r[j] = f"@kR{pi}_{j}"
                    defs.append(f"{names_r[j]} = [{' '.join(members)}];")
            for i in names_l:
                for j in names_r:
                    v = int(round(per[k][i * ncols + j]))
                    # Same pairs in every master, so a value that is 0 here but not elsewhere is still written.
                    if any(int(round(p[i * ncols + j])) for p in per):
                        body.append(f"    pos {names_l[i]} {names_r[j]} {v};")
        glyph_body = [f"    pos {l} {r} {int(round(kerners[k].value(l, r)))};" for l, r in pair_list
                      if any(kk.value(l, r) for kk in kerners)]
        if glyph_body or body:
            lines += defs
            lines.append("feature kern {")
            # Glyph pairs first: a shaper takes the first subtable that covers a pair, so they win over the groups.
            lines += glyph_body
            if glyph_body and body:
                lines.append("    subtable;")
            lines += body
            lines.append("} kern;")
        codes.append("\n".join(lines))
    return codes, sorted(set(warnings))


# -- the masters and the variable font -------------------------------------------------------

def build_master_fonts(session: Session, fam: Family):
    """TTFont objects for every master, in the family's master order, compatible for varLib."""
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from fontTools.ttLib import TTFont

    ip = Interpolator(session, fam)
    fonts = ip.fonts
    default = ip.default
    di = fonts.index(default)
    order = [g.glyphname for g in default.glyphs() if all(g.glyphname in f for f in fonts)]
    if ".notdef" in order:
        order.remove(".notdef")
    order.insert(0, ".notdef")
    static: list[str] = []
    glyph_sets: list[dict[str, Any]] = [{} for _ in fonts]
    for name in order:
        if name == ".notdef" and name not in default:
            for gs in glyph_sets:
                gs[name] = TTGlyphPen(None).glyph()
            continue
        per = [_closed(decomposed(f[name])) for f in fonts]
        same = all([pattern(c) for c in p] == [pattern(c) for c in per[di]] for p in per)
        if not same:
            static.append(name)
            per = [per[di]] * len(fonts)
        flags = reverse_flags(per[di])
        per = [[_reverse(c) if flags[i] else c for i, c in enumerate(p)] for p in per]
        try:
            drawn = quadratic_glyphs(per)
        except Exception:  # a contour cu2qu cannot follow in every master: keep it still
            static.append(name)
            drawn = quadratic_glyphs([per[di]] * len(fonts))
        for k, g in enumerate(drawn):
            glyph_sets[k][name] = g
    cmap = {g.unicode: g.glyphname for g in default.glyphs() if g.unicode >= 0 and g.glyphname in order}
    codes, warnings = kerning_features(ip, set(order))
    out = []
    for k, (m, f) in enumerate(zip(ip.masters, fonts)):
        loc = fam.full(m.location)
        fb = FontBuilder(default.em, isTTF=True)
        fb.setupGlyphOrder(order)
        fb.setupCharacterMap(cmap)
        fb.setupGlyf(glyph_sets[k])
        glyf = fb.font["glyf"]
        metrics = {}
        for name in order:
            g = glyf[name]
            g.recalcBounds(glyf)
            width = f[name].width if name in f else 0
            metrics[name] = (max(0, int(round(width))), getattr(g, "xMin", 0) if g.numberOfContours else 0)
        fb.setupHorizontalMetrics(metrics)
        asc, desc = int(f.ascent), int(f.descent)
        fb.setupHorizontalHeader(ascent=asc, descent=-desc, lineGap=int(f.hhea_linegap))
        style = m.name
        fb.setupNameTable({"familyName": fam.family_name, "styleName": style,
                           "psName": f"{fam.family_name.replace(' ', '')}-{style.replace(' ', '')}"})
        wght = next((a for a in fam.axes if a["tag"] == "wght"), None)
        fb.setupOS2(sTypoAscender=asc, sTypoDescender=-desc, sTypoLineGap=int(f.hhea_linegap),
                    usWinAscent=asc, usWinDescent=desc, sxHeight=int(f.os2_xheight), sCapHeight=int(f.os2_capheight),
                    usWeightClass=int(round(loc[wght["name"]])) if wght else 400, fsType=0)
        fb.setupPost()
        if codes[k]:
            fb.addOpenTypeFeatures(codes[k])
        buf = io.BytesIO()
        fb.save(buf)
        buf.seek(0)
        out.append(TTFont(buf))
    return out, static, warnings


def build_variable(session: Session, fam: Family):
    _fonttools()
    from fontTools import varLib
    from fontTools.designspaceLib import AxisDescriptor, DesignSpaceDocument, InstanceDescriptor, SourceDescriptor

    masters, static, warnings = build_master_fonts(session, fam)
    ip_masters = [m for m in fam.masters]
    doc = DesignSpaceDocument()
    for a in fam.axes:
        ax = AxisDescriptor()
        ax.tag, ax.name, ax.minimum, ax.default, ax.maximum = a["tag"], a["name"], a["minimum"], a["default"], a["maximum"]
        doc.addAxis(ax)
    for m, font in zip(ip_masters, masters):
        s = SourceDescriptor()
        s.font = font
        s.name = m.name
        s.familyName = fam.family_name
        s.styleName = m.name
        s.location = fam.full(m.location)
        doc.addSource(s)
    seen = set()
    named = [(m.name, fam.full(m.location)) for m in ip_masters] + [(i["name"], fam.full(i["location"])) for i in fam.instances]
    for name, loc in sorted(named, key=lambda x: tuple(x[1][a["name"]] for a in fam.axes)):
        key = tuple(sorted(loc.items()))
        if key in seen:
            continue
        seen.add(key)
        inst = InstanceDescriptor()
        inst.familyName = fam.family_name
        inst.styleName = name
        inst.location = loc
        doc.addInstance(inst)
    vf, _model, _ = varLib.build(doc)
    return vf, static, warnings, [i.styleName for i in doc.instances]


@command(
    "family.exportVariable",
    "Export the family as one variable font: .ttf (TrueType outlines with gvar, fvar, HVAR, STAT and kerning that "
    "varies) or .woff2 for the web. Masters and named instances become the font's named instances. Glyphs that do not "
    "match in every master keep the default master's outline (listed in static)",
    familyId=Param(str), path=Param(str, True, "absolute .ttf or .woff2 path"),
)
def family_export_variable(session: Session, familyId: str, path: str) -> dict[str, Any]:
    fam = get_family(session, familyId)
    ext = os.path.splitext(path)[1].lower()
    if ext not in (".ttf", ".woff2"):
        raise EngineError("a variable font is exported as .ttf or .woff2", "invalid_params")
    if len(fam.masters) < 2:
        raise EngineError("a variable font needs at least two masters", "invalid_params")
    vf, static, warnings, instances = build_variable(session, fam)
    if ext == ".woff2":
        vf.flavor = "woff2"
    try:
        vf.save(path)
    except OSError as exc:
        raise EngineError(f"could not export {path}: {exc}", "export_failed", {"path": path}) from exc
    return {
        "path": path, "format": ext[1:], "size": os.path.getsize(path),
        "axes": [a["tag"] for a in fam.axes], "instances": instances,
        "static": sorted(set(static) - {".notdef"}), "warnings": warnings,
        "style": _style_of(fam, fam.default_location()),
    }
