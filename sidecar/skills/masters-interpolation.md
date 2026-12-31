# Masters and interpolation

A family of masters (Light, Regular, Bold, ...) draws the extremes of a design space; every style in between, and a variable font, is interpolated from them. Interpolation only works when the masters are compatible: the same glyphs, the same contours in the same order, the same points (on- and off-curve) in the same order, starting at the same point and running the same way.

## Setting up

1. `family_create` makes the open font the first master, at the default of one or more axes (`wght` 100-900, `wdth` 50-200, `opsz`, `slnt`, or your own four-letter tag). The default master is the one every other master is compared with.
2. `family_addMaster` copies a master into a new `.sfd` at another place on the axes. Copying is the safe way to start: the outlines are compatible from the first moment, and you only move points to make the new master heavier, lighter, narrower.
3. Name masters and instances by their style (`Bold`, `SemiBold Condensed`) and place them on standard weight values (Thin 100 ... Regular 400 ... Bold 700 ... Black 900).

## Drawing a heavier or lighter master

- Move points, do not add or remove them. A Bold `n` has the same eight or twelve points as the Regular `n`, only farther apart. If a shape needs an extra point in one master, add it in every master.
- Keep stems, bowls and counters consistent: thicken stems outwards and into the counter evenly; counters shrink, overshoots and x-height usually stay; widths grow with weight (often 5-15% from Regular to Bold).
- Horizontal strokes thicken less than vertical ones (the optical rule holds at every weight), and joins (the arch of `n`, the crotch of `v`) get ink traps or thinning as weight grows.
- Kerning and widths belong to each master: tighter shapes in Bold often need less negative kerning.
- `family_copyGlyph` copies a glyph from one master to the others as a starting point (for a new glyph, or one that went out of step).

## Checking

- `family_checkCompatibility` lists, per master, glyphs that are missing or extra, different contour or point counts, contour order, start points, direction, components, anchors and kerning groups.
- `family_fixCompatibility` repairs what is safe without changing shapes: start points, direction and contour order, matched to the default master (one undo step per master). Different point structures are for the designer to fix.
- `family_preview` sets text at any location between the masters, with interpolated widths and kerning; glyphs that do not match are listed in `incompatible`. Look at the middle of each axis and at instances: a shape that kinks, swells or collapses between masters means points are paired with the wrong partner.

## Instances and variable fonts

- Named instances (`family_update` with `instances`) are styles between the masters, saved in the `.designspace`: Medium 500, SemiBold 600.
- `family_exportInstance` writes one instance as a static OTF, TTF or WOFF2; `family_exportVariable` writes the whole family as one variable TTF or WOFF2 (fvar, gvar, HVAR, STAT, kerning that varies). Glyphs that do not match every master are exported unchanged from the default master and listed, so fix compatibility first.
- `family_save` writes the masters and the `.designspace`; `family_open` opens a `.designspace` with its masters. In BilicFont's own AI designer, saving, opening and exporting are left to the user.
