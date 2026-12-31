# PyInstaller spec: freezes the engine sidecar into a folder the app ships as a resource.
# Build with `python sidecar/packaging/build_engine.py` (it sets the paths this file reads).
# -*- mode: python -*-
import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

SIDECAR = Path(SPECPATH).parent
FF_SITE = os.environ["BILIC_FF_SITE"]  # folder holding the fontforge / psMat extension modules
sys.path.insert(0, FF_SITE)

hidden = ["fontforge", "psMat"]
hidden += collect_submodules("bilic_engine")
try:
    import anthropic  # noqa: F401  (optional: without it the AI designer reports that it is missing)

    hidden += collect_submodules("anthropic")
except ImportError:
    print("warning: the anthropic package is not installed; the AI designer will be unavailable")

# Variable font export (M15): fontTools loads its table modules by name, so all of them are listed; brotli for WOFF2.
import fontTools  # noqa: E402,F401  (required)
import brotli  # noqa: E402,F401  (required)

hidden += collect_submodules("fontTools") + ["brotli"]

a = Analysis(
    [str(SIDECAR / "packaging" / "engine_main.py")],
    pathex=[str(SIDECAR / "src")],
    datas=[
        (str(SIDECAR / "skills" / "*.md"), "skills"),
        (str(SIDECAR / "src" / "bilic_engine" / "agent" / "prompts" / "*.md"), "bilic_engine/agent/prompts"),
    ],
    hiddenimports=hidden,
    excludes=["tkinter", "_tkinter", "idlelib", "test", "unittest", "pytest", "pydoc_data", "lib2to3", "ensurepip"],
    noarchive=False,
)
# Top-level modules frozen into the engine, for collecting their licenses (build_engine.py).
if os.environ.get("BILIC_MODULES_OUT"):
    import json

    tops = sorted({name.split(".")[0] for name, *_ in a.pure} | {name.split("/")[0].split("\\")[0] for name, *_ in a.binaries})
    Path(os.environ["BILIC_MODULES_OUT"]).write_text(json.dumps(tops), encoding="utf-8")

pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="bilic-engine",
    console=True,  # the app talks to it over stdin/stdout and hides the window
    strip=False,
    upx=False,
    codesign_identity=os.environ.get("APPLE_SIGNING_IDENTITY") or None,
    entitlements_file=os.environ.get("BILIC_ENTITLEMENTS") or None,
)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="bilic-engine")
