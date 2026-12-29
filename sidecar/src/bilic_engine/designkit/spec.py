"""The Design Spec: global parameters every recipe is built from.

Lengths are font units. Defaults are written for a 1000-unit em and scaled to
the font's em by `spec_for_em`.
"""

from __future__ import annotations

import copy
from typing import Any

BASE_EM = 1000

_DEFAULT: dict[str, Any] = {
    "metrics": {"cap": 700, "xheight": 520, "ascender": 740, "descender": -210, "overshoot": 12},
    "stems": {"vertical": 88, "horizontal": 74, "round_extra": 6},
    "contrast": 0.15,       # 0 = monoline; thins the top and bottom of curves
    "stress_angle": 0,      # degrees; tilts the counters of bowls (0 = vertical stress)
    "width": 1.0,           # proportion factor: 0.8 condensed, 1 normal, 1.2 extended
    "aperture": 0.5,        # 0 = closed, 1 = open (c, e, C)
    "curve": 0.56,          # bezier tension of bowls: 0.552 = elliptical, higher = squarer
    "terminals": "flat",
    "serif": "none",
    "spacing": {"straight": 0.9, "round": 0.55, "diagonal": 0.12},  # sidebearings as a factor of the stem
}

ARCHETYPES: dict[str, dict[str, Any]] = {
    "geometric-sans": {},
    "grotesque": {
        "metrics": {"cap": 710, "xheight": 530, "ascender": 740, "descender": -210, "overshoot": 11},
        "stems": {"vertical": 92, "horizontal": 80, "round_extra": 4},
        "contrast": 0.22, "width": 0.92, "aperture": 0.3, "curve": 0.6,
    },
    "light-extended": {
        "metrics": {"cap": 690, "xheight": 500, "ascender": 730, "descender": -200, "overshoot": 10},
        "stems": {"vertical": 40, "horizontal": 36, "round_extra": 3},
        "contrast": 0.05, "width": 1.18, "aperture": 0.6, "curve": 0.56,
        "spacing": {"straight": 1.6, "round": 1.0, "diagonal": 0.3},
    },
}

# Fields the UI shows as sliders. Lengths are given as fractions of the em.
SPEC_FIELDS: list[dict[str, Any]] = [
    {"path": "metrics.cap", "label": "Cap height", "group": "Metrics", "min": 0.45, "max": 0.9, "em": True},
    {"path": "metrics.xheight", "label": "x-height", "group": "Metrics", "min": 0.3, "max": 0.7, "em": True},
    {"path": "metrics.ascender", "label": "Ascender", "group": "Metrics", "min": 0.5, "max": 0.95, "em": True},
    {"path": "metrics.descender", "label": "Descender", "group": "Metrics", "min": -0.4, "max": -0.1, "em": True},
    {"path": "metrics.overshoot", "label": "Overshoot", "group": "Metrics", "min": 0, "max": 0.04, "em": True},
    {"path": "stems.vertical", "label": "Vertical stem", "group": "Weight", "min": 0.015, "max": 0.2, "em": True},
    {"path": "stems.horizontal", "label": "Horizontal stem", "group": "Weight", "min": 0.012, "max": 0.18, "em": True},
    {"path": "stems.round_extra", "label": "Round extra", "group": "Weight", "min": 0, "max": 0.03, "em": True},
    {"path": "contrast", "label": "Contrast", "group": "Weight", "min": 0, "max": 0.8, "step": 0.01},
    {"path": "width", "label": "Width", "group": "Shape", "min": 0.7, "max": 1.4, "step": 0.01},
    {"path": "aperture", "label": "Aperture", "group": "Shape", "min": 0, "max": 1, "step": 0.01},
    {"path": "curve", "label": "Curve tension", "group": "Shape", "min": 0.5, "max": 0.75, "step": 0.005},
    {"path": "stress_angle", "label": "Stress angle", "group": "Shape", "min": -30, "max": 30, "step": 1},
    {"path": "spacing.straight", "label": "Straight sidebearing", "group": "Spacing", "min": 0.2, "max": 2.5, "step": 0.01},
    {"path": "spacing.round", "label": "Round sidebearing", "group": "Spacing", "min": 0.1, "max": 2, "step": 0.01},
    {"path": "spacing.diagonal", "label": "Diagonal sidebearing", "group": "Spacing", "min": 0, "max": 1, "step": 0.01},
]
_CHOICES = {"terminals": ("flat",), "serif": ("none",)}
_EM_SCALED = [f["path"] for f in SPEC_FIELDS if f.get("em")]


