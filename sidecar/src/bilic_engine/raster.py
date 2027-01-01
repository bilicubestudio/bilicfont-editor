"""Hinted rasterization through FreeType (M20.3), the library FontForge itself uses for its grid-fit view.

FreeType comes with the FontForge engine (libfreetype next to libfontforge), so it is reached through ctypes rather
than a Python package. A generated font file is loaded, set to a size in pixels per em, and each glyph is loaded with
its hints applied: the bitmap it turns into, the outline after grid fitting (in pixels), and its advance width rounded
by the hints against the unhinted one.

Only the public, stable parts of FreeType's structures are described here (FT_FaceRec up to `glyph`, FT_GlyphSlotRec
up to `outline`).
"""

from __future__ import annotations

import ctypes
import ctypes.util
import os
import sys
from ctypes import POINTER, Structure, byref, c_char_p, c_int, c_long, c_short, c_ubyte, c_uint, c_ushort, c_void_p
from typing import Any

FT_LOAD_NO_HINTING = 1 << 1
FT_LOAD_NO_BITMAP = 1 << 3
FT_LOAD_NO_AUTOHINT = 1 << 15
FT_LOAD_TARGET_MONO = 2 << 16
FT_RENDER_MODE_NORMAL = 0
FT_RENDER_MODE_MONO = 2
FT_PIXEL_MODE_MONO = 1
FT_PIXEL_MODE_GRAY = 2

MODES = ("mono", "gray", "none")  # full hinting in black and white, light (vertical) hinting in grey, no hinting


class FT_Generic(Structure):
    _fields_ = [("data", c_void_p), ("finalizer", c_void_p)]


class FT_BBox(Structure):
    _fields_ = [("xMin", c_long), ("yMin", c_long), ("xMax", c_long), ("yMax", c_long)]


class FT_Vector(Structure):
    _fields_ = [("x", c_long), ("y", c_long)]


class FT_Glyph_Metrics(Structure):
    _fields_ = [(n, c_long) for n in ("width", "height", "horiBearingX", "horiBearingY", "horiAdvance",
                                       "vertBearingX", "vertBearingY", "vertAdvance")]


class FT_Bitmap(Structure):
    _fields_ = [("rows", c_uint), ("width", c_uint), ("pitch", c_int), ("buffer", POINTER(c_ubyte)),
                ("num_grays", c_ushort), ("pixel_mode", c_ubyte), ("palette_mode", c_ubyte), ("palette", c_void_p)]


class FT_Outline(Structure):
    _fields_ = [("n_contours", c_short), ("n_points", c_short), ("points", POINTER(FT_Vector)),
                ("tags", POINTER(c_ubyte)), ("contours", POINTER(c_short)), ("flags", c_int)]


class FT_GlyphSlotRec(Structure):
    _fields_ = [("library", c_void_p), ("face", c_void_p), ("next", c_void_p), ("glyph_index", c_uint),
                ("generic", FT_Generic), ("metrics", FT_Glyph_Metrics), ("linearHoriAdvance", c_long),
                ("linearVertAdvance", c_long), ("advance", FT_Vector), ("format", c_uint), ("bitmap", FT_Bitmap),
                ("bitmap_left", c_int), ("bitmap_top", c_int), ("outline", FT_Outline)]


class FT_FaceRec(Structure):
    _fields_ = [("num_faces", c_long), ("face_index", c_long), ("face_flags", c_long), ("style_flags", c_long),
                ("num_glyphs", c_long), ("family_name", c_char_p), ("style_name", c_char_p),
                ("num_fixed_sizes", c_int), ("available_sizes", c_void_p), ("num_charmaps", c_int),
                ("charmaps", c_void_p), ("generic", FT_Generic), ("bbox", FT_BBox), ("units_per_EM", c_ushort),
                ("ascender", c_short), ("descender", c_short), ("height", c_short),
                ("max_advance_width", c_short), ("max_advance_height", c_short),
                ("underline_position", c_short), ("underline_thickness", c_short),
                ("glyph", POINTER(FT_GlyphSlotRec))]


_lib = None


def _load() -> Any:
    global _lib
    if _lib is not None:
        return _lib
    names = ["libfreetype-6.dll", "freetype.dll"] if sys.platform == "win32" else \
        ["libfreetype.6.dylib", "libfreetype.dylib"] if sys.platform == "darwin" else ["libfreetype.so.6"]
    found = ctypes.util.find_library("freetype")
    if found:
        names.append(found)
    errors = []
    for name in names:
        try:
            lib = ctypes.CDLL(name)
            break
        except OSError as exc:
            errors.append(f"{name}: {exc}")
    else:
        raise OSError("FreeType was not found next to the engine (" + "; ".join(errors) + ")")
    lib.FT_Init_FreeType.argtypes = [POINTER(c_void_p)]
    lib.FT_New_Face.argtypes = [c_void_p, c_char_p, c_long, POINTER(POINTER(FT_FaceRec))]
    lib.FT_Set_Pixel_Sizes.argtypes = [POINTER(FT_FaceRec), c_uint, c_uint]
    lib.FT_Load_Glyph.argtypes = [POINTER(FT_FaceRec), c_uint, c_int]
    lib.FT_Render_Glyph.argtypes = [POINTER(FT_GlyphSlotRec), c_int]
    lib.FT_Get_Name_Index.argtypes = [POINTER(FT_FaceRec), c_char_p]
    lib.FT_Get_Name_Index.restype = c_uint
    lib.FT_Done_Face.argtypes = [POINTER(FT_FaceRec)]
    lib.FT_Done_FreeType.argtypes = [c_void_p]
    lib.FT_Property_Set.argtypes = [c_void_p, c_char_p, c_char_p, c_void_p]
    _lib = lib
    return lib


