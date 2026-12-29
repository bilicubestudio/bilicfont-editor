# CI

## Engine (`engine.yml`)

Builds headless FontForge, runs `scripts/smoke_test.py` and the sidecar tests, and uploads the build as an artifact (kept 7 days).

| Platform | When it runs |
|---|---|
| Windows (MSYS2 UCRT64) | every push to `main` / PR that touches `engine/`, `scripts/`, `sidecar/` or the workflow |
| Linux (Ubuntu 24.04) | same |
| macOS | only by hand: **Actions → Engine → Run workflow**, tick **macos** |

macOS is manual because macOS runner minutes cost the most on private repositories. ccache is cached per platform so rebuilds after the first run are much faster.

The `engine/fontforge` submodule is upstream FontForge (`github.com/fontforge/fontforge`), pinned to the commit recorded in this repository, so no credential is needed to fetch it.

## App (`app.yml`)

Type-checks and builds the React UI on every change under `app/`.

## Release (`release.yml`)

Builds the installers and publishes a GitHub release.

| Job | Runner | Output |
|---|---|---|
| Windows | `windows-latest` | `.msi` (plus `.msi.sig` for the updater) |
| Linux | `ubuntu-22.04` | `.AppImage` (plus `.sig`), `.deb` |
| macOS | `macos-latest` (Apple silicon) | `.dmg`, `.app.tar.gz` (plus `.sig`) |

Each job builds FontForge, freezes the engine with PyInstaller (`sidecar/packaging/build_engine.py`, which also smoke-tests the frozen engine and collects the license texts of everything it bundles), and runs `tauri build` with `app/src-tauri/tauri.release.conf.json`, which adds the frozen engine to the bundle.

**To release:** bump the version in `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml`, `app/package.json`, `sidecar/pyproject.toml` and `sidecar/src/bilic_engine/__init__.py`, commit, then push an annotated tag whose message becomes the release notes:

```sh
git tag -a v0.7.0 -m "What changed in this version"
git push origin v0.7.0
```

The publish job then creates the release with the installers, a source archive (`bilicfont-editor-<version>-source.tar.gz`, the app plus the FontForge revision, as the GPL requires), `latest.json` for the in-app updater, and pushes the updated cask to `bilicubestudio/homebrew-tap`.

**Test build:** Actions → Release → Run workflow. Installers are kept as workflow artifacts and nothing is published; tick **macos** to include macOS.

### Secrets

All are optional; without them the release still builds, unsigned.

| Secret | Purpose |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Signs updates. Without it installed copies cannot auto-update. Its public key must be in `plugins.updater.pubkey` of `tauri.conf.json`. |
| `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD` | Authenticode certificate (`.pfx`, base64) and its password. Signs the engine, the app and the MSI. |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` | Developer ID Application certificate (`.p12`, base64), its password and identity name. Without them the app is ad-hoc signed and Gatekeeper warns on first launch. |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Notarization (Apple ID, app-specific password, team). |
| `HOMEBREW_TAP_TOKEN` | Fine-grained token with *Contents: read and write* on `bilicubestudio/homebrew-tap`. |

Add them under Settings → Secrets and variables → Actions, for example `Get-Content -Raw key.file | gh secret set NAME --repo bilicubestudio/bilicfont-editor`.

### Updates

The app checks `https://github.com/bilicubestudio/bilicfont-editor/releases/latest/download/latest.json` a few seconds after it starts, and **Version** in the status bar checks by hand. GitHub only serves release files of a public repository without signing in, so automatic updates and the Homebrew cask work once this repository is public.
