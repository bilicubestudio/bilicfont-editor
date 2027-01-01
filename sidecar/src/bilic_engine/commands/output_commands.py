"""Output (M19.3): TrueType collections and proof sheets as PDF.

- Export collection: open fonts written as one .ttc file, optionally sharing the glyphs that are the same in all of
  them (FontForge's generateTtc with "merge").
- Proof PDF: every glyph in a chart or a waterfall of sizes (FontForge's print samples), or a text of your own at
  one or more sizes (drawn here from the outlines, see pdf_text: FontForge's text sample crashes most of the time).
  FontForge's printing can crash the process it runs in, so it never runs in the engine: a copy of the font is
  printed by a child process (`bilic-engine proof JOB`), tried again if it crashes.
  Print opens the PDF in the system's PDF viewer, where it is printed.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from typing import Any

from ..model import save_copy
from ..pdf_text import text_proof
from .quality_commands import captured_stderr
from .registry import EngineError, Param, command
from .session import Session

PAGES = {"a4": (595, 842), "letter": (612, 792), "a5": (420, 595), "legal": (612, 1008)}
KINDS = ("glyphs", "waterfall", "text")
WATERFALL = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72]
TRIES = 3
TIMEOUT = 180
MAX_TEXT = 5000
_WRITTEN: set[str] = set()  # proofs written by this engine: the only PDFs file.openPdf opens


# -- TrueType collection ---------------------------------------------------------------

@command(
    "font.exportTtc",
    "Export open fonts as one TrueType collection (.ttc). share keeps one copy of the glyphs that are the same in "
    "all of them (default true). The fonts' own export options are not applied",
    fontIds=Param(list), path=Param(str), share=Param(bool, False, "share identical glyphs, default true"),
)
def font_export_ttc(session: Session, fontIds: list, path: str, share: bool = True) -> dict[str, Any]:
    if not isinstance(fontIds, list) or len(fontIds) < 2 or len(set(fontIds)) != len(fontIds):
        raise EngineError("a collection needs two or more different open fonts", "invalid_params")
    if not path.lower().endswith(".ttc"):
        raise EngineError("a TrueType collection is saved as a .ttc file", "invalid_params")
    entries = [session.get(i) for i in fontIds]
    for e in entries:
        if e.font.is_cid:
            raise EngineError(f"{e.font.fontname} is CID-keyed: flatten it first", "cid_font")
        if not any(g.isWorthOutputting() for g in e.font.glyphs()):
            raise EngineError(f"{e.font.fontname} has no glyphs to export", "no_glyphs")
    names = [e.font.fontname for e in entries]
    if len(set(names)) != len(names):
        raise EngineError("two of the fonts have the same PostScript name: give each its own in Font Info",
                          "duplicate_names", {"names": names})
    first, *others = [e.font for e in entries]
    with captured_stderr() as log:
        try:
            first.generateTtc(path, tuple(others), ttcflags=("merge",) if share else (), layer="Fore")
        except (OSError, EnvironmentError) as exc:
            log.append(str(exc))
    if not os.path.isfile(path):
        raise EngineError("the collection could not be written: " + " ".join(log[:3]), "export_failed",
                          {"log": log})
    from fontTools.ttLib import TTCollection

    try:
        fonts = TTCollection(path).fonts
        glyphs = [int(f["maxp"].numGlyphs) for f in fonts]
    except Exception as exc:  # a file fontTools cannot read is of no use
        raise EngineError(f"the collection written could not be read back: {exc}", "export_failed") from exc
    if len(glyphs) != len(entries):
        raise EngineError(f"the collection holds {len(glyphs)} of {len(entries)} fonts", "export_failed")
    return {"path": path, "fonts": names, "glyphs": glyphs, "size": os.path.getsize(path),
            "warnings": [ln for ln in log if ln.strip()]}


# -- proof PDF ---------------------------------------------------------------------------

@command(
    "font.proofPdf",
    "Write a proof sheet PDF: kind 'glyphs' (every glyph in a chart at size points), 'waterfall' (the glyphs at many "
    "sizes) or 'text' (your text, kerned and wrapped, at size points or at each of sizes). page a4, letter, a5 or "
    "legal. Without path, a temporary file is written (for Print); the path is returned",
    fontId=Param(str), kind=Param(str), path=Param(str, False), size=Param(int, False, "points, default 24"),
    sizes=Param(list, False, "waterfall sizes in points"), text=Param(str, False), page=Param(str, False),
)
def font_proof_pdf(session: Session, fontId: str, kind: str, path: str | None = None, size: int | None = None,
                   sizes: list | None = None, text: str | None = None, page: str | None = None) -> dict[str, Any]:
    entry = session.get(fontId)
    font = entry.font
    if kind not in KINDS:
        raise EngineError("kind is glyphs, waterfall or text", "invalid_params")
    page = (page or "a4").lower()
    if page not in PAGES:
        raise EngineError("page is a4, letter, a5 or legal", "invalid_params")
    size = 24 if size is None else size
    if not isinstance(size, int) or not 4 <= size <= 200:
        raise EngineError("the size is 4 to 200 points", "invalid_params")
    if sizes is not None and (not sizes or len(sizes) > 30 or any(not isinstance(s, int) or isinstance(s, bool)
                                                                   or not 4 <= s <= 200 for s in sizes)):
        raise EngineError("waterfall sizes are up to 30 sizes of 4 to 200 points", "invalid_params")
    if kind == "text":
        if not text or not text.strip():
            raise EngineError("type the text to proof", "invalid_params")
        if len(text) > MAX_TEXT:
            raise EngineError(f"the text is at most {MAX_TEXT} characters", "invalid_params")
    if path is not None and not path.lower().endswith(".pdf"):
        raise EngineError("a proof is saved as a .pdf file", "invalid_params")
    if not any(g.isWorthOutputting() and (len(g.foreground) or g.references) for g in font.glyphs()):
        raise EngineError("the font has no glyphs with outlines to proof", "no_glyphs")

    if path is None:
        fd, path = tempfile.mkstemp(prefix="bilic-proof-", suffix=".pdf")
        os.close(fd)
    log: list[str] = []
    if kind == "text":
        from .spacing_commands import Kerner

        data = text_proof(font, Kerner(font).value, text, list(sizes or [size]), PAGES[page],
                          (font.cidfullname if font.is_cid else "") or font.fullname or font.familyname or "Untitled")
        with open(path, "wb") as fh:
            fh.write(data)
    else:
        with tempfile.TemporaryDirectory(prefix="bilic-proof-") as d:
            job = {"font": os.path.join(d, "font.sfd"), "kind": kind, "size": size, "sizes": sizes or WATERFALL,
                   "page": page, "out": path}
            save_copy(font, job["font"])
            job_path = os.path.join(d, "job.json")
            with open(job_path, "w", encoding="utf-8") as fh:
                json.dump(job, fh)
            log = _run_child(job_path, path)
    if not os.path.isfile(path) or os.path.getsize(path) == 0:
        raise EngineError("the proof could not be written: " + " ".join(log[-3:]), "proof_failed", {"log": log})
    with open(path, "rb") as fh:
        head = fh.read(5)
    if head != b"%PDF-":
        raise EngineError("the proof written is not a PDF", "proof_failed")
    _WRITTEN.add(os.path.normcase(os.path.abspath(path)))
    return {"path": path, "size": os.path.getsize(path)}


def _child_command(job_path: str) -> tuple[list[str], dict[str, str]]:
    env = dict(os.environ)
    if getattr(sys, "frozen", False):  # the packaged engine: its own exe runs the job
        return [sys.executable, "proof", job_path], env
    src = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    env["PYTHONPATH"] = src + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    return [sys.executable, "-m", "bilic_engine", "proof", job_path], env


def _run_child(job_path: str, out: str) -> list[str]:
    """Print the job in a child process, up to TRIES times; returns what went wrong, if it never worked."""
    args, env = _child_command(job_path)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # no console window flashes up on Windows
    log: list[str] = []
    for _ in range(TRIES):
        if os.path.exists(out):
            os.remove(out)
        try:
            done = subprocess.run(args, env=env, capture_output=True, text=True, encoding="utf-8",
                                  errors="replace", timeout=TIMEOUT, creationflags=flags)
        except subprocess.TimeoutExpired:
            log.append("the proof took too long")
            continue
        if done.returncode == 0 and os.path.isfile(out) and os.path.getsize(out) > 0:
            return []
        lines = [ln for ln in (done.stderr or "").splitlines() if ln.strip()]
        log.append(lines[-1] if lines else f"the proof process stopped (code {done.returncode})")
    return log


def run_proof_job(job_path: str) -> int:
    """`bilic-engine proof JOB`: print one proof in this process (a child of the engine)."""
    from ..ffloader import load_fontforge

    with open(job_path, encoding="utf-8") as fh:
        job = json.load(fh)
    ff = load_fontforge()
    font = ff.open(job["font"])
    width, height = PAGES[job["page"]]
    ff.printSetup("pdf-file", "", width, height)
    if job["kind"] == "glyphs":
        font.printSample("fontdisplay", int(job["size"]), "", job["out"])
    else:
        font.printSample("waterfall", tuple(int(s) for s in job["sizes"]), "", job["out"])
    return 0


@command(
    "file.openPdf",
    "Open a proof PDF that font.proofPdf wrote in the system's PDF viewer, for printing it",
    path=Param(str),
)
def file_open_pdf(session: Session, path: str) -> dict[str, Any]:
    if os.path.normcase(os.path.abspath(path)) not in _WRITTEN or not os.path.isfile(path):
        raise EngineError("only a proof written by font.proofPdf can be opened", "invalid_params")
    with open(path, "rb") as fh:
        if fh.read(5) != b"%PDF-":
            raise EngineError("the file is not a PDF", "invalid_params")
    try:
        if sys.platform == "win32":
            os.startfile(path)  # type: ignore[attr-defined]  # the default PDF viewer
        elif sys.platform == "darwin":
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
    except OSError as exc:
        raise EngineError(f"no PDF viewer could be opened: {exc}", "open_failed") from exc
    return {"opened": path}
