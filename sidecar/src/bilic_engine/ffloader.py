"""Locate and import the headless FontForge Python module.

Lookup order for the module folder (the one holding fontforge.pyd / fontforge.so):
1. FONTFORGE_PYTHONPATH environment variable
2. <repo>/build/install-*/lib/python*/site-packages  (output of scripts/windows/build-fontforge.ps1)
3. whatever is already importable

On Windows, Python ignores PATH when loading an extension's DLLs, so the folders
holding libfontforge.dll and the MSYS2 runtime are registered with
os.add_dll_directory. Extra folders can be given in FONTFORGE_DLL_DIRS (';'-separated).
"""

from __future__ import annotations

import atexit
import glob
import importlib
import os
import shutil
import sys
import tempfile
from pathlib import Path
from types import ModuleType

REPO_ROOT = Path(__file__).resolve().parents[3]

_fontforge: ModuleType | None = None
_dll_handles: list = []  # keep add_dll_directory handles alive


def _candidate_site_dirs() -> list[Path]:
    env = os.environ.get("FONTFORGE_PYTHONPATH")
    if env:
        return [Path(p) for p in env.split(os.pathsep) if p]
    pattern = str(REPO_ROOT / "build" / "install-*" / "lib" / "python*" / "site-packages")
    found = [Path(p) for p in sorted(glob.glob(pattern))]
    major_minor = f"python{sys.version_info.major}.{sys.version_info.minor}"
    # Prefer the folder built for the running interpreter.
    return sorted(found, key=lambda p: p.parent.name != major_minor)


def _register_dll_dirs(site_dir: Path | None) -> None:
    if sys.platform != "win32":
        return
    dirs: list[str] = [d for d in os.environ.get("FONTFORGE_DLL_DIRS", "").split(";") if d]
    if site_dir is not None:
        # <prefix>/lib/pythonX.Y/site-packages -> <prefix>/bin
        dirs.append(str(site_dir.parents[2] / "bin"))
    dirs.append(os.path.dirname(sys.executable))  # MSYS2 runtime DLLs live next to python.exe
    for d in dirs:
        if os.path.isdir(d):
            _dll_handles.append(os.add_dll_directory(d))


def load_fontforge() -> ModuleType:
    """Import and return the `fontforge` module, configuring paths first."""
    global _fontforge
    if _fontforge is not None:
        return _fontforge

    site_dir = next((d for d in _candidate_site_dirs() if d.is_dir()), None)
    if site_dir is not None and str(site_dir) not in sys.path:
        sys.path.insert(0, str(site_dir))
    _register_dll_dirs(site_dir)

    try:
        module = importlib.import_module("fontforge")
    except ImportError as exc:
        raise ImportError(
            "Could not import the FontForge Python module. Build it with "
            "scripts/windows/build-fontforge.ps1 and run this with the MSYS2 Python "
            "(C:\\msys64\\ucrt64\\bin\\python.exe), or set FONTFORGE_PYTHONPATH / "
            f"FONTFORGE_DLL_DIRS. Searched: {site_dir or 'no build folder found'}. "
            f"Cause: {exc}"
        ) from exc

    if module.hasUserInterface():
        raise RuntimeError("The FontForge module was built with a GUI; the engine expects a headless build.")
    if not hasattr(module, "_bilic_raw_open"):
        module._bilic_raw_open = module.open
        module.open = _safe_open
    _fontforge = module
    return module


_SCRATCH: str | None = None


def _scratch() -> str:
    global _SCRATCH
    if _SCRATCH is None:
        _SCRATCH = tempfile.mkdtemp(prefix="bilic-open-")
        atexit.register(shutil.rmtree, _SCRATCH, True)
    return _SCRATCH


def sfd_needs_plain_ends(path: str) -> bool:
    """Whether FontForge's .sfd reader would hang on the file: a JSTF block (Justify:) with Windows line ends.

    Its reader never gets past a JSTF lookup list that ends in \\r\\n (it waits for a bare \\n), and FontForge itself
    saves .sfd files with \\r\\n on Windows, so any font with justification data it saved hangs when opened again."""
    if not path.lower().endswith(".sfd") or not os.path.isfile(path):
        return False
    with open(path, "rb") as f:
        data = f.read()
    return b"Justify:" in data and b"\r\n" in data


def _safe_open(path, *args):
    """fontforge.open, reading a .sfd that would hang it from a copy with plain line ends.

    The copy gets a path of its own: FontForge hands back the font it already has open for a path it knows."""
    if isinstance(path, str) and sfd_needs_plain_ends(path):
        with open(path, "rb") as f:
            data = f.read().replace(b"\r\n", b"\n")
        d = tempfile.mkdtemp(dir=_scratch())
        copy = os.path.join(d, os.path.basename(path))
        with open(copy, "wb") as f:
            f.write(data)
        path = copy
    return _fontforge_raw(path, *args)


def _fontforge_raw(path, *args):
    return _fontforge._bilic_raw_open(path, *args)  # type: ignore[union-attr]
