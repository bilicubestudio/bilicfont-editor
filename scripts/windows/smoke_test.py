"""Check that the headless FontForge Python module works.

Creates a font, draws one glyph, runs a few engine operations the app relies on,
validates and exports an OTF, then reopens it.

    python smoke_test.py <output.otf>
"""

import os
import sys

# Python 3.8+ on Windows ignores PATH when resolving an extension module's DLLs,
# so register libfontforge.dll's folder and the MSYS2 runtime folder explicitly.
if sys.platform == "win32":
    for dll_dir in os.environ.get("FONTFORGE_DLL_DIRS", "").split(";"):
        if dll_dir and os.path.isdir(dll_dir):
            os.add_dll_directory(dll_dir)

import fontforge  # noqa: E402


def main(out_path: str) -> int:
    print(f"fontforge {fontforge.version()} loaded from {fontforge.__file__}")
    if fontforge.hasUserInterface():
        print("FAIL: module was built with a user interface; expected headless")
        return 1

    font = fontforge.font()
    font.fontname = "BilicSmokeTest"
    font.familyname = "Bilic Smoke Test"
    font.em = 1000

    # Square "O" with an inner counter, drawn with the pen API.
    glyph = font.createChar(ord("O"), "O")
    pen = glyph.glyphPen()
    pen.moveTo((50, 0)); pen.lineTo((50, 700)); pen.lineTo((550, 700)); pen.lineTo((550, 0)); pen.closePath()
    pen.moveTo((150, 100)); pen.lineTo((450, 100)); pen.lineTo((450, 600)); pen.lineTo((150, 600)); pen.closePath()
    pen = None
    glyph.width = 600

    # Operations the designkit will depend on.
    glyph.correctDirection()
    glyph.removeOverlap()
    glyph.addExtrema()
    glyph.round()

    stroke = font.createChar(ord("l"), "l")
    pen = stroke.glyphPen()
    pen.moveTo((150, 0)); pen.lineTo((150, 700)); pen.endPath()
    pen = None
    stroke.stroke("circular", 80)
    stroke.removeOverlap()
    stroke.width = 300

    problems = glyph.validate(True)
    print(f"validate(O) flags: 0x{problems:x}")

    font.generate(out_path)
    reopened = fontforge.open(out_path)
    names = sorted(g for g in reopened)
    print(f"reopened {out_path}: glyphs={names}")
    reopened.close()

    if "O" not in names or "l" not in names:
        print("FAIL: exported font is missing glyphs")
        return 1
    print("OK: headless FontForge smoke test passed")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
