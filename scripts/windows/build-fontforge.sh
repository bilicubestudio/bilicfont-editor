#!/usr/bin/env bash
# Build FontForge headless (no GUI) + its Python extension inside MSYS2.
#
# Run from an MSYS2 UCRT64 (recommended) or MINGW64 shell, or via build-fontforge.ps1.
#
#   scripts/windows/build-fontforge.sh [--deps-only] [--skip-deps] [--clean] [--debug]
#
# Environment overrides:
#   FF_SRC     FontForge source dir   (default: <repo>/engine/fontforge)
#   FF_BUILD   CMake build dir        (default: <repo>/build/fontforge-<msystem>)
#   FF_PREFIX  install prefix         (default: <repo>/build/install-<msystem>)
#
# Paths must not contain spaces; build-fontforge.ps1 takes care of that.

set -euo pipefail

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

deps=1; build=1; clean=0; build_type=Release
for arg in "$@"; do
  case "$arg" in
    --deps-only) build=0 ;;
    --skip-deps) deps=0 ;;
    --clean)     clean=1 ;;
    --debug)     build_type=Debug ;;
    -h|--help)   sed -n 2,14p "$0"; exit 0 ;;
    *) fail "Unknown option: $arg" ;;
  esac
done

case "${MSYSTEM:-}" in
  UCRT64)  PMPREFIX=mingw-w64-ucrt-x86_64 ;;
  MINGW64) PMPREFIX=mingw-w64-x86_64 ;;
  CLANG64) PMPREFIX=mingw-w64-clang-x86_64 ;;
  *) fail "Run this inside an MSYS2 UCRT64 or MINGW64 shell (MSYSTEM='${MSYSTEM:-}')." ;;
esac
msys_lower=$(echo "$MSYSTEM" | tr '[:upper:]' '[:lower:]')

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd "$script_dir/../.." && pwd)
FF_SRC=${FF_SRC:-$repo_root/engine/fontforge}
FF_BUILD=${FF_BUILD:-$repo_root/build/fontforge-$msys_lower}
FF_PREFIX=${FF_PREFIX:-$repo_root/build/install-$msys_lower}

for p in "$FF_SRC" "$FF_BUILD" "$FF_PREFIX"; do
  [[ "$p" == *" "* ]] && fail "Path contains a space: '$p'. Use build-fontforge.ps1, which builds through a junction without spaces."
done
[[ -f "$FF_SRC/CMakeLists.txt" ]] || fail "FontForge source not found at $FF_SRC. Run: git submodule update --init --recursive"

# ---------------------------------------------------------------------------
# 1. Dependencies (list follows upstream fontforge/fontforgebuilds ffbuild.sh,
#    minus everything only the GUI needs: gtk3, gtkmm3, qt6, cairo, pango).
# ---------------------------------------------------------------------------
if (( deps )); then
  log "Installing build dependencies for $MSYSTEM"
  pacman -S --noconfirm --needed \
    diffutils findutils make patch tar pkgconf git \
    $PMPREFIX-{gcc,cmake,ninja,ccache,pkgconf,gettext,libiconv,gmp} \
    $PMPREFIX-{python,python-pip,python-setuptools,python-pytest} \
    $PMPREFIX-{libspiro,libuninameslist} \
    $PMPREFIX-{zlib,libpng,giflib,libtiff,libjpeg-turbo,libxml2,potrace} \
    $PMPREFIX-{freetype,fontconfig,glib2,harfbuzz,woff2}
fi
(( build )) || { log "Dependencies installed (--deps-only)."; exit 0; }

# ---------------------------------------------------------------------------
# 2. Configure: headless libfontforge + Python scripting + Python extension
# ---------------------------------------------------------------------------
(( clean )) && { log "Removing $FF_BUILD"; rm -rf "$FF_BUILD"; }
mkdir -p "$FF_BUILD"

python_exe="/${msys_lower}/bin/python.exe"
[[ -x "$python_exe" ]] || fail "MSYS2 Python not found at $python_exe"

log "Configuring FontForge ($build_type) in $FF_BUILD"
cmake -S "$FF_SRC" -B "$FF_BUILD" -G Ninja \
  -DCMAKE_BUILD_TYPE="$build_type" \
  -DCMAKE_INSTALL_PREFIX="$FF_PREFIX" \
  -DCMAKE_C_COMPILER_LAUNCHER=ccache \
  -DCMAKE_CXX_COMPILER_LAUNCHER=ccache \
  -DBUILD_SHARED_LIBS=ON \
  -DENABLE_GUI=OFF \
  -DENABLE_NATIVE_SCRIPTING=ON \
  -DENABLE_PYTHON_SCRIPTING=ON \
  -DENABLE_PYTHON_EXTENSION=ON \
  -DENABLE_LIBREADLINE=OFF \
  -DENABLE_DOCS=OFF \
  -DPython3_EXECUTABLE="$python_exe"

# ---------------------------------------------------------------------------
# 3. Build + install
# ---------------------------------------------------------------------------
log "Building"
cmake --build "$FF_BUILD" --parallel
log "Installing to $FF_PREFIX"
cmake --install "$FF_BUILD"

# ---------------------------------------------------------------------------
# 4. Smoke test: import the Python module, build a glyph, export an OTF
# ---------------------------------------------------------------------------
log "Smoke test"
site_dir=$("$python_exe" - "$FF_PREFIX" <<'PY'
import sys, sysconfig, os
prefix = sys.argv[1]
rel = os.path.relpath(sysconfig.get_path("platlib"), sysconfig.get_config_var("prefix"))
print(os.path.join(prefix, rel).replace("\\", "/"))
PY
)
export PYTHONPATH="$(cygpath -w "$site_dir")"
export FONTFORGE_DLL_DIRS="$(cygpath -w "$FF_PREFIX/bin");$(cygpath -w "/$msys_lower/bin")"
"$python_exe" "$repo_root/scripts/smoke_test.py" "$FF_BUILD/smoke-test.otf"

log "Done. FontForge headless installed in $FF_PREFIX"
log "Python module path: $site_dir"
