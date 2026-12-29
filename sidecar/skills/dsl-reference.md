# Design Spec and recipe reference

The format of the Design Spec and glyph recipes, the parts they use, and the variables available in expressions. Read `bilic://designkit/reference` for the live part list with every parameter and default.

## Design Spec

`designkit_get` returns it; `designkit_setSpec` changes it with nested objects or dotted paths:

```json
{"stems": {"vertical": 92}, "contrast": 0.2, "metrics.xheight": 530}
```

Groups: `metrics` (cap, xheight, ascender, descender, overshoot), `stems` (vertical, horizontal, round_extra), `contrast`, `stress_angle`, `width`, `aperture`, `curve`, `spacing` (straight, round, diagonal). Values are checked: x-height below cap height, stems at most 40% of the x-height, and each field within its range.

## Recipes

```json
{
  "unicode": 110, "class": "lower", "shape": "straight",
  "vars": {"aw": "stem * 2 + counter_n * 0.82"},
  "parts": [
    {"part": "stem", "top": "xheight"},
    {"part": "arch", "width": "aw"},
    {"part": "box", "op": "subtract", "x0": 0, "x1": 40, "y0": 0, "y1": 40}
  ],
  "spacing": {"left": "straight", "right": "round"},
  "width": "aw + sb_straight * 2"
}
```

- `class`: upper, lower, figure, punctuation, space, other. `shape`: straight, round, diagonal, mixed, none (QA uses both).
- `parts` run in order; each is added unless `op` is `subtract` or `intersect`, which cut everything before it.
- `spacing.left/right`: `straight`, `round`, `diagonal`, or an expression in units. Defaults follow `shape` (mixed = straight left, round right).
- `width` is optional: by default the advance is the outline plus the sidebearings.
- `vars` define names for this recipe; they may use the spec variables.
- Glyphs are positioned automatically: the outline is shifted so the left sidebearing is right.

## Expressions

Numbers or strings such as `"xheight + overshoot"`, `"max(stem, 80) * 1.1"`. Operators `+ - * / // % **`, functions `min max abs round sqrt sin cos tan` (degrees). Unknown names are errors, so typos are caught.

Variables (all in font units): `upm em cap xheight ascender descender overshoot baseline stem stem_h stem_round thin contrast aperture width curve stress counter_n n_width o_width counter_H H_width O_width sb_straight sb_round sb_diagonal`.

## Parts

| Part | Use | Main parameters |
|---|---|---|
| `stem` | vertical stroke | x, bottom, top, width |
| `bar` | horizontal stroke | x0, x1, y, thickness, align center/top/bottom |
| `box` | rectangle, usually a cutter | x0, y0, x1, y1 |
| `diagonal` | stroke along a centreline | x0, y0, x1, y1, thickness (across the stroke) |
| `chevron` | V or A shape | x, width, bottom, top, apex bottom/top, thickness, bar |
| `polygon` | any straight-sided shape | points [[x, y], ...] |
| `bowl` | o, O and bowls of b d p q | x, bottom, top, width, side, thin, overshoot, stress |
| `ellipse` | solid ellipse | cx, cy, rx, ry |
| `arch` | shoulder and right leg of n h m | x, width, top, bottom, join, stem, thin |
| `arc` | part of an elliptical ring: hooks, s and S curves, bowls of B D P R | x, bottom, top, width, side, thin, overshoot, start, end, cut radial/horizontal/vertical |
| `dot` | i and j dots | cx, cy, size, shape round/square |
| `glyph` | another glyph's outline | name, transform none/mirror/rotate180/flip, dx, dy |

### The arc part

`arc` places its ellipse like `bowl` (left edge `x`, `bottom`, `top`, `width`, plus `overshoot` above and below) and keeps the stretch from `start` to `end`. Angles are degrees counter-clockwise from 3 o'clock: 90 is the top, 180 the left, 270 the bottom, 360 (or 0) the right again. The stroke always runs counter-clockwise from `start` to `end`, so the right half of a ring is `start: 270, end: 450`.

`side` is the thickness at the left and right of the ring, `thin` at the top and bottom. `cut` shapes both ends: `radial` (towards the centre, the default), `horizontal` or `vertical` (flat terminals).

```json
{"part": "arc", "x": 0, "width": "stem * 3.4", "bottom": "descender", "top": 0,
 "side": "stem", "start": 205, "end": 360}
```

That is the hook of `j`: the bottom of a ring below the baseline, joined to a stem at its right end. Hooks join a stem where the arc ends at 0/360 or 180, because there the ring is vertical. For the bowl of `D` or `P`, use `overshoot: 0`, `thin: "stem_h"` and `start: 270, end: 450`, and meet it with bars at the same height.

When two parts butt end to end (the spine of `s`), cover the join with a short box slightly thicker than the stroke. Edges that coincide exactly make the overlap removal fail.

## Defining parts

`designkit_definePart` stores a reusable part made of other parts, with parameters and defaults:

```json
{"params": {"top": "xheight", "w": "stem"},
 "parts": [{"part": "stem", "top": "top", "width": "w"},
           {"part": "bar", "x1": "w * 3", "y": "top", "align": "top"}]}
```

Glyphs that use it are rebuilt when it changes. Prefer a shared part to copying the same entries into several recipes.

## Errors

`designkit_setRecipe` builds the recipe before saving it. Errors name the glyph and the problem (`unknown name 'xheigth'`, `unknown part 'spline'`, `circular dependency n -> u -> n`); the font is unchanged when a recipe fails.
