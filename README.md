# BilicFont Editor

A desktop font editor with a friendly UI and professional features.
It runs on a headless FontForge engine, uses Tauri + React for the UI, and integrates MCP so AI can design fonts directly inside the app.

> Status: **M7 – Distribution**. The app opens, edits, spaces, kerns, validates and exports fonts, builds glyphs from a Design Spec, lets AI apps work on open fonts over MCP, and has an in-app AI designer that takes a font through design stages with your approval at each one. Releases ship as installers for Windows, macOS and Linux that update themselves.

## Install

Download the installer for your system from [Releases](https://github.com/bilicubestudio/bilicfont-editor/releases/latest):

| System | File | Notes |
|---|---|---|
| Windows 10/11 (x64) | `BilicFont-Editor_<version>_x64_en-US.msi` | Until the installer is code-signed, SmartScreen asks for confirmation: **More info → Run anyway**. |
| macOS 12+ (Apple silicon) | `BilicFont-Editor_<version>_aarch64.dmg`, or `brew install --cask bilicubestudio/tap/bilicfont-editor` | Until the app is notarized, macOS blocks the first launch: run `xattr -dr com.apple.quarantine "/Applications/BilicFont Editor.app"` once. |
| Linux (x86_64) | `BilicFont-Editor_<version>_amd64.AppImage` or `.deb` | The AppImage needs glibc 2.35 or newer (Ubuntu 22.04+). |

The installers contain everything the app needs, including the engine; no Python or FontForge install is required. The app checks for updates shortly after it starts and offers to install them; **Version** in the status bar checks by hand. Your fonts, settings and the API key stay where they are across updates.

## What works

- Font overview, glyph editor (bezier pen, layers, undo/redo), metrics and kerning, OpenType feature code, validation and fixes, export to OTF/TTF/WOFF/WOFF2/UFO, text preview.
- **Design** tab: a Design Spec (metrics, stems, contrast, width, aperture, spacing) with sliders. Glyphs with a recipe are rebuilt whenever a value changes.
  - Recipes combine parts from a library (`stem`, `bar`, `bowl`, `arch`, `arc`, `diagonal`, `chevron`, `glyph` references, ...) with expressions such as `xheight + overshoot`. Fonts can define their own parts.
  - A dependency graph rebuilds dependent glyphs (`u` from `n`, `d` from `b`) and catches cycles. Locked glyphs are left alone.
  - The design is stored in the font's comment field, so it survives SFD and UFO saves. It is not written into exported fonts.
  - Starter recipes cover a-z, A-Z and space in three archetypes (geometric sans, grotesque, light extended), all QA-clean.
- `qa.report` measures stems, curve thickness, heights, overshoot, sidebearings, kinks and ink density against the spec (or against n/o/H/O), and scores each glyph.
- `render.proof` draws a proof sheet PNG: control glyphs on metric lines, spacing strings, a paragraph and the glyph set.

## AI designer (in the app)

Click **AI designer** in the toolbar to open the panel beside the font. Describe the font you want; Claude works through the stages **Brief, Spec, Control glyphs, Lowercase, Uppercase, Spacing, Review**:

- A lead designer talks with you and runs the stages. It hands work to a **designer**, which writes the Design Spec and recipes, and to a **critic**, which judges proofs and QA numbers and answers with a verdict. All three use the engine's commands, so every change shows in the window as it happens and can be undone.
- At the end of each stage you get a review card: Design Spec changes, before/after outlines for every changed glyph, before/after proofs and the QA score. **Approve** (optionally locking the stage's glyphs), **Request changes** with a note, or **Discard stage**, which restores the font to the start of the stage as one undoable step.
- Version 1 covers Latin lowercase and uppercase in sans styles, with geometric sans as the focus.
- Settings: model (Claude Opus 5.6 by default, Claude Sonnet 5.6) and effort. Requests use adaptive thinking, prompt caching and server-side refusal fallbacks. Claude Opus 5.6 requires an organization that allows 30-day data retention.
- The Anthropic API key is entered in the panel and stored in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service). `ANTHROPIC_API_KEY` also works. The engine needs the `anthropic` Python package.
- For development and UI tests without a key, set `BILIC_AGENT_SCRIPT` to a JSON file of scripted model turns before starting the app.

## AI apps (MCP)
Every engine command is also an MCP tool, so AI apps get the same validation, undo history and live updates as the UI. Resources carry a type design skill pack (`skill://workflow`, `skill://type-fundamentals`, `skill://dsl-reference`, `skill://masters-interpolation`, ...) and live font state (`bilic://fonts`, `bilic://font/{id}/designkit`); prompts start the main workflows (`design_new_font`, `critique_glyphs`, `space_font`, `build_masters`). The in-app AI designer works on one font and, when that font is a master, on the other masters of its family; saving, opening and exporting files stay with you.

- **Inside the app:** click **AI apps** and allow AI apps to connect. The engine then listens on `http://127.0.0.1:47811/mcp` and needs the access token shown in the dialog. The dialog has a ready-made `claude mcp add` command for Claude Code. Changes made by an AI app appear in the window as they happen, and Undo reverts them.
- **stdio** (Claude Desktop and other MCP apps): the installed engine, `<app resources>/engine/bilic-engine mcp`, or `python -m bilic_engine mcp` with `PYTHONPATH=sidecar/src` from source. The **AI apps** dialog shows the exact command. While the app is open with AI access on, it works on the app's fonts. Otherwise it runs an engine of its own (`--standalone` forces that, `--connect` refuses to).

Only the Python standard library is used for the MCP server. The in-app AI designer uses the official `anthropic` SDK.

## Layout

```
engine/fontforge/   submodule: upstream FontForge, pinned (engine, headless build)
sidecar/            Python service on top of the `fontforge` module (RPC, MCP, AI agents)
sidecar/skills/     type design knowledge pack for the AI
app/                Tauri 2 + React application
shared/schema/      JSON Schema for commands and the glyph model
evals/              standard briefs for measuring AI output quality
scripts/windows/    FontForge build scripts for Windows (MSYS2)
scripts/unix/       FontForge build script for Linux and macOS
scripts/release/    release files: installer names, updater feed, Homebrew cask
sidecar/packaging/  PyInstaller spec that freezes the engine for the installers
docs/               architecture documents
```

## Clone

```powershell
git clone --recurse-submodules https://github.com/bilicubestudio/bilicfont-editor.git
```

If you already cloned without submodules:

```powershell
git submodule update --init --recursive
```

## Building headless FontForge on Windows

See [scripts/windows/README.md](scripts/windows/README.md).

## Building the installers

The [Release workflow](.github/workflows/README.md#release-releaseyml) builds and publishes them when a version tag is pushed. To build the Windows installer locally after building FontForge:

```powershell
C:\msys64\ucrt64\bin\python.exe sidecar\packaging\build_engine.py   # needs pyinstaller, anthropic, fonttools and brotli in that Python
cd app
npx tauri build --bundles msi --config src-tauri/tauri.release.conf.json --config src-tauri/tauri.unsigned.conf.json
```

The installer is written to `app/src-tauri/target/release/bundle/msi/`.

## License

BilicFont Editor is free software under the [GNU General Public License v3.0 or later](LICENSE), the same license as FontForge, which it links against. Every release includes the complete corresponding source as a source archive. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists the bundled components and their licenses; their full license texts ship in each installer.
