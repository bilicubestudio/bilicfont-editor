# CI

## Engine (`engine.yml`)

Builds headless FontForge, runs `scripts/smoke_test.py` and the sidecar tests, and uploads the build as an artifact (kept 7 days).

| Platform | When it runs |
|---|---|
| Windows (MSYS2 UCRT64) | every push to `main` / PR that touches `engine/`, `scripts/`, `sidecar/` or the workflow |
| Linux (Ubuntu 24.04) | same |
| macOS | only by hand: **Actions → Engine → Run workflow**, tick **macos** |

macOS is manual because macOS runner minutes cost the most on private repositories. ccache is cached per platform so rebuilds after the first run are much faster.

## Access to the private engine submodule

`GITHUB_TOKEN` can only read this repository, not `errysn/fontforge-engine`. The workflow fetches the submodule with a **read-only deploy key**:

- public key: deploy key named `bilicfont-editor CI` on `errysn/fontforge-engine` (Settings → Deploy keys), write access off
- private key: Actions secret `ENGINE_DEPLOY_KEY` on `errysn/bilicfont-editor` (Settings → Secrets and variables → Actions)

To rotate it, generate a new key pair (`ssh-keygen -t ed25519 -N "" -f engine_key`), replace both, and delete the local key files.
