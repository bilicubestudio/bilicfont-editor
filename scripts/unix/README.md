# Building headless FontForge on Linux and macOS

Same result as the [Windows build](../windows/README.md): `libfontforge` plus the `fontforge` Python module, without a GUI, installed to `build/install-linux` or `build/install-macos`.

## Dependencies

Ubuntu / Debian:

```bash
sudo apt-get install -y cmake ninja-build ccache gcc g++ gettext pkg-config \
  libfreetype-dev libxml2-dev libglib2.0-dev libpng-dev libjpeg-dev libtiff-dev \
  libgif-dev libspiro-dev libuninameslist-dev libwoff-dev python3-dev python3-pytest
```

macOS (Homebrew):

```bash
brew install cmake ninja ccache pkg-config gettext glib freetype libpng jpeg-turbo \
  libtiff giflib libxml2 libspiro libuninameslist woff2 python
```

## Build

```bash
git submodule update --init --recursive
scripts/unix/build-fontforge.sh            # --clean, --debug
```

Set `PYTHON=/path/to/python3` to build against a specific interpreter; the sidecar must then run with that same interpreter.

The smoke test (`scripts/smoke_test.py`, shared by all platforms) runs at the end; the build succeeded if it prints `OK: headless FontForge smoke test passed`.
