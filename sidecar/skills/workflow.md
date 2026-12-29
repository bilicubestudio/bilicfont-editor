# Working in BilicFont Editor

How an AI designs fonts with BilicFont Editor's tools: work in stages, build glyphs from a Design Spec and recipes, and check every change with a proof and the QA report.

## The rules

1. **Recipes, not coordinates.** Glyphs come from the Design Spec and recipes (`designkit_*`). The engine draws clean outlines: extrema, direction, overlaps and rounding are handled for you. Use `glyph_setOutline` only for a small manual fix that no recipe can express, and say so.
2. **Look after every change.** After changing the spec or a recipe, call `render_proof` and `qa_report`. Never build the next group of glyphs before the current one looks right.
3. **Measure, then judge.** When you criticise a glyph, quote numbers from `qa_report` or `qa_measureGlyph` (stem 96 vs 88 expected; top 708 vs 700 + 12 overshoot).
4. **The user decides.** Show proofs at each stage gate and wait for approval. Lock approved glyphs with `designkit_lock` so later spec changes leave them alone.
5. **Everything is undoable.** Every tool that changes a font is one step in the app's undo history, and the user sees the change live in the editor window.

## Stages

| Stage | What you do | Gate |
|---|---|---|
| Brief | Restate use, mood, character set; pick an archetype | user agrees |
| Spec | `designkit_start`, then `designkit_setSpec`, judged on H O n o | proof of H O n o approved |
| Control glyphs | refine `H O n o v a e s g` | QA clean and user approves; then lock them |
| Lowercase | the rest of a-z, by construction group | QA clean and user approves; lock |
| Uppercase | A-Z, by construction group | QA clean and user approves; lock |
| Spacing | sidebearings from the control glyphs (`glyph_setSidebearings` on locked glyphs) | word proof |
| Review | critique of the whole set | user is satisfied |
| Kerning | classes and priority pairs | pair proof |
| Finish | `font_validate`, fixes, `font_export` | clean report |

The in-app AI designer runs Brief to Review with a gate after each stage, where the user sees before/after diffs and approves, asks for changes or discards the stage. Kerning and Finish are done in the editor or by an MCP client.

## Construction groups

Build in dependency order so changes propagate:

- `n` -> `h m r`, and `u` (n rotated 180 degrees)
- `o` -> `c e`, then `b` (stem + bowl) -> `d` (mirror), `p` -> `q` (mirror)
- `H` -> `I L E F T`; `O` -> `C G Q D`
- `v` -> `w y`; `V` -> `A W`; `x z k` share diagonals

A recipe that uses `{"part": "glyph", "name": "n"}` depends on `n`: rebuilding `n` rebuilds it.

## Useful calls

- `font_list` / resource `bilic://fonts`: ids of the open fonts. The user's window shows the same fonts.
- `designkit_get`: spec, derived variables (`stem`, `n_width`, `o_width`, ...), recipes and locks.
- `bilic://designkit/reference`: every part with its parameters and defaults.
- `designkit_setRecipe` validates and builds before it changes anything; read its error message and fix the recipe.
- `render_proof` with `strings` checks specific words or pairs; `glyphs` limits the glyph grid.
