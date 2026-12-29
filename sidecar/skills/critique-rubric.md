# Critique rubric

How to judge glyphs and give feedback that leads to a concrete change. A critique names the glyph, what is wrong, the measurement, and the change to make.

## Look in this order

1. **Consistency.** Do stems, curves, terminals and overshoot match across glyphs? Compare `qa_report` stems with the spec, and glyphs of the same group side by side.
2. **Rhythm.** In `nnonn`, `HHOHH` and a paragraph: do counters and spaces alternate evenly? Dark clumps and white holes are the signs.
3. **Colour.** Is the paragraph an even grey? A glyph that stands out darker or lighter shows in QA as `color` and in the proof's paragraph.
4. **Shape.** Are curves full and smooth (no flat spots, no kinks)? Do joins thin out? Are apertures consistent?
5. **Character.** Does the design fit the brief? Name the features that carry the character (terminals, aperture, width, contrast) and whether they are used consistently.
6. **Legibility.** Are similar glyphs distinct (`I l 1`, `O 0`, `rn` vs `m`, `a e o` at small sizes)?

## Writing a critique

Good:

> `e`: the crossbar looks darker than the stems. QA: bar 74 vs stem 88 is right, but the bar meets the bowl at full thickness. Make the bar `thin * 1.1` and move it to `xheight * 0.54`.

Not useful:

> The `e` looks a bit off.

- One problem per item, ordered by impact on text (colour and rhythm first, details last).
- Propose a change the tools can make: a spec value, a recipe parameter, a shared part, spacing.
- Say what stays: list the glyphs that already work so they can be locked.
- Do not fix during a critique unless asked; the user chooses what to change.
