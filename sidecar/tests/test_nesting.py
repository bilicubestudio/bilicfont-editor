"""Turning contours by nesting on export: shapes that cross are outlines, shapes wholly inside are counters."""

from bilic_engine.nesting import ring_inside
from bilic_engine.commands.variable_export import reverse_flags

LEGS = [(467, 0), (417, 0), (250, 434), (83, 0), (33, 0), (224, 500), (275, 500)]  # an A without its bar, clockwise
BAR = [(134, 160), (134, 200), (367, 200), (367, 160)]  # corners in the legs, clockwise


def test_bar_over_the_legs_of_an_a_is_not_inside():
    assert not ring_inside(BAR, LEGS)


def test_square_wholly_inside_is_inside():
    assert ring_inside([(30, 30), (70, 30), (70, 70), (30, 70)], [(0, 0), (100, 0), (100, 100), (0, 100)])


def test_bar_stays_an_outline_in_variable_export():
    as_dicts = [{"points": [{"x": x, "y": y, "type": "line"} for x, y in c]} for c in (LEGS, BAR)]
    assert reverse_flags(as_dicts) == [False, False]
