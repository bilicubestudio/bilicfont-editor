# QA checklist

What `qa_report` measures, what each issue means, and the technical checks a font must pass before export.

## Reading qa_report

Each glyph gets a score (100 = no issues) and issues with a severity (error, warning, info) and a code:

| Code | Meaning | Usual fix |
|---|---|---|
| `stem` | measured stem differs from the expected stem by more than 5% | recipe uses a fixed width instead of `stem`; or the part overlaps another |
| `thin` | thinnest stroke below the expected thin | contrast too high, or a cut eats into a stroke |
| `height` | top or bottom off the metric line | wrong `top`/`bottom` in a part |
| `overshootTop` / `overshootBottom` | a round glyph does not pass the line by the overshoot | bowl without `overshoot`, or clipped by a box |
| `negativeSidebearing` | the outline sticks out of the advance | check `spacing` and `width` |
| `kink` | a curve changes direction sharply at a point | usually a hand-drawn outline; rebuild from a recipe |
| `manyPoints` | far more points than the shape needs | simplify, or rebuild from a recipe |
| `color` | ink density differs from similar glyphs by more than 20% | adjust weight or width of that glyph |
| validation codes | open contours, wrong direction, self-intersection, missing extrema | `glyph_fix`, or rebuild from a recipe |

`source` says what QA compared against: the Design Spec, or the font's reference glyphs `n o H O` when there is no spec.

## Before export

1. `font_validate` is clean, or every remaining issue is understood.
2. Names set: family, style, full name, PostScript name (`font_info`, `font_setInfo`).
3. Vertical metrics: ascender, descender and line gap cover every glyph; x-height and cap height set.
4. Every glyph that should have a code point has one; `.notdef` and `space` exist.
5. Kerning and features compile (`font_featureCode` shows errors).
6. Export with hinting for TrueType/OpenType (`font_export` `autohint`) and integer coordinates (`round`).
7. Open the exported file again and look at a proof.
