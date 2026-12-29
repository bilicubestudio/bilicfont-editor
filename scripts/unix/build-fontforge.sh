#!/usr/bin/env bash
# Build FontForge headless (no GUI) + its Python extension on Linux or macOS.
#
#   scripts/unix/build-fontforge.sh [--clean] [--debug]
#
# Install the dependencies first (see scripts/unix/README.md).
#
# Environment overrides:
#   PYTHON     Python interpreter to build against (default: python3 on PATH)
#   FF_SRC     FontForge source dir   (default: <repo>/engine/fontforge)
#   FF_BUILD   CMake build dir        (default: <repo>/build/fontforge-<os>)
#   FF_PREFIX  install prefix         (default: <repo>/build/install-<os>)
#
# The Python module is installed to <prefix>/lib/pythonX.Y/site-packages on every
# OS (the same layout as the Windows build), and libfontforge is found through an
# RPATH pointing at <prefix>/lib, so no LD_LIBRARY_PATH/DYLD_LIBRARY_PATH is needed.

set -euo pipefail

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

clean=0; build_type=Release
for arg in "$@"; do
  case "$arg" in
    --clean) clean=1 ;;
    --debug) build_type=Debug ;;
    -h|--help) sed -n 2,17p "$0"; exit 0 ;;
    *) fail "Unknown option: $arg" ;;
  esac
done

case "$(uname -s)" in
  Linux)  os=linux ;;
  Darwin) os=macos ;;
  *) fail "Unsupported OS $(uname -s); on Windows use scripts/windows/build-fontforge.ps1" ;;
esac

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(cd "$script_dir/../.." && pwd)
FF_SRC=${FF_SRC:-$repo_root/engine/fontforge}
FF_BUILD=${FF_BUILD:-$repo_root/build/fontforge-$os}
FF_PREFIX=${FF_PREFIX:-$repo_root/build/install-$os}
PYTHON=${PYTHON:-$(command -v python3)}

[[ -f "$FF_SRC/CMakeLists.txt" ]] || fail "FontForge source not found at $FF_SRC. Run: git submodule update --init --recursive"
[[ -x "$PYTHON" ]] || fail "Python not found ($PYTHON)"

py_ver=$("$PYTHON" -c 'import sys; print(f"{sys.version_info[0]}.{sys.version_info[1]}")')
site_rel="lib/python$py_ver/site-packages"

launcher=()
command -v ccache >/dev/null && launcher=(-DCMAKE_C_COMPILER_LAUNCHER=ccache -DCMAKE_CXX_COMPILER_LAUNCHER=ccache)

(( clean )) && { log "Removing $FF_BUILD"; rm -rf "$FF_BUILD"; }

log "Configuring FontForge ($build_type, Python $py_ver) in $FF_BUILD"
cmake -S "$FF_SRC" -B "$FF_BUILD" -G Ninja \
  -DCMAKE_BUILD_TYPE="$build_type" \
  -DCMAKE_INSTALL_PREFIX="$FF_PREFIX" \
  -DCMAKE_INSTALL_LIBDIR=lib \
  -DCMAKE_INSTALL_RPATH="$FF_PREFIX/lib" \
  -DCMAKE_INSTALL_NAME_DIR="$FF_PREFIX/lib" \
  "${launcher[@]}" \
  -DBUILD_SHARED_LIBS=ON \
  -DENABLE_GUI=OFF \
  -DENABLE_NATIVE_SCRIPTING=ON \
  -DENABLE_PYTHON_SCRIPTING=ON \
  -DENABLE_PYTHON_EXTENSION=ON \
  -DENABLE_LIBREADLINE=OFF \
  -DENABLE_DOCS=OFF \
  -DPython3_EXECUTABLE="$PYTHON" \
  -DPYHOOK_INSTALL_DIR="$site_rel"

log "Building"
cmake --build "$FF_BUILD" --parallel
log "Installing to $FF_PREFIX"
cmake --install "$FF_BUILD"

log "Smoke test"
PYTHONPATH="$FF_PREFIX/$site_rel" "$PYTHON" "$repo_root/scripts/smoke_test.py" "$FF_BUILD/smoke-test.otf"

log "Done. FontForge headless installed in $FF_PREFIX"
log "Python module path: $FF_PREFIX/$site_rel"
