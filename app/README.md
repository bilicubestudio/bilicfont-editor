# BilicFont Editor app (Tauri 2 + React)

The desktop shell. It starts the Python engine sidecar (`python -m bilic_engine serve`), talks to it over JSON-RPC, and shows the font overview.

```
src/                React UI
  engine.ts         typed client for the engine commands
  store.ts          app state (open fonts, selection, status)
  actions.ts        open / new / save / save as / export / close
  components/       GlyphGrid (font overview), Inspector
src-tauri/src/
  engine.rs         spawns the sidecar, routes JSON-RPC responses, forwards events
  lib.rs            Tauri setup, `engine_call` and `engine_restart` commands
```

## Requirements (Windows)

- Headless FontForge built with [`scripts/windows/build-fontforge.ps1`](../scripts/windows/README.md)
- Node.js 20+
- Rust (stable, MSVC toolchain) and Visual Studio 2022 Build Tools with the C++ workload
- WebView2 (included in Windows 11)

## Run

```powershell
cd app
npm install
npx tauri dev
```

`npx tauri build --debug --no-bundle` produces `src-tauri/target/debug/bilicfont-editor.exe` with the UI embedded. Installers come in M7.

## Engine location

By default the app runs `C:\msys64\ucrt64\bin\python.exe` (on Linux/macOS: `python3`) with `PYTHONPATH=<repo>/sidecar/src`. Override with:

| Variable | Meaning |
|---|---|
| `BILIC_PYTHON` | Python interpreter the FontForge module was built for |
| `BILIC_SIDECAR_SRC` | folder containing the `bilic_engine` package |

## How the UI talks to the engine

Every engine action goes through one Tauri command, `engine_call(method, params)`, which forwards a JSON-RPC request to the sidecar. Engine events (`font.opened`, `font.changed`, `font.saved`, ...) arrive as the Tauri event `engine://event`; `engine://exited` fires if the sidecar stops, and the UI offers to restart it.

Keyboard shortcuts: Ctrl+N new, Ctrl+O open, Ctrl+S save, Ctrl+Shift+S save as, Ctrl+E export, Ctrl+W close.
