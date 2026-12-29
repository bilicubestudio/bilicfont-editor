"""A small anti-aliased rasterizer and PNG writer in pure Python (no numpy or Pillow needed).

Polygons are filled with the nonzero winding rule, four sub-scanlines per pixel
row and exact horizontal coverage at span ends. Rows are combined with C-level
builtins (itertools.accumulate, map), which keeps a full proof sheet well under
a second.
"""

from __future__ import annotations

import struct
import zlib
from itertools import accumulate, repeat
from operator import add
from typing import Iterable, Sequence

SUB = 4                 # sub-scanlines per pixel row
UNIT = 256 // SUB       # coverage per sub-scanline (4 x 64 = 256, clamped to 255)


def flatten_contour(contour: Sequence[tuple], steps: int = 10) -> list[tuple[float, float]]:
    """Points of a designkit contour (M/L/C segments) with curves split into lines."""
    pts: list[tuple[float, float]] = []
    x, y = contour[0][1], contour[0][2]
    pts.append((x, y))
    for seg in contour[1:]:
        if seg[0] == "L":
            x, y = seg[1], seg[2]
            pts.append((x, y))
        else:
            x0, y0 = x, y
            x1, y1, x2, y2, x3, y3 = seg[1:]
            for i in range(1, steps + 1):
                t = i / steps
                mt = 1 - t
                a, b, c, d = mt * mt * mt, 3 * mt * mt * t, 3 * mt * t * t, t * t * t
                pts.append((a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3))
            x, y = x3, y3
    return pts


class Canvas:
    """Grayscale image, white background; drawing darkens."""

    def __init__(self, width: int, height: int):
        self.w, self.h = int(width), int(height)
        self.rows = [bytearray(b"\xff" * self.w) for _ in range(self.h)]

    def fill(self, polygons: Iterable[Sequence[tuple[float, float]]], gray: int = 0) -> None:
        """Fill polygons given in pixel coordinates (y down)."""
        edges: list[tuple[float, float, float, float, int]] = []
        for poly in polygons:
            n = len(poly)
            for i in range(n):
                (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % n]
                if y0 == y1:
                    continue
                d = 1
                if y0 > y1:
                    x0, y0, x1, y1, d = x1, y1, x0, y0, -1
                edges.append((y0, y1, x0, (x1 - x0) / (y1 - y0), d))
        if not edges:
            return
        ymin = max(0, int(min(e[0] for e in edges)))
        ymax = min(self.h, int(max(e[1] for e in edges)) + 1)
        edges.sort(key=lambda e: e[0])
        w = self.w
        scale = (255 - gray) / 255
        active: list[tuple[float, float, float, float, int]] = []
        k = 0
        for row in range(ymin, ymax):
            while k < len(edges) and edges[k][0] < row + 1:
                active.append(edges[k])
                k += 1
            active = [e for e in active if e[1] > row]
            if not active:
                continue
            diff = [0.0] * (w + 1)
            cov = [0.0] * w
            touched = False
            for s in range(SUB):
                sy = row + (s + 0.5) / SUB
                xs = sorted((e[2] + (sy - e[0]) * e[3], e[4]) for e in active if e[0] <= sy < e[1])
                wind = 0
                start = 0.0
                for x, d in xs:
                    was = wind
                    wind += d
                    if was == 0 and wind != 0:
                        start = x
                    elif was != 0 and wind == 0:
                        xa, xb = max(0.0, start), min(float(w), x)
                        if xb <= xa:
                            continue
                        touched = True
                        ia, ib = int(xa), int(xb)
                        if ia == ib:
                            cov[min(ia, w - 1)] += (xb - xa) * UNIT
                        else:
                            cov[ia] += (ia + 1 - xa) * UNIT
                            diff[ia + 1] += UNIT
                            diff[ib] -= UNIT
                            if ib < w:
                                cov[ib] += (xb - ib) * UNIT
            if not touched:
                continue
            full = map(add, accumulate(diff[:w]), cov)
            ink = bytes(255 - min(255, int(v * scale)) for v in full) if gray else \
                bytes(map(_INVERT.__getitem__, map(min, map(int, full), repeat(255))))
            r = self.rows[row]
            r[:] = bytes(map(min, r, ink))

    def hline(self, y: float, x0: float, x1: float, gray: int) -> None:
        yi = int(round(y))
        if not 0 <= yi < self.h:
            return
        a, b = max(0, int(x0)), min(self.w, int(x1))
        if b > a:
            r = self.rows[yi]
            r[a:b] = bytes(map(min, r[a:b], repeat(gray, b - a)))

    def rect_outline(self, x0: float, y0: float, x1: float, y1: float, gray: int) -> None:
        self.hline(y0, x0, x1, gray)
        self.hline(y1, x0, x1, gray)
        for y in range(max(0, int(y0)), min(self.h, int(y1) + 1)):
            for x in (int(x0), int(x1)):
                if 0 <= x < self.w:
                    self.rows[y][x] = min(self.rows[y][x], gray)

    def png(self) -> bytes:
        raw = b"".join(b"\x00" + bytes(r) for r in self.rows)
        def chunk(tag: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", self.w, self.h, 8, 0, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


_INVERT = bytes(255 - i for i in range(256))
