# BilicFont Editor

A desktop font editor with a friendly UI and professional features.
It runs on a headless FontForge engine, uses Tauri + React for the UI, and integrates MCP so AI can design fonts directly inside the app.

> Status: **M4 – designkit & QA**. The app opens, edits, spaces, kerns, validates and exports fonts, and can build glyphs from a Design Spec.

## What works

- Font overview, glyph editor (bezier pen, layers, undo/redo), metrics and kerning, OpenType feature code, validation and fixes, export to OTF/TTF/WOFF/WOFF2/UFO, text preview.
- **Design** tab: a Design Spec (metrics, stems, contrast, width, aperture, spacing) with sliders. Glyphs with a recipe are rebuilt whenever a value changes.
  - Recipes combine parts from a library (`stem`, `bar`, `bowl`, `arch`, `diagonal`, `chevron`, `glyph` references, ...) with expressions such as `xheight + overshoot`. Fonts can define their own parts.
  - A dependency graph rebuilds dependent glyphs (`u` from `n`, `d` from `b`) and catches cycles. Locked glyphs are left alone.
  - The design is stored in the font's comment field, so it survives SFD and UFO saves. It is not written into exported fonts.
  - Starter recipes cover 29 Latin glyphs in three archetypes.
- `qa.report` measures stems, curve thickness, heights, overshoot, sidebearings, kinks and ink density against the spec (or against n/o/H/O), and scores each glyph.
- `render.proof` draws a proof sheet PNG: control glyphs on metric lines, spacing strings, a paragraph and the glyph set.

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
