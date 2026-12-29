"""Deterministic quality measurements: the ruler next to the proof sheet's eye.

measure_glyph scans a glyph's outline: stem widths on a horizontal scanline,
curve thickness on a vertical one, vertical extents against the metrics and
overshoot, sidebearings, ink density, point count and near-smooth kinks.
qa_report compares those numbers with the Design Spec (or, for fonts without
one, with reference glyphs n, o, H and O) and lists concrete issues.
"""

from __future__ import annotations

import math
import statistics
import unicodedata
from typing import Any

from . import geometry as geo
from .proof import glyph_shape
from .raster import flatten_contour

VALIDATION = {
    0x2: "openContour", 0x4: "selfIntersecting", 0x8: "wrongDirection", 0x10: "flippedReference",
    0x20: "missingExtrema", 0x80: "tooManyPoints", 0x200: "badGlyphName", 0x40000: "pointsTooFarApart",
    0x80000: "nonIntegral", 0x200000: "duplicateName", 0x400000: "duplicateUnicode",
}
SEVERITY_WEIGHT = {"error": 12, "warning": 5, "info": 1}
# Glyphs whose top sits between the x-height and the ascender by design.
INTERMEDIATE_HEIGHT = {"t"}


def _polys(shape: geo.Shape) -> list[list[tuple[float, float]]]:
    return [flatten_contour(c, 16) for c in shape]


def _runs(polys, value: float, horizontal: bool) -> list[tuple[float, float]]:
    """Ink runs where the line y=value (horizontal) or x=value crosses the outline (nonzero rule)."""
    hits: list[tuple[float, int]] = []
    for poly in polys:
        n = len(poly)
        for i in range(n):
            (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % n]
            a0, a1, b0, b1 = (y0, y1, x0, x1) if horizontal else (x0, x1, y0, y1)
            if a0 == a1 or not (min(a0, a1) <= value < max(a0, a1)):
                continue
            t = (value - a0) / (a1 - a0)
            hits.append((b0 + t * (b1 - b0), 1 if a1 > a0 else -1))
    hits.sort()
    runs, wind, start = [], 0, 0.0
    for pos, d in hits:
        was = wind
        wind += d
        if was == 0 and wind != 0:
            start = pos
        elif was != 0 and wind == 0 and pos - start > 0.5:
            runs.append((start, pos))
    return runs


def _area(polys) -> float:
    total = 0.0
    for p in polys:
        total += sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1])) / 2
    return abs(total)


def _kinks(shape: geo.Shape) -> int:
    """On-curve points between two curves whose handles are almost, but not quite, aligned."""
    count = 0
    for contour in shape:
        segs = contour[1:]
        n = len(segs)
        for i in range(n):
            a, b = segs[i], segs[(i + 1) % n]
            if a[0] != "C" or b[0] != "C":
                continue
            px, py = a[5], a[6]
            v1 = (px - a[3], py - a[4])
            v2 = (b[1] - px, b[2] - py)
            if math.hypot(*v1) < 1 or math.hypot(*v2) < 1:
                continue
            ang = abs(math.degrees(math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1])))
            if 1.5 < ang < 12:
                count += 1
    return count


def classify(glyph, recipe: dict[str, Any] | None) -> tuple[str, str]:
    if recipe:
        return recipe.get("class", "other"), recipe.get("shape", "mixed")
    u = glyph.unicode
    if u < 0:
        return "other", "mixed"
    cat = unicodedata.category(chr(u))
    cls = {"Lu": "upper", "Ll": "lower", "Nd": "figure", "Zs": "space"}.get(cat, "punctuation" if cat[0] == "P" else "other")
    ch = chr(u)
    shape = "round" if ch in "oOcCeQGsSbdpq" and ch in "oOQ" else "straight" if ch in "HInhmuliIELFT" else \
        "diagonal" if ch in "AVWXYvwxykKzZ" else "mixed"
    return cls, shape


