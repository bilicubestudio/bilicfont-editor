"""Designkit: parametric glyph construction for BilicFont Editor (M4).

A font's design is described by a Design Spec (global parameters such as metrics,
stem weights, contrast and spacing) and one recipe per glyph. A recipe lists
parts from a shared part library (stems, bars, bowls, arches, chevrons, ...)
whose sizes are expressions over the spec. The builder turns recipes into clean
outlines through FontForge, so geometry quality comes from the engine and the
designer (human or AI) only decides the design.
"""

from .expr import ExprError, evaluate
from .spec import SPEC_FIELDS, default_spec, derived_vars, merge_spec, spec_for_em

__all__ = ["ExprError", "evaluate", "SPEC_FIELDS", "default_spec", "derived_vars", "merge_spec", "spec_for_em"]
