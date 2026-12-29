# Building headless FontForge on Windows (MSYS2)

The scripts in this folder build FontForge **without a GUI**, producing `libfontforge` and the `fontforge` Python module from the `engine/fontforge` submodule. The result is used by the Python sidecar.

## One-time setup

1. Install MSYS2 from <https://www.msys2.org/> to the default location `C:\msys64`.
2. Open **MSYS2 UCRT64** and update until there are no updates left (the shell may ask you to close and reopen it):
   ```bash
   pacman -Syu
   ```
3. Make sure the submodule is cloned:
   ```powershell
   git submodule update --init --recursive
   ```

## Build

From PowerShell at the repo root:

```powershell
.\scripts\windows\build-fontforge.ps1
```

Options:

| Option | Meaning |
|---|---|
| `-DepsOnly` | only install dependencies with pacman |
| `-SkipDeps` | skip installing dependencies |
| `-Clean` | delete the build folder and reconfigure |
| `-DebugBuild` | Debug build (default is Release) |
| `-MsysEnv MINGW64` | use MINGW64 instead of UCRT64 |
| `-MsysRoot <path>` | MSYS2 location if not `C:\msys64` |
| `-JunctionPath <path>` | location of the space-free junction (default `D:\bilicfont`) |

**Why a junction?** The repo path (`D:\App Development\BilicFont-Editor`) contains a space in the parent folder `App Development`, and the FontForge build does not handle spaces in paths. The script creates a junction `D:\bilicfont` pointing at the repo folder and builds from there. A junction is only a link: removing it (`Remove-Item D:\bilicfont`) does not delete the repo contents.

You can also run it directly from an MSYS2 UCRT64 shell, as long as the path has no spaces:

```bash
cd /d/bilicfont && ./scripts/windows/build-fontforge.sh
```

## Output

| Location | Contents |
|---|---|
| `build/fontforge-ucrt64/` | CMake build folder |
| `build/install-ucrt64/bin/` | `libfontforge.dll` and other DLLs |
| `build/install-ucrt64/lib/python3.x/site-packages/` | the `fontforge` and `psMat` modules |

At the end of the build, `scripts/smoke_test.py` runs automatically. It creates a font, draws glyphs, runs `removeOverlap`/`addExtrema`/`stroke`, exports an OTF and reopens it. The build succeeded if you see `OK: headless FontForge smoke test passed`.

## Using the module from Python

Use the MSYS2 Python (`C:\msys64\ucrt64\bin\python.exe`), since the module is built against it. Python on Windows does not search `PATH` for an extension's DLLs, so register the DLL folders before importing:

```python
import os
os.add_dll_directory(r"D:\bilicfont\build\install-ucrt64\bin")  # libfontforge.dll
os.add_dll_directory(r"C:\msys64\ucrt64\bin")                    # freetype, glib, python runtime
import fontforge
```

`smoke_test.py` does this through the `FONTFORGE_DLL_DIRS` environment variable (folders separated by `;`).

## CMake configuration

`-DENABLE_GUI=OFF -DENABLE_PYTHON_SCRIPTING=ON -DENABLE_PYTHON_EXTENSION=ON -DBUILD_SHARED_LIBS=ON -DENABLE_DOCS=OFF -DENABLE_LIBREADLINE=OFF`

The dependency list follows FontForge's official Windows build script (`fontforge/fontforgebuilds`), minus packages only the GUI needs (gtk3, gtkmm3, qt6).

## Updating FontForge from upstream

The submodule is pinned to release `20251009`. The `upstream` remote already points at `fontforge/fontforge`:

```powershell
cd engine\fontforge
git fetch upstream --tags
git checkout <new-tag>
git push origin --tags
cd ..\..
git add engine/fontforge
git commit -m "Update FontForge to <new-tag>"
```