def measure_glyph(font, name: str, metrics: dict[str, float], recipe: dict[str, Any] | None = None) -> dict[str, Any]:
    g = font[name]
    shape = glyph_shape(font, name)
    polys = _polys(shape)
    cls, kind = classify(g, recipe)
    out: dict[str, Any] = {"name": name, "class": cls, "shape": kind, "width": g.width, "points": 0}
    out["points"] = sum(len(c) for c in g.foreground)
    box = geo.bounds(shape)
    if not box:
        out["empty"] = True
        return out
    x0, y0, x1, y1 = (round(v, 1) for v in g.boundingBox())
    body = metrics["cap"] if cls == "upper" else metrics["xheight"]
    out.update({
        "bounds": [x0, y0, x1, y1], "lsb": x0, "rsb": round(g.width - x1, 1), "top": y1, "bottom": y0,
        "body": body,
    })
    # Uppercase straight glyphs scan low to miss the crossbars of H, E and F; others scan mid-height.
    scan_y = body * (0.3 if cls == "upper" and kind != "round" else 0.5)
    out["stems"] = [round(b - a, 1) for a, b in _runs(polys, scan_y, True)]
    out["stemScanY"] = round(scan_y)
    cx = (x0 + x1) / 2
    out["thicknesses"] = [round(b - a, 1) for a, b in _runs(polys, cx, False)]
    out["thicknessScanX"] = round(cx)
    out["density"] = round(_area(polys) / max(1.0, g.width * (y1 - y0)), 3)
    # A small separate contour above the body (the dot of i and j) does not set the glyph's height.
    tops = sorted(((geo.bounds([c]), c) for c in shape), key=lambda t: -t[0][3])
    if len(tops) > 1 and tops[0][0][1] > body:
        out["dot"] = True
        out["top"] = round(max(b[3] for b, _ in tops[1:]), 1)
    out["kinks"] = _kinks(shape)
    state = g.validate(True)
    out["validation"] = [code for bit, code in VALIDATION.items() if state & bit]
    return out


def _issue(sev: str, code: str, message: str, **data: Any) -> dict[str, Any]:
    return {"severity": sev, "code": code, "message": message, **data}


def check(m: dict[str, Any], expect: dict[str, float]) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    if m.get("empty"):
        if m["class"] not in ("space",):
            issues.append(_issue("info", "empty", "no outline"))
        return issues
    for code in m["validation"]:
        sev = "error" if code in ("openContour", "selfIntersecting", "wrongDirection", "duplicateUnicode") else "warning"
        issues.append(_issue(sev, code, f"FontForge validation: {code}"))
    cls, kind = m["class"], m["shape"]
    os_ = expect["overshoot"]
    body = m["body"]
    tall = m["top"] > body + (expect["ascender"] - body) / 2 if cls == "lower" else False
    target_top = expect["ascender"] if tall else body
    if cls in ("upper", "lower"):
        tol = max(2.0, os_ * 0.35)
        if kind == "round":
            if abs(m["top"] - (target_top + os_)) > tol:
                issues.append(_issue("warning", "overshootTop", f"top {m['top']} should be {round(target_top + os_)} "
                                     f"({'ascender' if tall else 'body'} + overshoot)", expected=round(target_top + os_), actual=m["top"]))
            if m["bottom"] > -os_ + tol and m["bottom"] > expect["descender"] / 2:
                issues.append(_issue("warning", "overshootBottom", f"bottom {m['bottom']} should be {round(-os_)}",
                                     expected=round(-os_), actual=m["bottom"]))
        elif kind in ("straight", "diagonal") and m["name"] not in INTERMEDIATE_HEIGHT:
            if abs(m["top"] - target_top) > 1.5 and abs(m["top"] - (target_top + os_)) > 1.5:
                issues.append(_issue("warning", "height", f"top {m['top']} is off the {'ascender' if tall else 'x-height' if cls == 'lower' else 'cap height'} ({round(target_top)})",
                                     expected=round(target_top), actual=m["top"]))
        # Stems on the scanline: compare the stem-like runs with the expected weight.
        if kind in ("straight", "round", "mixed"):
            want = expect["stem_round"] if kind == "round" else expect["stem"]
            runs = [r for r in m["stems"] if r < want * 2.2]
            if kind == "mixed":
                runs = [r for r in runs if abs(r - expect["stem"]) / expect["stem"] < 0.35 or abs(r - expect["stem_round"]) / expect["stem"] < 0.35]
                want_any = (expect["stem"], expect["stem_round"])
            else:
                want_any = (want,)
            for r in runs:
                dev = min(abs(r - w) for w in want_any)
                if dev > max(2.0, want * 0.05):
                    issues.append(_issue("warning", "stem", f"stem {r} on y={m['stemScanY']} differs from {round(want)} by {round(dev)}",
                                         expected=round(want), actual=r))
        if kind == "round" and len(m["thicknesses"]) >= 2:
            for t in (m["thicknesses"][0], m["thicknesses"][-1]):
                if abs(t - expect["thin"]) > max(2.0, expect["thin"] * 0.08):
                    issues.append(_issue("info", "thin", f"curve thickness {t} at x={m['thicknessScanX']} differs from {round(expect['thin'])}",
                                         expected=round(expect["thin"]), actual=t))
        if m["kinks"]:
            issues.append(_issue("warning", "kink", f"{m['kinks']} almost-smooth point(s): handles are not aligned"))
        if kind != "diagonal" and (m["lsb"] < 0 or m["rsb"] < 0):
            issues.append(_issue("warning", "negativeSidebearing", f"sidebearings {m['lsb']} / {m['rsb']}"))
    if m["points"] > 120:
        issues.append(_issue("info", "manyPoints", f"{m['points']} points"))
    return issues


