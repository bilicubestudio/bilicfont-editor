# BilicFont Editor

A desktop font editor with a friendly UI and professional features.
It runs on a headless FontForge engine, uses Tauri + React for the UI, and integrates MCP so AI can design fonts directly inside the app.

> Status: **M6 – AI Type Designer**. The app opens, edits, spaces, kerns, validates and exports fonts, builds glyphs from a Design Spec, lets AI apps work on open fonts over MCP, and has an in-app AI designer that takes a font through design stages with your approval at each one.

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
Every engine command is also an MCP tool, so AI apps get the same validation, undo history and live updates as the UI. Resources carry a type design skill pack (`skill://workflow`, `skill://type-fundamentals`, `skill://dsl-reference`, ...) and live font state (`bilic://fonts`, `bilic://font/{id}/designkit`); prompts start the main workflows (`design_new_font`, `critique_glyphs`, `space_font`).

- **Inside the app:** click **AI apps** and allow AI apps to connect. The engine then listens on `http://127.0.0.1:47811/mcp` and needs the access token shown in the dialog. The dialog has a ready-made `claude mcp add` command for Claude Code. Changes made by an AI app appear in the window as they happen, and Undo reverts them.
- **stdio** (Claude Desktop and other MCP apps): `python -m bilic_engine mcp` with `PYTHONPATH=sidecar/src`. While the app is open with AI access on, it works on the app's fonts. Otherwise it runs an engine of its own (`--standalone` forces that, `--connect` refuses to).

Only the Python standard library is used for the MCP server. The in-app AI designer uses the official `anthropic` SDK.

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
