# bilic-engine (sidecar)

Python service on top of the headless FontForge module. The app starts it as `python -m bilic_engine serve` and talks JSON-RPC 2.0 over stdin/stdout. MCP and the AI agents come later and will call the same commands.

## Layout

```
src/bilic_engine/
  ffloader.py              finds and imports the headless FontForge build
  model.py                 font/glyph -> JSON, SVG outlines for the overview
  commands/registry.py     command registry: name, parameter spec, validation, schema
  commands/session.py      open fonts + event bus (single source of truth)
  commands/font_commands.py engine.*, font.* (open, save, export, ...)
  commands/glyph_commands.py glyph.*, font.layers, font.addGlyphs, undo/redo
  rpc.py                   JSON-RPC stdio server
  cli.py                   `dump` and `serve`
```

## Commands

| Command | Params | Notes |
|---|---|---|
| `engine.info` | | engine + FontForge version, command names |
| `engine.commands` | | every command with a JSON Schema for its params |
| `font.new` | `familyName?`, `unitsPerEm?` | |
| `font.open` | `path` | `.sfd .otf .ttf .woff .woff2 .ufo …` |
| `font.list` | | open fonts |
| `font.info` | `fontId` | names, metrics, glyph order, dirty flag |
| `font.setInfo` | `fontId`, `familyName?` `fontName?` `fullName?` `weight?` | marks the font dirty |
| `font.glyphs` | `fontId`, `outlines?` | overview data with `svgPath` per glyph (components resolved) |
| `glyph.get` | `fontId`, `name`, `layer?` | full glyph JSON (see below), plus `otherLayers`, `componentContours`, `history` |
| `font.save` | `fontId`, `path?` | writes `.sfd`; without `path` saves to the current `.sfd` |
| `font.export` | `fontId`, `path`, `autohint?`, `round?` | `.otf .ttf .woff .woff2 .ufo .svg` by extension; `autohint` adds PS hints (and TT instructions for TrueType) |
| `font.close` | `fontId`, `force?` | refuses unsaved changes unless `force` |
| `font.layers` | `fontId` | layer names with background/quadratic flags |
| `glyph.setOutline` | `fontId`, `name`, `contours`, `layer?`, `width?`, `label?` | replaces a layer's contours; cubic input is converted for quadratic layers, mixed contours are raised to cubic first |
| `glyph.setWidth` | `fontId`, `name`, `width` | advance width |
| `font.addGlyphs` | `fontId`, `unicodes` | adds empty glyphs, skips existing code points |
| `font.undo` / `font.redo` | `fontId` | one history per font, shared by every caller |
| `font.setMetrics` | `fontId`, `unitsPerEm?`, `ascent?`, `descent?`, `xHeight?`, `capHeight?`, `italicAngle?`, `lineGap?` | undoable; a new em scales every glyph |
| `glyph.setSidebearings` | `fontId`, `name`, `left?`, `right?` | moves the outline or changes the width |
| `font.kerning` | `fontId`, `glyph?`, `limit?` | pair kerning plus a summary of class subtables |
| `kerning.set` | `fontId`, `left`, `right`, `value` | writes a pair (overrides class kerning); `0` removes it |
| `font.preview` | `fontId`, `text`, `kerning?` | layout with advances and kerning (no GSUB shaping yet); `/name` inserts a glyph |
| `font.features` / `font.featureCode` | `fontId` | lookups, and the features as `.fea` code |
| `font.setFeatureCode` | `fontId`, `code`, `mode?` | `replace` (default) rebuilds every lookup, `merge` adds; errors → `invalid_feature_code` |
| `font.validate` | `fontId` | glyph problems (FontForge validation) and font-level warnings |
| `glyph.fix` | `fontId`, `names`, `operations` | `removeOverlap`, `correctDirection`, `addExtrema`, `round`, `simplify`; one undo step |
| `font.history` | `fontId` | `canUndo`, `canRedo` and labels |

Events (JSON-RPC notifications with method `event`): `engine.ready`, `font.opened`, `font.changed` (with `glyphs` when outlines changed), `font.saved`, `font.exported`, `font.closed`. Engine errors use code `-32000` with the reason in `error.data.code` (`not_found`, `unsaved_changes`, `needs_path`, `unknown_glyph`, `unknown_layer`, `invalid_outline`, `nothing_to_undo`, …).

FontForge 20251009 quirks the engine works around: `font.layers[name]` info objects and `font.xHeight` corrupt the font object in headless builds, so layer flags and vertical metrics are derived without them; assigning a cubic layer to a quadratic glyph layer crashes, so contours are converted one by one first. `mergeFeature` reports parse errors only on stderr, so the engine captures fd 2 around it. The `no-hints` generate flag writes fonts FontForge cannot read back, so it is not offered.

## Requirements

- Headless FontForge built with [`scripts/windows/build-fontforge.ps1`](../scripts/windows/README.md)
- The MSYS2 Python the module was built for: `C:\msys64\ucrt64\bin\python.exe`
- pytest for the tests: `pacman -S mingw-w64-ucrt-x86_64-python-pytest` (installed by the build script)

`bilic_engine.ffloader` finds the module in `build/install-*/lib/python*/site-packages` and registers the DLL folders, so no environment setup is needed. Override with `FONTFORGE_PYTHONPATH` and `FONTFORGE_DLL_DIRS` if FontForge lives elsewhere.

## Usage

From the `sidecar` folder:

```powershell
$env:PYTHONPATH = 'src'
C:\msys64\ucrt64\bin\python.exe -m bilic_engine dump path\to\font.otf --glyph A --glyph a
C:\msys64\ucrt64\bin\python.exe -m bilic_engine dump path\to\font.sfd --all-glyphs
```

Exit codes: `0` ok, `1` font could not be opened or FontForge not found, `2` some requested glyphs are missing (listed in `missingGlyphs`).

## Tests

```powershell
C:\msys64\ucrt64\bin\python.exe -m pytest
```

The tests build a small font with the FontForge API at run time (no binary fonts in the repo) and check lines, cubic and quadratic curves, anchors, components, empty glyphs, TTF export and the CLI.

## JSON format

```json
{
  "font": {"schemaVersion": 1, "fontName": "...", "unitsPerEm": 1000, "ascent": 800, "descent": 200,
           "isQuadratic": false, "glyphCount": 4, "glyphOrder": ["H", "o", "..."]},
  "glyphs": {
    "o": {
      "name": "o", "unicode": 111, "width": 560,
      "leftSideBearing": 50, "rightSideBearing": 50, "bbox": [50, -10, 510, 530],
      "contours": [{"closed": true, "points": [
        {"x": 280, "y": -10, "type": "curve", "smooth": true},
        {"x": 153, "y": -10},
        {"x": 50, "y": 111}
      ]}],
      "components": [{"glyph": "H", "transform": [0.8, 0, 0, 0.8, 0, 0]}],
      "anchors": [{"name": "top", "type": "base", "x": 280, "y": 560}]
    }
  }
}
```

Point types follow the UFO convention: off-curve points have no `type`; on-curve points are `move`, `line`, `curve` (cubic) or `qcurve` (quadratic). `smooth` is computed from geometry: a point is smooth when it touches a curve and its incoming and outgoing directions are collinear.