def _expectations(font, metrics: dict[str, float], spec_vars: dict[str, float] | None,
                  measured: dict[str, dict[str, Any]]) -> dict[str, float]:
    if spec_vars:
        return {k: spec_vars[k] for k in ("stem", "stem_round", "thin", "overshoot", "ascender", "descender", "xheight", "cap")}
    # No spec: take the reference glyphs as the norm.
    def first_run(name: str, key: str, default: float) -> float:
        m = measured.get(name)
        vals = (m or {}).get(key) or []
        return vals[0] if vals else default
    stem = first_run("n", "stems", first_run("H", "stems", font.em * 0.08))
    o = measured.get("o") or measured.get("O") or {}
    os_ = max(0.0, (o.get("top", metrics["xheight"]) - (metrics["xheight"] if "o" in measured else metrics["cap"]))) if o else font.em * 0.01
    return {"stem": stem, "stem_round": first_run("o", "stems", stem * 1.05), "thin": first_run("o", "thicknesses", stem * 0.8),
            "overshoot": os_, **{k: metrics[k] for k in ("ascender", "descender", "xheight", "cap")}}


def report(font, metrics: dict[str, float], recipes: dict[str, dict], names: list[str] | None = None,
           spec_vars: dict[str, float] | None = None) -> dict[str, Any]:
    if names is None:
        names = [g.glyphname for g in font.glyphs() if (g.foreground or g.references or g.glyphname in recipes)]
    names = [n for n in names if n in font]
    measured = {n: measure_glyph(font, n, metrics, recipes.get(n)) for n in names}
    for ref in ("n", "o", "H", "O"):
        if ref in font and ref not in measured:
            measured[ref] = measure_glyph(font, ref, metrics, recipes.get(ref))
    expect = _expectations(font, metrics, spec_vars, measured)
    glyphs = []
    for n in names:
        m = measured[n]
        glyphs.append({"name": n, "measure": m, "issues": check(m, expect)})
    # Colour: ink density against others of the same class and shape.
    groups: dict[tuple[str, str], list[float]] = {}
    for item in glyphs:
        m = item["measure"]
        if not m.get("empty") and m["class"] in ("upper", "lower"):
            groups.setdefault((m["class"], m["shape"] if m["shape"] != "mixed" else "straight"), []).append(m["density"])
    for item in glyphs:
        m = item["measure"]
        key = (m["class"], m["shape"] if m["shape"] != "mixed" else "straight")
        vals = groups.get(key, [])
        if len(vals) >= 3 and not m.get("empty"):
            med = statistics.median(vals)
            if med and abs(m["density"] - med) / med > 0.2:
                item["issues"].append(_issue("info", "color", f"ink density {m['density']} vs {round(med, 3)} for {key[0]} {key[1]} glyphs "
                                             f"({'darker' if m['density'] > med else 'lighter'})", expected=round(med, 3), actual=m["density"]))
    for item in glyphs:
        item["score"] = max(0, 100 - sum(SEVERITY_WEIGHT[i["severity"]] for i in item["issues"]))
    counts: dict[str, int] = {}
    for item in glyphs:
        for i in item["issues"]:
            counts[i["code"]] = counts.get(i["code"], 0) + 1
    score = round(statistics.mean([i["score"] for i in glyphs]), 1) if glyphs else 100.0
    return {"score": score, "expected": {k: round(v, 1) for k, v in expect.items()}, "counts": counts, "glyphs": glyphs,
            "source": "spec" if spec_vars else "reference glyphs"}
