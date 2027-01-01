"""A text proof as PDF, drawn from the font's outlines: your text at one or more sizes, kerned and wrapped.

FontForge's own text sample crashes most of the time in the headless build, so the text proof is written here: each
glyph used is a PDF form (its outline, in font units, filled with the nonzero rule as fonts are), placed on the page
with a scale; characters the font lacks show as light boxes and are listed at the end. Labels use Helvetica, which
every PDF reader has, so nothing is embedded but the glyph outlines.
"""

from __future__ import annotations

import datetime
from typing import Callable

from .designkit.proof import _Layout

MARGIN = 50.0
LABEL = 8.0


def _num(v: float) -> str:
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _pdf_text(s: str) -> str:
    """A PDF literal string in WinAnsi: characters outside Latin-1 are written as U+XXXX."""
    out = []
    for ch in s:
        if ord(ch) > 0xFF:
            out.append(f"U+{ord(ch):04X}")
        elif ch in "\\()":
            out.append("\\" + ch)
        elif ch.isprintable():
            out.append(ch)
    return "(" + "".join(out) + ")"


def _path(shape) -> str:
    ops = []
    for contour in shape:
        for op in contour:
            if op[0] == "M":
                ops.append(f"{_num(op[1])} {_num(op[2])} m")
            elif op[0] == "L":
                ops.append(f"{_num(op[1])} {_num(op[2])} l")
            else:
                ops.append(" ".join(_num(v) for v in op[1:]) + " c")
        ops.append("h")
    return "\n".join(ops) + ("\nf" if ops else "")


class _Pdf:
    def __init__(self) -> None:
        self.objects: list[bytes] = []

    def add(self, body: bytes) -> int:
        self.objects.append(body)
        return len(self.objects)

    def stream(self, head: str, data: str) -> int:
        raw = data.encode("latin-1")
        return self.add(f"<< {head} /Length {len(raw)} >>\nstream\n".encode("latin-1") + raw + b"\nendstream")

    def bytes(self, root: int) -> bytes:
        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = []
        for i, body in enumerate(self.objects, 1):
            offsets.append(len(out))
            out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
        xref = len(out)
        out += f"xref\n0 {len(self.objects) + 1}\n0000000000 65535 f \n".encode()
        for off in offsets:
            out += f"{off:010d} 00000 n \n".encode()
        out += f"trailer\n<< /Size {len(self.objects) + 1} /Root {root} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
        return bytes(out)


def text_proof(font, kern: Callable[[str, str], int], text: str, sizes: list[int], page: tuple[int, int],
               title: str) -> bytes:
    """The PDF: a title, then for each size a label and the text wrapped to the page, pages added as needed."""
    lay = _Layout(font, kern)
    em = float(font.em)
    asc, desc = float(font.ascent), float(font.descent)
    width, height = page
    inner = width - 2 * MARGIN

    pdf = _Pdf()
    pages_id = pdf.add(b"")  # filled in at the end
    helv = pdf.add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    forms: dict[str, int] = {}
    page_ids: list[int] = []
    stream: list[str] = []
    used: set[str] = set()
    y = height - MARGIN

    def form(name: str) -> str:
        if name not in forms:
            shape = lay.shape(name)
            xs = [v for c in shape for op in c for v in op[1::2]] or [0.0]
            ys = [v for c in shape for op in c for v in op[2::2]] or [0.0]
            bbox = f"[{_num(min(xs) - 1)} {_num(min(ys) - 1)} {_num(max(xs) + 1)} {_num(max(ys) + 1)}]"
            forms[name] = pdf.stream(f"/Type /XObject /Subtype /Form /BBox {bbox}", _path(shape))
        used.add(name)
        return f"/G{forms[name]}"

    def label(x: float, y0: float, s: str, size: float = LABEL, gray: float = 0.45) -> None:
        stream.append(f"BT {_num(gray)} g /F1 {_num(size)} Tf {_num(x)} {_num(y0)} Td {_pdf_text(s)} Tj ET")

    def new_page() -> None:
        nonlocal y, stream
        if stream:
            finish_page()
        stream = []
        y = height - MARGIN

    def finish_page() -> None:
        content = pdf.stream("", "\n".join(stream))
        xobjects = " ".join(f"/G{forms[n]} {forms[n]} 0 R" for n in sorted(used))
        page_ids.append(pdf.add(
            f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {width} {height}] /Contents {content} 0 R "
            f"/Resources << /Font << /F1 {helv} 0 R >> /XObject << {xobjects} >> >> >>".encode("latin-1")))
        used.clear()

    def room(needed: float) -> None:
        if y - needed < MARGIN:
            new_page()

    def draw_line(items, k: float, baseline: float) -> None:
        for name, x, adv in items:
            if name is None:  # a character the font lacks: a light box
                stream.append(f"0.8 G 0.5 w {_num(MARGIN + x * k)} {_num(baseline - desc * k)} "
                              f"{_num(adv * k * 0.9)} {_num((asc + desc) * k)} re S")
                continue
            if lay.shape(name):
                stream.append(f"q 0 g {k:.6g} 0 0 {k:.6g} {_num(MARGIN + x * k)} {_num(baseline)} cm "
                              f"{form(name)} Do Q")

    def wrap(paragraph: str, k: float) -> list[str]:
        if not paragraph.strip():
            return [""]
        lines, line = [], ""
        for word in paragraph.split(" "):
            trial = word if not line else f"{line} {word}"
            items = lay.line(trial)
            fits = not items or (items[-1][1] + items[-1][2]) * k <= inner
            if not line or fits:
                line = trial
                continue
            lines.append(line)
            line = word
        lines.append(line)
        out = []
        for ln in lines:  # a word wider than the page is broken between letters
            while ln:
                items = lay.line(ln)
                cut = next((i for i, (_, x, adv) in enumerate(items) if (x + adv) * k > inner and i > 0), None)
                if cut is None:
                    out.append(ln)
                    break
                out.append(ln[:cut])
                ln = ln[cut:]
        return out

    label(MARGIN, y - 14, title, 14, 0)
    label(MARGIN, y - 28, f"Text proof, {datetime.date.today().isoformat()}", LABEL)
    y -= 48
    paragraphs = text.replace("\r\n", "\n").split("\n")
    for size in sizes:
        k = size / em
        lh = max((asc + desc) * k * 1.2, size * 1.2)
        room(LABEL + 6 + lh)
        label(MARGIN, y - LABEL, f"{size} pt")
        y -= LABEL + 6
        for para in paragraphs:
            for ln in wrap(para, k):
                room(lh)
                draw_line(lay.line(ln), k, y - asc * k * 1.1)
                y -= lh
        y -= 18
    if lay.missing:
        chars = "".join(sorted(lay.missing))
        room(LABEL * 2)
        label(MARGIN, y - LABEL, "Not in the font (light boxes): " + " ".join(chars))
    finish_page()

    kids = " ".join(f"{p} 0 R" for p in page_ids)
    pdf.objects[pages_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
    root = pdf.add(f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode())
    return pdf.bytes(root)