def available() -> bool:
    try:
        _load()
        return True
    except OSError:
        return False


class Face:
    """A font file opened in FreeType; `render(name, ppem, mode)` grid-fits and rasterizes one glyph."""

    def __init__(self, path: str, interpreter: int = 35) -> None:
        lib = _load()
        self.lib = lib
        self.library = c_void_p()
        if lib.FT_Init_FreeType(byref(self.library)):
            raise OSError("FreeType could not start")
        # Interpreter 35 runs TrueType instructions in both directions, as Windows black-and-white rendering does and
        # FontForge's grid-fit view shows; FreeType's default (40) ignores most horizontal hints.
        version = c_uint(interpreter)
        lib.FT_Property_Set(self.library, b"truetype", b"interpreter-version", byref(version))
        self.face = POINTER(FT_FaceRec)()
        err = lib.FT_New_Face(self.library, os.fsencode(path), 0, byref(self.face))
        if err:
            lib.FT_Done_FreeType(self.library)
            raise OSError(f"FreeType could not read the font (error {err})")
        self.upem = self.face.contents.units_per_EM

    def close(self) -> None:
        if self.face:
            self.lib.FT_Done_Face(self.face)
            self.face = None
        if self.library:
            self.lib.FT_Done_FreeType(self.library)
            self.library = None

    def __enter__(self) -> "Face":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def index(self, name: str) -> int:
        return int(self.lib.FT_Get_Name_Index(self.face, name.encode("utf-8")))

    def render(self, index: int, ppem: int, mode: str = "mono") -> dict[str, Any]:
        lib = self.lib
        if lib.FT_Set_Pixel_Sizes(self.face, 0, ppem):
            raise OSError(f"FreeType could not set {ppem} pixels per em")
        flags = FT_LOAD_NO_BITMAP | FT_LOAD_NO_AUTOHINT
        if mode == "mono":
            flags |= FT_LOAD_TARGET_MONO
        elif mode == "none":
            flags |= FT_LOAD_NO_HINTING
        if lib.FT_Load_Glyph(self.face, index, flags):
            raise OSError("FreeType could not load the glyph")
        slot = self.face.contents.glyph.contents
        outline = _outline(slot.outline)
        advance = slot.advance.x / 64
        linear = slot.linearHoriAdvance / 65536
        if lib.FT_Render_Glyph(self.face.contents.glyph, FT_RENDER_MODE_MONO if mode == "mono" else FT_RENDER_MODE_NORMAL):
            raise OSError("FreeType could not render the glyph")
        slot = self.face.contents.glyph.contents
        return {
            "ppem": ppem, "mode": mode,
            "advance": advance,  # in pixels, as rounded by the hints
            "linearAdvance": round(linear, 3),  # unhinted, in pixels
            "bitmap": _bitmap(slot.bitmap, slot.bitmap_left, slot.bitmap_top),
            "outline": outline,
        }


def _bitmap(bm: FT_Bitmap, left: int, top: int) -> dict[str, Any]:
    """Rows of the bitmap top down, each a string of hex bytes (00 blank to ff fully covered)."""
    rows = []
    for r in range(bm.rows):
        base = r * bm.pitch if bm.pitch >= 0 else (bm.rows - 1 - r) * -bm.pitch
        if bm.pixel_mode == FT_PIXEL_MODE_MONO:
            row = bytes(255 if bm.buffer[base + (c >> 3)] & (0x80 >> (c & 7)) else 0 for c in range(bm.width))
        else:
            row = bytes(bm.buffer[base + c] for c in range(bm.width))
        rows.append(row.hex())
    return {"left": left, "top": top, "width": bm.width, "rows": rows}


def _outline(o: FT_Outline) -> list[dict[str, Any]]:
    """The grid-fitted outline in pixels: each contour's points as [x, y, kind], kind 1 on the curve, 0 a quadratic
    (TrueType) control point, 2 a cubic (PostScript) one."""
    out = []
    start = 0
    for c in range(o.n_contours):
        end = o.contours[c] & 0xFFFF
        pts = [[o.points[i].x / 64, o.points[i].y / 64, 1 if o.tags[i] & 1 else (2 if o.tags[i] & 2 else 0)]
               for i in range(start, end + 1)]
        out.append({"points": pts})
        start = end + 1
    return out
