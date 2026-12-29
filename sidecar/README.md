# bilic-engine (sidecar)

Python service on top of the headless FontForge module. In M0 it can open a font and print the font summary and glyphs as JSON. RPC, MCP and the AI agents come later.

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
