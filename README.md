# BilicFont Editor

A desktop font editor with a friendly UI and professional features.
It runs on a headless FontForge engine, uses Tauri + React for the UI, and integrates MCP so AI can design fonts directly inside the app.

> Status: **M0 – build spike**. There is no runnable app yet.

## Layout

```
engine/fontforge/   submodule: private FontForge mirror (engine, headless build)
sidecar/            Python service on top of the `fontforge` module (RPC, MCP, AI agents)
sidecar/skills/     type design knowledge pack for the AI
app/                Tauri 2 + React application (M1)
shared/schema/      JSON Schema for commands and the glyph model
evals/              standard briefs for measuring AI output quality
scripts/windows/    FontForge build scripts for Windows (MSYS2)
docs/               architecture documents
```

## Clone

```powershell
git clone --recurse-submodules https://github.com/errysn/bilicfont-editor.git
```

If you already cloned without submodules:

```powershell
git submodule update --init --recursive
```

## Building headless FontForge on Windows

See [scripts/windows/README.md](scripts/windows/README.md).

## License

FontForge is licensed under GPLv3+. This app links against FontForge, so any distributed build must use a GPLv3-compatible license, and its recipients are entitled to the source code.
