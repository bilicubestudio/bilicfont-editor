# Third-party notices

BilicFont Editor is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License, version 3 or (at your option) any later version. See `LICENSE`.

## Getting the source code

Each release on GitHub includes a source archive (`bilicfont-editor-<version>-source.tar.gz`) holding the complete corresponding source: the app, the engine sidecar, the build and packaging scripts, and the exact FontForge revision used. If you received a binary without that archive, you can request the source for that version from the person or site you got it from, or open an issue in the project's repository. This offer is valid for three years from the date of the release.

## Components

The installers bundle the following components. Their full license texts ship with the app: the engine's `licenses/` folder (next to the `bilic-engine` executable) holds one folder per component, and `licenses/INDEX.txt` lists them with versions.

| Component | Use | License |
|---|---|---|
| [FontForge](https://fontforge.org) | font engine (`libfontforge`, Python module) | GPL-3.0-or-later; some files under BSD-3-Clause (see `legal/FontForge-LICENSE.txt`) |
| Python | runtime of the engine sidecar | PSF License 2.0 |
| PyInstaller bootloader | starts the frozen engine | GPL-2.0-or-later with the bootloader exception |
| GLib, gettext runtime, libiconv | used by FontForge | LGPL-2.1-or-later |
| FreeType | used by FontForge | FreeType License (FTL) |
| libxml2, expat, libffi | used by FontForge and Python | MIT |
| libpng, zlib, libjpeg-turbo, libtiff, libwebp, giflib | image formats | their own permissive licenses (libpng, zlib, IJG/BSD, libtiff, BSD) |
| HarfBuzz, graphite2, brotli, woff2, zstd, xz, bzip2, libdeflate, lerc, jbigkit | used through FreeType and libtiff | MIT, MIT/LGPL-2.1, MIT, MIT, BSD-3-Clause, 0BSD/public domain, bzip2, MIT, Apache-2.0, GPL-2.0-or-later |
| libspiro | spiro curves in FontForge | GPL-3.0-or-later |
| OpenSSL, mpdecimal, PCRE2, libyaml | Python standard library and GLib | Apache-2.0, BSD-2-Clause, BSD-3-Clause, MIT |
| GCC runtime (libgcc, libstdc++, winpthreads) | compiler runtime (Windows) | GPL-3.0 with the GCC Runtime Library Exception, MIT/BSD |
| Anthropic Python SDK and its dependencies (httpx2, httpcore2, pydantic, pydantic-core, anyio, jiter, h11, idna, sniffio, typing-extensions, truststore, docstring-parser, opentelemetry-api, ...) | AI designer | MIT, BSD-3-Clause, Apache-2.0, PSF |
| [fontTools](https://github.com/fonttools/fonttools) | variable font export | MIT |
| Brotli (Python module) | WOFF2 compression of variable fonts | MIT |
| [Tauri](https://tauri.app) and its Rust dependencies | app shell | MIT or Apache-2.0 |
| React, zustand and the other npm packages of the UI | user interface | MIT |
| [Lucide](https://lucide.dev) (`lucide-react`) | tool and panel icons | ISC |
| Microsoft Edge WebView2 (Windows), WKWebView (macOS), WebKitGTK (Linux) | web view, provided by the operating system | their vendors' terms |

The exact set of bundled native libraries differs per platform; the `licenses/` folder of each installer reflects what that installer contains.

"FontForge" is the name of the FontForge project. BilicFont Editor is an independent application that uses FontForge as its engine; it is not affiliated with or endorsed by the FontForge project.
