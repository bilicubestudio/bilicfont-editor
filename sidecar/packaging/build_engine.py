"""Freeze the engine with PyInstaller and smoke-test the result.

    python sidecar/packaging/build_engine.py [--dist DIR]

Run it with the Python the FontForge module was built for (MSYS2 UCRT64 Python on
Windows). The frozen engine lands in <dist>/bilic-engine (default build/engine-dist).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIDECAR = HERE.parent
REPO = SIDECAR.parent
sys.path.insert(0, str(SIDECAR / "src"))

from bilic_engine import __version__  # noqa: E402
from bilic_engine.ffloader import _candidate_site_dirs  # noqa: E402


def fontforge_site() -> Path:
    for d in _candidate_site_dirs():
        if any(d.glob("fontforge*")):
            return d
    sys.exit("FontForge module not found: build it first (scripts/*/build-fontforge.*) or set FONTFORGE_PYTHONPATH.")


def smoke_test(exe: Path) -> None:
    """Start `bilic-engine serve`, make a font, build the starter glyphs and check the AI SDK is there."""
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "FONTFORGE_PYTHONPATH")}
    env["BILIC_STATE_DIR"] = str(REPO / "build" / "engine-smoke-state")
    proc = subprocess.Popen([str(exe), "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, encoding="utf-8", env=env)
    calls = [
        ("font.new", {"familyName": "Smoke"}),
        ("designkit.start", {"fontId": "f1", "archetype": "geometric-sans"}),
        ("qa.report", {"fontId": "f1"}),
        ("agent.status", {}),
        ("engine.info", {}),
    ]
    results = {}
    try:
        for i, (method, params) in enumerate(calls, 1):
            proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": i, "method": method, "params": params}) + "\n")
            proc.stdin.flush()
            while True:
                line = proc.stdout.readline()
                if not line:
                    raise SystemExit(f"engine exited during {method}: {proc.stderr.read()[-2000:]}")
                msg = json.loads(line)
                if msg.get("id") == i:
                    break
            if "error" in msg:
                raise SystemExit(f"{method} failed: {msg['error']}")
            results[method] = msg["result"]
    finally:
        proc.stdin.close()
        proc.wait(timeout=20)
    built = len(results["designkit.start"].get("built", []))
    score = results["qa.report"]["score"]
    sdk = results["agent.status"].get("sdk")
    print(f"smoke test: {built} glyphs built, QA {score}, AI SDK {'available' if sdk else 'missing'}")
    if built < 50 or score < 95:
        raise SystemExit("smoke test failed")
    if not sdk:
        raise SystemExit("smoke test failed: the anthropic package was not bundled")
    if not results["engine.info"].get("variableFonts"):
        raise SystemExit("smoke test failed: fontTools or brotli was not bundled (variable font export)")


def _copy_tree_files(src: Path, dest: Path) -> int:
    n = 0
    for f in src.rglob("*") if src.is_dir() else [src]:
        if f.is_file():
            target = dest / f.relative_to(src if src.is_dir() else src.parent)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, target)
            n += 1
    return n


def collect_licenses(bundle: Path, site: Path) -> None:
    """Copy the license texts of everything frozen into the engine to <bundle>/licenses.

    Python packages: the license files in each bundled distribution's metadata.
    Native libraries: the license folder of the package that installed each library
    (MSYS2 on Windows, dpkg on Linux, Homebrew on macOS).
    """
    from importlib import metadata

    out = bundle / "licenses"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    internal = bundle / "_internal"
    found: list[str] = []
    modules_file = REPO / "build" / "engine-work" / "modules.json"
    tops = set(json.loads(modules_file.read_text(encoding="utf-8"))) if modules_file.exists() else set()
    owners = metadata.packages_distributions()
    dist_names = sorted({d for t in tops for d in owners.get(t, [])})

    for name in dist_names:
        try:
            dist = metadata.distribution(name)
        except metadata.PackageNotFoundError:
            continue
        files = [f for f in (dist.files or []) if "licen" in f.name.lower() or "copying" in f.name.lower()
                 or f.name.lower() in ("notice", "authors")]
        for f in files:
            src = Path(dist.locate_file(f))
            if src.is_file():
                dest = out / "python" / name / src.name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
        if files:
            found.append(f"python/{name} {dist.version}")

    libs = [p for p in internal.rglob("*") if p.suffix.lower() in (".dll", ".so", ".dylib") or ".so." in p.name]
    packages: set[str] = set()
    if sys.platform == "win32":
        prefix = Path(sys.executable).resolve().parents[1]  # C:/msys64/ucrt64
        pacman = prefix.parent / "usr" / "bin" / "pacman.exe"
        for lib in libs:
            candidate = prefix / "bin" / lib.name
            if candidate.exists() and pacman.exists():
                msys_path = f"/{prefix.name}/bin/{lib.name}"
                r = subprocess.run([str(pacman), "-Qqo", msys_path], capture_output=True, text=True)
                if r.returncode == 0:
                    packages.add(r.stdout.strip())
        packages.add(f"mingw-w64-ucrt-x86_64-python")
        for pkg in sorted(packages):
            short = pkg.removeprefix("mingw-w64-ucrt-x86_64-")
            folder = prefix / "share" / "licenses" / short
            if folder.is_dir() and _copy_tree_files(folder, out / "native" / short):
                found.append(f"native/{short}")
    elif sys.platform.startswith("linux"):
        for lib in libs:
            r = subprocess.run(["dpkg", "-S", lib.name], capture_output=True, text=True)
            if r.returncode == 0:
                packages.add(r.stdout.split(":")[0].strip())
        for pkg in sorted(packages):
            copyright_file = Path("/usr/share/doc") / pkg / "copyright"
            if copyright_file.is_file():
                dest = out / "native" / pkg / "copyright"
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(copyright_file, dest)
                found.append(f"native/{pkg}")
    elif sys.platform == "darwin":
        cellar = subprocess.run(["brew", "--cellar"], capture_output=True, text=True).stdout.strip()
        for lib in libs:
            real = lib.resolve()
            for parent in [real, *real.parents]:
                if parent.parent == Path(cellar):
                    packages.add(parent.name)
                    break
        for pkg in sorted(packages):
            versions = sorted((Path(cellar) / pkg).glob("*"))
            for f in versions[-1].glob("*") if versions else []:
                if f.is_file() and any(k in f.name.lower() for k in ("licen", "copying", "notice")):
                    dest = out / "native" / pkg / f.name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(f, dest)
            found.append(f"native/{pkg}")

    # The Python interpreter and standard library (PSF License).
    ver = f"python{sys.version_info.major}.{sys.version_info.minor}"
    for cand in (Path(sys.base_prefix) / "lib" / ver / "LICENSE.txt", Path(sys.base_prefix) / "LICENSE.txt",
                 Path(sys.base_prefix) / "share" / "licenses" / "python" / "LICENSE.txt"):
        if cand.is_file():
            (out / "python-runtime").mkdir(exist_ok=True)
            shutil.copy2(cand, out / "python-runtime" / "LICENSE.txt")
            found.append(f"python-runtime {sys.version.split()[0]}")
            break

    # FontForge itself, and the PyInstaller bootloader (GPL-2.0 with an exception for bundled apps).
    ff_license = REPO / "engine" / "fontforge" / "LICENSE"
    if ff_license.is_file():
        (out / "fontforge").mkdir()
        shutil.copy2(ff_license, out / "fontforge" / "LICENSE")
        shutil.copy2(REPO / "engine" / "fontforge" / "COPYING.gplv3", out / "fontforge" / "COPYING.gplv3")
        found.append("fontforge")
    try:
        import PyInstaller

        pi = Path(PyInstaller.__file__).parent
        for name in ("COPYING.txt", "LICENSE.txt"):
            for f in [pi / name, pi.parent / name, *pi.parent.glob(f"pyinstaller-*.dist-info/{name}"),
                      *pi.parent.glob("pyinstaller-*.dist-info/licenses/*")]:
                if f.is_file():
                    (out / "pyinstaller").mkdir(exist_ok=True)
                    shutil.copy2(f, out / "pyinstaller" / f.name)
        found.append("pyinstaller")
    except ImportError:
        pass
    (out / "INDEX.txt").write_text(
        "License texts of the components frozen into the BilicFont Editor engine.\n\n" + "\n".join(sorted(found)) + "\n",
        encoding="utf-8",
    )
    print(f"licenses: {len(found)} components in {out}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", default=str(REPO / "build" / "engine-dist"))
    ap.add_argument("--no-test", action="store_true")
    args = ap.parse_args()

    site = fontforge_site()
    env = dict(os.environ, BILIC_FF_SITE=str(site), BILIC_MODULES_OUT=str(REPO / "build" / "engine-work" / "modules.json"))
    if sys.platform == "win32":
        # PyInstaller finds an extension's DLLs on PATH: libfontforge and the MSYS2 runtime.
        extra = [str(site.parents[2] / "bin"), os.path.dirname(sys.executable)]
        env["PATH"] = os.pathsep.join(extra + [env.get("PATH", "")])
    elif sys.platform.startswith("linux"):
        env["LD_LIBRARY_PATH"] = os.pathsep.join([str(site.parents[2] / "lib"), env.get("LD_LIBRARY_PATH", "")])
    elif sys.platform == "darwin":
        env["DYLD_LIBRARY_PATH"] = os.pathsep.join([str(site.parents[2] / "lib"), env.get("DYLD_LIBRARY_PATH", "")])

    dist = Path(args.dist)
    work = REPO / "build" / "engine-work"
    shutil.rmtree(dist / "bilic-engine", ignore_errors=True)
    work.mkdir(parents=True, exist_ok=True)
    print(f"freezing bilic-engine {__version__} with FontForge from {site}")
    subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN",
                    "--distpath", str(dist), "--workpath", str(work), str(HERE / "bilic-engine.spec")],
                   check=True, env=env)
    exe = dist / "bilic-engine" / ("bilic-engine.exe" if sys.platform == "win32" else "bilic-engine")
    collect_licenses(exe.parent, site)
    size = sum(f.stat().st_size for f in exe.parent.rglob("*") if f.is_file()) / 2**20
    print(f"frozen engine: {exe} ({size:.0f} MB)")
    if not args.no_test:
        smoke_test(exe)


if __name__ == "__main__":
    main()
