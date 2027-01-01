<p align="center">
  <img src="docs/images/logo.svg" alt="BilicFont Editor logo" width="112">
</p>

<h1 align="center">BilicFont Editor</h1>

<p align="center">A desktop font editor with a friendly interface and professional tools.</p>

BilicFont Editor works like a modern drawing app, with a pen, live corners and snapping, and it keeps the depth of a professional font editor: masters and variable fonts, kerning, hinting, OpenType features, colour fonts and CID-keyed fonts. It runs on a headless [FontForge](https://fontforge.org) engine, with a Tauri + React interface on top. Every engine command is also available to AI apps over MCP, and a built-in AI designer can take a font from brief to review, with your approval at every stage.

**Latest release: [0.13.0](https://github.com/bilicubestudio/bilicfont-editor/releases/tag/v0.13.0)**, for Windows, macOS and Linux.

## Screenshots

**Start page**

![The start page: new font, open font and recent fonts](docs/images/start-page.jpg)

**Glyphs**: the font's glyphs as cards, with the glyph and font panels beside them. The font shown is Bullia Rosta.

![The glyph grid of the font Bullia Rosta](docs/images/glyph-grid.jpg)

**Glyph editor**: the outline with its points and handles, the tool rail, the editor bar, side panels, and a preview strip below.

![The glyph editor with the letter a of Bullia Rosta and all its points selected](docs/images/glyph-editor.jpg)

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

## What's new in 0.13.0

- **Colour fonts**: palettes, gradient layers, COLR v0/v1 and SVG glyphs.
- **Much more of FontForge's toolset** inside the app: Font Info and Glyph Info, Element › Style, transforms and metrics for many glyphs at once, references, find and replace shapes, contour and point clean-ups, layers.
- **Fonts and families**: merge, compare and interpolate; import outlines into many glyphs; TTC collections; proofs and printing.
- **Hinting and tables**: manual hints, TrueType instructions, grid fit; vertical metrics and kerning; MATH, BASE and JSTF.
- **CID-keyed fonts**, including convert and flatten by a Unicode CMap.
- **Editor**: snapping like a drawing app, live ink traps, QA marks, Preferences and a Warnings window.

The [release notes](https://github.com/bilicubestudio/bilicfont-editor/releases/tag/v0.13.0) have the whole list.

## AI designer (in the app)

Click **AI designer** in the toolbar to open the panel beside the font. Describe the font you want; Claude works through the stages **Brief, Spec, Control glyphs, Lowercase, Uppercase, Spacing, Review**:

- A lead designer talks with you and runs the stages. It hands work to a **designer**, which writes the Design Spec and recipes, and to a **critic**, which judges proofs and QA numbers and answers with a verdict. All three use the engine's commands, so every change shows in the window as it happens and can be undone.
- At the end of each stage you get a review card: Design Spec changes, before/after outlines for every changed glyph, before/after proofs and the QA score. **Approve** (optionally locking the stage's glyphs), **Request changes** with a note, or **Discard stage**, which restores the font to the start of the stage as one undoable step.
- Version 1 covers Latin lowercase and uppercase in sans styles, with geometric sans as the focus.
- Settings: model (Claude Opus 5.6 by default, Claude Sonnet 5.6) and effort. Claude Opus 5.6 requires an organization that allows 30-day data retention.
- The Anthropic API key is entered in the panel and stored in the OS keychain (Windows Credential Manager, macOS Keychain, Secret Service). `ANTHROPIC_API_KEY` also works.
- For development and UI tests without a key, set `BILIC_AGENT_SCRIPT` to a JSON file of scripted model turns before starting the app.

## AI apps (MCP)

Every engine command is also an MCP tool, so AI apps get the same validation, undo history and live updates as the interface. Resources carry a type design skill pack (`skill://workflow`, `skill://type-fundamentals`, `skill://dsl-reference`, `skill://masters-interpolation`, `skill://color-fonts`, ...) and live font state (`bilic://fonts`, `bilic://font/{id}/designkit`). Prompts start the main workflows (`design_new_font`, `critique_glyphs`, `space_font`, `build_masters`, `color_glyphs`). Saving, opening and exporting files stay with you.

- **Inside the app:** click **AI apps** and allow AI apps to connect. The engine then listens on `http://127.0.0.1:47811/mcp` and needs the access token shown in the dialog. The dialog has a ready-made `claude mcp add` command for Claude Code. Changes made by an AI app appear in the window as they happen, and Undo reverts them.
- **stdio** (Claude Desktop and other MCP apps): the installed engine, `<app resources>/engine/bilic-engine mcp`, or `python -m bilic_engine mcp` with `PYTHONPATH=sidecar/src` from source. The **AI apps** dialog shows the exact command. While the app is open with AI access on, it works on the app's fonts. Otherwise it runs an engine of its own (`--standalone` forces that, `--connect` refuses to).

Only the Python standard library is used for the MCP server. The in-app AI designer uses the official `anthropic` SDK.

## How it is built

- **Interface:** Tauri 2 (Rust) with React and TypeScript.
- **Engine:** a Python service on top of FontForge's `fontforge` module, built headless, with fontTools for variable fonts and colour tables. The app talks to it over JSON-RPC on stdio; AI apps reach the same commands over MCP.
- **AI designer:** three agents (lead, designer, critic) on the engine's commands, using the `anthropic` SDK.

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
