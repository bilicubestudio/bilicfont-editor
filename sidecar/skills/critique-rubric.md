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

## Severity

- **high**: breaks the family or the text: wrong weight or height by more than 5 %, missing overshoot, a QA error, a glyph that reads as another letter, a clear dark or light spot in the paragraph.
- **medium**: visible in words at text size: uneven rhythm, an aperture that differs from its group, a join that clots, a curve with a flat spot.
- **low**: refinement: small proportion changes, details only visible large.

A stage passes when nothing high or medium is left. QA `info` items (colour, thin) are hints: check them in the proof before calling them problems.

## Structured verdict

The in-app critic answers with one JSON object so the lead designer can act on it:

```json
{"verdict": "revise", "score": 97.4,
 "issues": [{"glyph": "s", "severity": "high", "problem": "spine as heavy as the curves (QA thin 88 vs 70)",
             "fix": "spine thickness thin * 0.95"}],
 "praise": "n o H O share weight and overshoot well"}
```
