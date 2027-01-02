<p align="center">
  <img src="docs/images/logo.svg" alt="BilicFont Editor logo" width="112">
</p>

<h1 align="center">BilicFont Editor</h1>

<p align="center">A desktop font editor with a friendly interface and professional tools.</p>

BilicFont Editor works like a modern drawing app, with a pen, live corners and snapping, and it keeps the depth of a professional font editor: masters and variable fonts, kerning, hinting, OpenType features, colour fonts and CID-keyed fonts. It runs on a headless [FontForge](https://fontforge.org) engine, with a Tauri + React interface on top. The engine's commands are also available to AI apps over MCP, and a built-in AI designer can take a font from brief to review, with your approval at every stage.

**Latest release: [0.13.1](https://github.com/bilicubestudio/bilicfont-editor/releases/tag/v0.13.1)**, for Windows, macOS and Linux.

> [!WARNING]
> BilicFont Editor is still in early development and not yet stable. You will likely run into bugs, and some features may change. Save often, keep backups of fonts you care about, and check exported fonts before you use them. Please report problems in [Issues](https://github.com/bilicubestudio/bilicfont-editor/issues).

## Screenshots

**Start page**

![The start page: new font, open font and recent fonts](docs/images/start-page.png)

**Glyphs**: the font's glyphs as cards, with the glyph and font panels beside them. The font shown is Bullia Rosta.

![The glyph grid of the font Bullia Rosta](docs/images/glyph-grid.png)

**Glyph editor**: the outline with its points and handles, the tool rail, the editor bar with the Preview button, the side panels, and the text preview strip below.

![The glyph editor with the letter F of Bullia Rosta, its points and handles, and the side panels](docs/images/glyph-editor.png)

## Install

Download the installer for your system from [Releases](https://github.com/bilicubestudio/bilicfont-editor/releases/latest):

| System | File | Notes |
|---|---|---|
| Windows 10/11 (x64) | `BilicFont-Editor_<version>_x64_en-US.msi` | Until the installer is code-signed, SmartScreen asks for confirmation: **More info → Run anyway**. |
| macOS 12+ (Apple silicon) | `BilicFont-Editor_<version>_aarch64.dmg`, or `brew install --cask bilicubestudio/tap/bilicfont-editor` | Until the app is notarized, macOS blocks the first launch: run `xattr -dr com.apple.quarantine "/Applications/BilicFont Editor.app"` once. |
| Linux (x86_64) | `BilicFont-Editor_<version>_amd64.AppImage` or `.deb` | The AppImage needs glibc 2.35 or newer (Ubuntu 22.04+). |

The installers contain everything the app needs, including the engine; no Python or FontForge install is required. The app checks for updates shortly after it starts and offers to install them; **Version** in the status bar checks by hand. Your fonts, settings and the API key stay where they are across updates.

## Features

**Drawing**
- Pen, Anchor Point, Direct Selection, Scissors, Smooth, Shape Builder and shape tools that behave like the drawing tools designers know.
- Live corners and live ink traps: change a corner's radius, or an ink trap's size and depth, at any time.
- Snapping to anchors, crossings, segment middles and path edges, with a label for each.
- Stroke on open paths with round, flat and broad nibs, a Width tool, and a Shape | Stroke switch.
- Selection box with resize handles, exact rotate, reflect and scale, non-linear and perspective transforms.
- Contour order, direction and start points; points, segments and clean-ups; layers and backgrounds.
- Point numbers, Tunni lines, QA marks, a text preview strip, glyph tabs and right-click menus.

**Spacing and kerning**
- Metrics view with a kerning cursor, keyboard steps and dragging.
- Kerning pair list, kerning groups with exceptions, and group suggestions.
- Auto-kern suggestions that you review before they apply.
- Metrics keys, sidebearings for many glyphs at once, centre and set width.
- Vertical metrics and vertical kerning for vertical text.

**Masters and variable fonts**
- Families of masters on standard or custom axes, kept as a `.designspace` file with one `.sfd` per master.
- Compatibility check between masters, with safe one-click fixes.
- Edit across masters, interpolation preview, named instances and static exports.
- Variable TrueType and WOFF2 export with kerning that varies.
- Merge, compare and interpolate fonts.

**Colour and style**
- Palettes and colour layers per glyph, with linear, radial and sweep gradients.
- Export as COLR v0 with CPAL, COLR v1, or SVG glyphs.
- Element › Style: weight, italic, oblique, condense or extend, x-height, small caps, superscripts and subscripts, and outline, inline and shadow effects.

**Font data and production**
- Font Info (names, metrics, OS/2, name table, gasp, style sets, WOFF metadata, layers, lookups) and Glyph Info.
- OpenType feature code; MATH, BASE and JSTF tables.
- AutoHint, manual hints, TrueType instructions and a grid-fit preview.
- CID-keyed fonts: convert, flatten, subfonts, and convert or flatten by a Unicode CMap.
- Find problems with checks and limits you choose, and fixes.
- Export to OTF, TTF, WOFF, WOFF2, UFO, TTC and variable fonts; proof sheets and printing.
- Projects (`.bfp`), autosave with recovery after a crash, and Revert to saved.

**Working with many glyphs**
- Character sets, accented glyphs built from anchors, and starter sets for new fonts.
- Transform many glyphs with a list of steps, and set widths by adding or scaling.
- References: paste as a component, build duplicates, show the glyphs that use one.
- Find and replace shapes; select glyphs by colour, name or content; rename many glyphs.

**Design Spec**
- A Design Spec (metrics, stems, contrast, width, aperture, spacing) with sliders. Glyphs with a recipe are rebuilt whenever a value changes.
- Recipes combine parts from a library (`stem`, `bar`, `bowl`, `arch`, `arc`, `diagonal`, `chevron`, `glyph` references, ...) with expressions such as `xheight + overshoot`, and a dependency graph rebuilds dependent glyphs (`u` from `n`, `d` from `b`).
- QA reports measure stems, curve thickness, heights, overshoot, sidebearings, kinks and ink density against the spec, and score each glyph.

The full list of tools and shortcuts is in [docs/tools-and-shortcuts.md](docs/tools-and-shortcuts.md). In the app, **F1** opens the user guide, **Ctrl+K** the command palette and **Ctrl+,** the Preferences.

## AI designer (in the app)

Click **AI designer** in the toolbar to open the panel beside the font. Describe the font you want; Claude works through the stages **Brief, Spec, Control glyphs, Lowercase, Uppercase, Spacing, Review**:

- A lead designer talks with you and runs the stages. It hands work to a **designer**, which writes the Design Spec and recipes, and to a **critic**, which judges proofs and QA numbers and answers with a verdict. All three use the engine's commands, so every change shows in the window as it happens and can be undone.
- At the end of each stage you get a review card: Design Spec changes, before/after outlines for every changed glyph, before/after proofs and the QA score. **Approve** (optionally locking the stage's glyphs), **Request changes** with a note, or **Discard stage**, which restores the font to the start of the stage as one undoable step.
- Version 1 covers Latin lowercase and uppercase in sans styles, with geometric sans as the focus.
- Settings: model (Claude Opus 5.6 by default, Claude Sonnet 5.6) and effort. Claude Opus 5.6 requires an organization that allows 30-day data retention.
- The Anthropic API key is entered in the panel and stored in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service). `ANTHROPIC_API_KEY` also works.
- For development and UI tests without a key, set `BILIC_AGENT_SCRIPT` to a JSON file of scripted model turns before starting the app.

## AI apps (MCP)

Nearly every engine command is also an MCP tool, so AI apps get the same validation, undo history and live updates as the interface. Resources carry a type design skill pack (`skill://workflow`, `skill://type-fundamentals`, `skill://dsl-reference`, `skill://masters-interpolation`, `skill://color-fonts`, ...) and live font state (`bilic://fonts`, `bilic://font/{id}/designkit`). Prompts start the main workflows (`design_new_font`, `critique_glyphs`, `space_font`, `build_masters`, `color_glyphs`). Saving, opening and exporting files stay with you.

- **Inside the app:** click **AI apps** and allow AI apps to connect. The engine then listens on `http://127.0.0.1:47811/mcp` and needs the access token shown in the dialog. The dialog has a ready-made `claude mcp add` command for Claude Code. Changes made by an AI app appear in the window as they happen, and Undo reverts them.
- **stdio** (Claude Desktop and other MCP apps): the installed engine, `<app resources>/engine/bilic-engine mcp`, or `python -m bilic_engine mcp` with `PYTHONPATH=sidecar/src` from source. The **AI apps** dialog shows the exact command. While the app is open with AI access on, it works on the app's fonts. Otherwise it runs an engine of its own (`--standalone` forces that, `--connect` refuses to).

Only the Python standard library is used for the MCP server. The in-app AI designer uses the official `anthropic` SDK.

## Architecture

BilicFont Editor is three layers in two processes: the **app** you see, the **engine** that owns the fonts, and **FontForge** inside the engine doing the font work.

```mermaid
flowchart TB
    subgraph APP["App (Tauri 2)"]
        direction TB
        UI["Interface<br/>React + TypeScript"]
        RUST["Rust shell<br/>runs the engine"]
        UI <--> RUST
    end

    subgraph ENGINE["Engine (Python)"]
        direction TB
        RPC["RPC adapter"]
        MCP["MCP server"]
        AGENT["AI designer"]
        REG["Command registry<br/>undo · events"]
        KIT["Glyph model<br/>Design Spec · QA"]
        FF["FontForge"]
        FT["fontTools"]
        FRT["FreeType"]
        RPC --> REG
        MCP --> REG
        AGENT --> REG
        REG --> KIT
        REG --> FF
        REG --> FT
        REG --> FRT
    end

    RUST <-->|"JSON-RPC"| RPC
    AIAPPS["AI apps"] <-->|MCP| MCP
    AGENT <-->|"Anthropic API"| CLAUDE["Claude"]
    FF <--> FILES[("Font files")]
```

- **Interface**: glyph grid, glyph editor (Canvas 2D), metrics and kerning, preview, dialogs, AI panel.
- **Rust shell**: starts and watches the engine, file dialogs, keychain, updater, engine log. It talks to the engine in JSON-RPC 2.0 over stdio.
- **MCP server**: for AI apps such as Claude Code and Claude Desktop, over HTTP on 127.0.0.1 or stdio.
- **AI designer**: lead, designer and critic agents, calling Claude through the Anthropic API.
- **Command registry**: 223 commands, one undo history per font, and the events the app listens to.
- **FontForge** (C library, built headless) does the font work; **fontTools** writes variable fonts and colour tables; **FreeType** draws hinted glyphs.
- **Font files**: .sfd, .bfp, .designspace, and exports to OTF, TTF, WOFF2 and UFO.

**The engine is the source of truth.** The interface never edits a font itself. It shows a copy of the glyph data as JSON and sends commands such as `glyph.setOutline`, `kerning.set` or `font.export`. The engine checks the command, changes the font, records an undo step and sends an event. Every open view then updates from that event: the grid card, the editor, the preview strip and the panels.

A single edit, for example moving a point in the glyph editor, goes like this:

```mermaid
sequenceDiagram
    participant You
    participant Editor as Glyph editor
    participant Engine
    participant FF as FontForge
    participant Views as Grid, preview, panels
    You->>Editor: drag a point
    Note over Editor: works on its own copy while you drag
    You->>Editor: let go
    Editor->>Engine: glyph.setOutline
    Engine->>FF: change the glyph
    Engine->>Engine: record one undo step
    Engine-->>Editor: result and undo history
    Engine-->>Views: event font.changed
    Views->>Engine: read the changed glyphs
```

An AI app that changes a glyph over MCP goes through the same registry, so the same event reaches the window and the change can be undone.

**One set of commands for everyone.** The interface, AI apps over MCP and the in-app AI designer all call the same registry. So a change made by an AI shows in the window as it happens, goes through the same checks, and is undone with Ctrl+Z like your own edits. Each command declares its parameters and whether it changes the font, and the MCP tool list is built from that. A few app-only commands, such as autosave, are left out of it.

**FontForge does the font work.** Opening and saving every format, outlines, remove overlap, stroke expansion, hinting, OpenType lookups and font generation all go through FontForge, built without its own interface. Where FontForge's Python module is missing something or gets it wrong, the engine does that part itself. Examples are JSTF data, custom OS/2 ranges and CID conversion by a CMap. fontTools writes variable fonts and the COLR, CPAL and SVG colour tables. FreeType (shipped with FontForge) draws hinted glyphs for the grid-fit preview.

**Files.**
- A `.sfd` file is FontForge's own format and keeps everything FontForge knows.
- A `.bfp` project is a zip with the `.sfd` plus the app's own settings, such as colour palettes, justification and vertical kerning.
- A family of masters is a `.designspace` file with one `.sfd` per master.
- Autosave keeps copies in the app data folder and offers them back after a crash.
- Exports (OTF, TTF, WOFF, WOFF2, UFO, TTC, variable fonts) are generated by FontForge, and the kerning in an export is read back to check it.

**The editor.** The glyph editor draws on a Canvas 2D with its own hit testing. The geometry behind the tools lives in plain TypeScript modules under `app/src/editor/`, with unit tests: snapping, live corners and ink traps, path operations, transforms, strokes. While you drag, the editor works on its own copy of the outline. When you let go, it sends the result to the engine as one command and one undo step.

**AI.** The AI designer runs inside the engine on the official `anthropic` SDK. A lead agent talks with you and hands work to a designer and a critic. It writes a Design Spec and glyph recipes rather than raw Bézier points; the engine builds the outlines from them and measures the result. The MCP server uses only the Python standard library. The API key is kept in the system keychain by the Rust shell.

**Packaging.** For the installers, the engine is frozen with PyInstaller together with FontForge and its libraries, and Tauri bundles it with the app. The release workflow builds Windows, macOS and Linux installers and signs the update bundles for the in-app updater.

## Layout

```
engine/fontforge/   submodule: upstream FontForge, pinned (engine, headless build)
sidecar/            Python engine on top of the `fontforge` module (RPC, MCP, AI agents)
sidecar/skills/     type design knowledge pack for the AI
app/                Tauri 2 + React application
shared/schema/      JSON Schema for commands and the glyph model
evals/              standard briefs for measuring AI output quality
scripts/windows/    FontForge build scripts for Windows (MSYS2)
scripts/unix/       FontForge build script for Linux and macOS
scripts/release/    release files: installer names, updater feed, Homebrew cask
sidecar/packaging/  PyInstaller spec that freezes the engine for the installers
docs/               architecture, tools and shortcuts, README images
```

## Build from source

```powershell
git clone --recurse-submodules https://github.com/bilicubestudio/bilicfont-editor.git
```

If you already cloned without submodules:

```powershell
git submodule update --init --recursive
```

1. **Build headless FontForge:** see [scripts/windows/README.md](scripts/windows/README.md) for Windows, or `scripts/unix/` for Linux and macOS.
2. **Run the app:** in `app/`, run `npm install`, then `npx tauri dev`. The engine runs from `sidecar/src` with the Python FontForge was built for (on Windows `C:\msys64\ucrt64\bin\python.exe` by default; set `BILIC_PYTHON` for another one).
3. **Run the tests:** `npm test` in `app/`, and `python -m pytest` in `sidecar/` with that same Python.

### Building the installers

The [Release workflow](.github/workflows/README.md#release-releaseyml) builds and publishes them when a version tag is pushed. To build the Windows installer locally after building FontForge:

```powershell
C:\msys64\ucrt64\bin\python.exe sidecar\packaging\build_engine.py   # needs pyinstaller, anthropic, fonttools and brotli in that Python
cd app
npx tauri build --bundles msi --config src-tauri/tauri.release.conf.json --config src-tauri/tauri.unsigned.conf.json
```

The installer is written to `app/src-tauri/target/release/bundle/msi/`.

## License

BilicFont Editor is free software under the [GNU General Public License v3.0 or later](LICENSE), the same license as FontForge, which it links against. Every release includes the complete corresponding source as a source archive. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists the bundled components and their licenses; their full license texts ship in each installer.
