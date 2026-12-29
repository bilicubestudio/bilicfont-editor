# Type design fundamentals

The optical rules that make letters look even. Geometry that is mathematically equal often looks wrong; type designers correct for the eye.

## Vertical proportions

- **x-height** sets the apparent size and the text colour. Large (0.50-0.56 em of cap 0.70) reads well small; small x-heights feel elegant and need more size.
- **Cap height** around 0.68-0.72 em; ascenders usually reach a little above cap height so `l` and `H` do not look equal.
- **Descenders** roughly match the ascender extension; short descenders save line space.

## Overshoot

Round and pointed shapes look smaller than flat ones at the same height. Let `o O c e s` go past the baseline and the x-height or cap height by about 1-3% of the em (10-15 units at 1000). Apexes of `A V v w` need even more, or a flat apex. In the spec this is `metrics.overshoot`; QA flags round glyphs without it.

## Weight and contrast

- **Horizontals look heavier than verticals** of the same thickness: make horizontal stems 5-15% thinner (`stems.horizontal` below `stems.vertical`), even in a "monoline" design.
- **Rounds look lighter than straights**: curves need a little more weight at their thickest point (`stems.round_extra`).
- **Contrast** is the thick/thin ratio. Geometric and grotesque sans: 0.05-0.2. Humanist: 0.15-0.3. Transitional and modern serifs: 0.4-0.8.
- **Stress** is the angle of the thin parts: vertical (0) for geometric and neo-grotesque, tilted 10-20 degrees for humanist and old-style.
- **Joins thin out**: where an arch meets a stem (`n h m`), the joint is thinner than the stem, or the junction becomes a dark spot.

## Width and counters

- The counters (enclosed and open white spaces) must look equal across the alphabet: `n` and `o` set the rhythm of lowercase, `H` and `O` of capitals.
- `O` is wider than `H`; `o` is a little wider than `n`. Round letters fill to the edge while straight letters do not.
- **Aperture** is how open `c e s a` are. Open apertures read better at small sizes; closed ones look compact and geometric.

## Consistency

Every glyph is judged next to the others. The same stem, the same overshoot, the same curve tension and the same terminal treatment everywhere. That is why recipes share parts and spec values instead of each glyph being drawn alone.

## Typical mistakes

- Equal-weight horizontals and verticals; crossbars that look too dark.
- `o` exactly on the baseline and x-height (looks small).
- Arches that join the stem at full thickness (dark joints).
- Counters of `n` and `o` that differ a lot (uneven rhythm).
- Mechanically mirrored `b/d` and `p/q` are fine for a geometric sans, but humanist designs often need small differences.