def default_spec() -> dict[str, Any]:
    return copy.deepcopy(_DEFAULT)


def _get(spec: dict, path: str) -> Any:
    node: Any = spec
    for part in path.split("."):
        node = node[part]
    return node


def _set(spec: dict, path: str, value: Any) -> None:
    parts = path.split(".")
    node = spec
    for part in parts[:-1]:
        node = node.setdefault(part, {})
    node[parts[-1]] = value


def spec_for_em(em: int, archetype: str = "geometric-sans") -> dict[str, Any]:
    if archetype not in ARCHETYPES:
        raise ValueError(f"unknown archetype '{archetype}'; use one of {sorted(ARCHETYPES)}")
    spec = merge_spec(default_spec(), ARCHETYPES[archetype], em=None)
    k = em / BASE_EM
    for path in _EM_SCALED:
        _set(spec, path, round(_get(spec, path) * k))
    return spec


def merge_spec(spec: dict[str, Any], change: dict[str, Any], em: int | None) -> dict[str, Any]:
    """Return spec updated with `change` (nested dicts or dotted paths), validated against the field ranges."""
    out = copy.deepcopy(spec)
    flat: dict[str, Any] = {}

    def walk(prefix: str, value: Any) -> None:
        if isinstance(value, dict):
            for k, v in value.items():
                walk(f"{prefix}.{k}" if prefix else k, v)
        else:
            flat[prefix] = value

    walk("", change)
    fields = {f["path"]: f for f in SPEC_FIELDS}
    for path, value in flat.items():
        if path in _CHOICES:
            if value not in _CHOICES[path]:
                raise ValueError(f"{path} must be one of {list(_CHOICES[path])} (others are not built yet)")
            _set(out, path, value)
            continue
        if path not in fields:
            raise ValueError(f"unknown spec field '{path}'")
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{path} must be a number")
        f = fields[path]
        lo, hi = f["min"], f["max"]
        if f.get("em") and em:
            lo, hi = lo * em, hi * em
        if em is not None and not lo - 1e-9 <= value <= hi + 1e-9:
            raise ValueError(f"{path} must be between {round(lo, 3)} and {round(hi, 3)}")
        _set(out, path, round(value) if f.get("em") else float(value))
    m = out["metrics"]
    if em is not None:
        if not m["xheight"] < m["cap"] <= m["ascender"] + 1:
            raise ValueError("metrics must satisfy x-height < cap height <= ascender")
        if out["stems"]["vertical"] * 2.5 > m["xheight"]:
            raise ValueError("the vertical stem is too heavy for the x-height")
    return out


def derived_vars(spec: dict[str, Any], em: int) -> dict[str, float]:
    """Names recipes can use in expressions."""
    m, s = spec["metrics"], spec["stems"]
    w = float(spec["width"])
    stem, stem_h = float(s["vertical"]), float(s["horizontal"])
    stem_round = stem + float(s["round_extra"])
    thin = max(stem_h * (1 - float(spec["contrast"])), em * 0.004)
    os_ = float(m["overshoot"])
    xh, cap = float(m["xheight"]), float(m["cap"])
    sp = spec["spacing"]
    counter_n = xh * 0.6 * w
    return {
        "upm": float(em), "em": float(em),
        "cap": cap, "xheight": xh, "ascender": float(m["ascender"]), "descender": float(m["descender"]),
        "overshoot": os_, "baseline": 0.0,
        "stem": stem, "stem_h": stem_h, "stem_round": stem_round, "thin": thin,
        "contrast": float(spec["contrast"]), "aperture": float(spec["aperture"]), "width": w,
        "curve": float(spec["curve"]), "stress": float(spec["stress_angle"]),
        "counter_n": counter_n,
        "n_width": counter_n + 2 * stem,
        "o_width": (xh + 2 * os_) * 0.98 * w,
        "counter_H": cap * 0.56 * w,
        "H_width": cap * 0.56 * w + 2 * stem,
        "O_width": (cap + 2 * os_) * 1.0 * w,
        "sb_straight": stem * float(sp["straight"]),
        "sb_round": stem * float(sp["round"]),
        "sb_diagonal": stem * float(sp["diagonal"]),
    }
