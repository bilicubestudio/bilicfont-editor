# Colour fonts

How to make colour glyphs in BilicFont Editor: palettes, colour layers and gradients, how they are exported, and what makes a colour font work in use.

## How colour is built

- A **palette** is a list of colours (`#RRGGBB` or `#RRGGBBAA`). A font can have several palettes (a dark-background set, a seasonal set); they all list the same number of colours, and colour index 2 means "the third colour" in whichever palette the user picks.
- A **colour glyph** is a stack of **layers**, bottom to top. Each layer is a glyph of its own (`A.color0`, `A.color1`, ...) painted with one palette colour, or with `null`: the text colour, whatever colour the user types in.
- The glyph itself (`A`) keeps its plain outline. It is the **fallback**: apps without colour support show it, and so does the text when colour is turned off. Never leave it empty or let it drift from the colour design.
- A layer can be painted with a **gradient** instead of a flat colour: linear (start and end points) or radial (centre and radius), with 2 to 16 stops, each a palette colour (or `null`) at an offset from 0 to 1.

## The calls

| Call | What it does |
|---|---|
| `color_info` | Palettes, and every colour glyph's layers with their colours and gradients. Read it first. |
| `color_setPalettes` | Replace all palettes at once (keep them the same length). A colour a layer uses cannot be left out. |
| `color_addLayer` | Add a layer on top of a glyph's stack: a new layer glyph, empty or with a copy of the glyph's outline (`copyOutline`), painted with `color`. The first layer of a font with no palette starts one with black. |
| `glyph_setOutline` and the other glyph tools | Draw the layer's shape: a layer is a glyph, so every outline tool works on `A.color0`. |
| `color_setLayerColor` | Repaint a layer with another colour index, or `null` for the text colour. |
| `color_setLayerPaint` | Give a layer a gradient: `{type: "linear"}` or `{type: "radial"}` alone runs one across the layer's outline from its colour to the next; or give the points and stops. `null` goes back to the flat colour. |
| `color_moveLayer`, `color_removeLayer` | Reorder the stack (0 is the bottom), or take a layer off (its glyph is deleted unless `keepGlyph`). |
| `color_removeColor` | Take a colour out of every palette; layers on later colours keep their colour. |
| `font_export` | `colorFormat`: `auto` (COLR version 1 when a layer has a gradient, else version 0), `colr1`, `colr0`, or `none`; `svgGlyphs: true` adds SVG-in-OpenType glyphs too. |

Every call is one undo step, and the user sees the colours live in the editor and the glyph grid.

## A typical colour glyph

1. Design the plain glyph first: it is the fallback and usually the base layer's shape.
2. `color_setPalettes` with the colours the brief asks for, fewest first (see below).
3. `color_addLayer` with `copyOutline: true` for the base layer (the body), then more layers for the parts that take another colour: a shadow offset down and right, an inline cut inside the stems, a highlight on the upper-left of curves.
4. Draw each extra layer with the glyph tools on its layer glyph. Shapes may overlap: upper layers cover lower ones.
5. `color_info` to check the stack and colours; `render_proof` shows the outlines only, in black, so judge colour from the layer list and ask the user to look at the editor.

## What makes it work

- **Few colours.** Two to four colours per palette are easier to keep consistent and to restyle. Reuse indices: every shadow on colour 2, every highlight on colour 3.
- **Contrast.** Each colour against its neighbours and against the likely background: aim for a clear lightness difference, not just a hue difference, so the design survives on a grey screen and for readers with colour-vision differences. Offer a second palette for dark backgrounds when the brief mentions them.
- **The text colour.** Paint the main body with `null` when the user should be able to colour the text; then the extra layers are details on top of whatever colour they choose.
- **Keep the fallback honest.** The plain glyph should read as the same letter, at the same weight and width, as the colour version.
- **Same metrics.** Layers share the glyph's advance width. Keep them inside the glyph's bounds unless the design means to reach out (a long shadow), and check the spacing with the fallback.
- **Consistent stacks.** The same kind of layer sits at the same place in every glyph's stack (body, then shadow, then highlight), so a later change can be made the same way across the font.

## Gradients and formats

- Gradients need **COLR version 1** (current browsers, recent operating systems). COLR version 0 is older and wider supported but only takes flat colours: exporting a gradient there flattens it to its first stop's colour, with a warning.
- **SVG glyphs** (`svgGlyphs`) help apps that read SVG-in-OpenType but not COLR version 1; they take the first palette only.
- Stick to `auto` unless the user names a target. When gradients are only decoration, a flat-colour design exported as COLR version 0 reaches the most apps.
