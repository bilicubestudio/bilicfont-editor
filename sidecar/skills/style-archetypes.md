# Style archetypes

What sets a style apart, as Design Spec values. Start every font from the closest archetype with `designkit_start`, then move the spec towards the brief. Values are for a 1000-unit em; the engine scales them to the font.

## Geometric sans (version 1 focus)

Built from circles, straight lines and a constant stroke. Think of drafting tools, the Bauhaus, modern brands.

| Spec | Value | Why |
|---|---|---|
| contrast | 0 to 0.15 | near-monoline; a little contrast keeps joins from clotting |
| stress_angle | 0 | vertical stress, symmetrical bowls |
| width | 1.0 to 1.1 | round letters close to circles: `o` nearly as wide as it is tall |
| aperture | 0.4 to 0.6 | moderate; open apertures drift towards humanist |
| curve | 0.552 to 0.57 | elliptical, not squarish |
| metrics.xheight | 480 to 520 | modest x-height with long ascenders gives the classic look |
| overshoot | 10 to 14 | round letters must reach past the lines or they look small |

Character comes from: a single-storey `a` and `g` (bowl plus stem), round `o e c` close to circles, a tall `t`, pointed or flat `v w` apexes, `M` with vertical sides, `G` without a spur. Keep `e` and `c` apertures equal.

Typical failures: circles that look too small next to the straights (raise overshoot and `round_extra`), joins that clot where arches meet stems (more contrast or a deeper `join`), and a too-even weight that makes horizontals look heavier than verticals (keep `stems.horizontal` 10 to 15 % below `stems.vertical`).

Weights: light around stem 40, regular around 88, bold around 130 to 150. Bolder weights need more contrast (0.1 to 0.2) and slightly wider letters.

## Grotesque

Nineteenth-century sans heritage: tighter apertures, more contrast, slightly narrower. Spec: contrast 0.2 to 0.3, aperture 0.2 to 0.35, width 0.9 to 0.95, curve 0.58 to 0.62 (squarer bowls), x-height 520 to 540. Terminals of `c e s` tend horizontal.

## Light extended

Thin and wide, for display. Spec: stems 30 to 50, contrast near 0, width 1.15 to 1.3, aperture 0.6, and generous spacing (straight 1.4 to 1.8 times the stem). Thin strokes forgive less: curves must be smooth, and diagonals need ink traps less than they need even joins.

## Moving between them

- Brief says friendly, open or warm: raise aperture, keep contrast low.
- Brief says industrial, compact or newsy: lower aperture, narrow the width, add contrast.
- Brief says elegant or luxurious: lighter stems, higher contrast, longer ascenders.
- Brief says playful: slightly larger x-height, rounder curves, open apertures.

Change one or two spec values at a time and look at the proof before the next change.
