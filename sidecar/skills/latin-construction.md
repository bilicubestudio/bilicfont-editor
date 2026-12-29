# Latin construction

How each Latin letter is built from parts, what it depends on, and where it usually goes wrong. The starter recipes follow these constructions, so refine them rather than starting from nothing.

## Lowercase

| Glyph | Construction | Watch for |
|---|---|---|
| n | stem + arch | the arch join: thin it (`join`) so the shoulder does not clot |
| h m r | from n: longer stem; two arches; stem + shortened arch | `m` counters slightly narrower than `n`; the arm of `r` must not crowd the next letter |
| u | n turned 180 degrees | |
| o | bowl | widest round letter in the lowercase; overshoots at top and bottom |
| c e | bowl with an opening; e adds a bar | the same aperture in both; the bar of e sits a little above the middle |
| b d p q | stem + bowl, mirrored versions | the bowl overlaps the stem by about half a stem so the join is not too dark |
| a | geometric: bowl + right stem at x-height | the bowl is narrower than `o` (about 0.95) |
| g | geometric: bowl + stem down to the descender + hook arc | the hook ends close to the descender line and does not reach under the bowl |
| i j l | stem; dot above; j adds a hook below the baseline | the dot is slightly larger than the stem and sits between x-height and ascender |
| f t | stem + bar at x-height; f adds a hook at the top | the bar of t and f is the same; t is shorter than the ascender |
| k | stem + arm + leg | the leg starts on the arm, not on the stem; diagonals thinner than the stem |
| s | two arcs and a spine | the hardest letter: the spine is thinner than the curves; the top is a little narrower than the bottom; it leans over if the top is too big |
| v w y x z | diagonals and chevrons | diagonals thinner than straight stems (about 0.9); `y` shares the angle of `v` |

## Uppercase

| Glyph | Construction | Watch for |
|---|---|---|
| H | two stems + bar | the bar just above the middle |
| I L E F T | from H's parts | E arms: middle shortest, bottom longest |
| O | bowl | wider than H; overshoot |
| C G Q | from O; G adds a bar and a short stem; Q a tail | G's bar at the middle; Q's tail does not close the counter |
| D | stem + right half ring (`arc` 270 to 450) + bars | the bowl starts after a straight part of the bars |
| P B R | stem + one or two half rings + bars | B: the upper bowl is smaller; R: the leg starts at the bowl |
| U J | stems + bottom half ring | J sits on the baseline with a short hook |
| S | like s, taller | the same care as s |
| A V W X Y | chevrons and diagonals | A's bar below the middle; W from two Vs with overlapping inner strokes |
| K M N Z | stems, diagonals, clipped to the cap height | diagonal strokes of M and N are thinner than stems |

## Dependencies

A recipe that uses `{"part": "glyph", "name": "n"}` depends on `n` and rebuilds when `n` changes; `designkit_get` shows the build order. In the starter, `u` is `n` turned 180 degrees, and `d` and `q` mirror `b` and `p`. Other letters share parts and spec variables rather than whole glyphs, so a spec change reaches them all. When several glyphs repeat the same entries, define a part (`designkit_definePart`) so they stay in step.

Locked glyphs do not rebuild. If a stage needs a locked glyph changed, ask the user.

## Proportions to check

- `n` is the reference width for the lowercase, `H` for the uppercase. `o` is a little wider than `n`, `O` wider than `H`.
- Round letters overshoot top and bottom; pointed letters (`v A`) overshoot at the point.
- Horizontals are thinner than verticals; diagonals in between.
- The same terminal treatment everywhere (flat cuts in version 1).
