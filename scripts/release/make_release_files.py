"""Prepare a release: rename the installers, write latest.json for the updater and the Homebrew cask.

    python scripts/release/make_release_files.py --version 0.7.0 --artifacts DIR --out DIR \
        [--repo bilicubestudio/bilicfont-editor] [--notes FILE]

DIR holds the bundles the build jobs uploaded (any folder layout). Installers are copied
to OUT with space-free names, so their GitHub download URLs are predictable, together
with each updater signature (.sig), latest.json and bilicfont-editor.rb (the cask).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

# updater platform key -> (pattern of the updater bundle, file name in the release)
UPDATER = {
    "windows-x86_64": ("*.msi", "BilicFont-Editor_{v}_x64_en-US.msi"),
    "darwin-aarch64": ("*.app.tar.gz", "BilicFont-Editor_{v}_aarch64.app.tar.gz"),
    "linux-x86_64": ("*.AppImage", "BilicFont-Editor_{v}_amd64.AppImage"),
}
# installers that are not updater bundles
EXTRA = {
    "*.dmg": "BilicFont-Editor_{v}_aarch64.dmg",
    "*.deb": "BilicFont-Editor_{v}_amd64.deb",
}

CASK = """cask "bilicfont-editor" do
  version "{version}"
  sha256 "{sha256}"

  url "https://github.com/{repo}/releases/download/v#{{version}}/BilicFont-Editor_#{{version}}_aarch64.dmg"
  name "BilicFont Editor"
  desc "Desktop font editor on a headless FontForge engine"
  homepage "https://github.com/{repo}"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: ">= :monterey"

  app "BilicFont Editor.app"

  zap trash: [
    "~/Library/Application Support/com.bilicfont.editor",
    "~/Library/Caches/com.bilicfont.editor",
    "~/Library/Preferences/com.bilicfont.editor.plist",
    "~/Library/WebKit/com.bilicfont.editor",
  ]
end
"""


def find_one(root: Path, pattern: str) -> Path | None:
    hits = sorted(p for p in root.rglob(pattern) if p.is_file())
    return hits[0] if hits else None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True)
    ap.add_argument("--artifacts", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--repo", default="bilicubestudio/bilicfont-editor")
    ap.add_argument("--notes", type=Path)
    args = ap.parse_args()
    v, out = args.version, args.out
    out.mkdir(parents=True, exist_ok=True)
    base = f"https://github.com/{args.repo}/releases/download/v{v}"

    platforms = {}
    for key, (pattern, name) in UPDATER.items():
        src = find_one(args.artifacts, pattern)
        if src is None:
            print(f"skip {key}: no {pattern}")
            continue
        dest = out / name.format(v=v)
        shutil.copy2(src, dest)
        sig = src.with_name(src.name + ".sig")
        if sig.is_file():
            shutil.copy2(sig, dest.with_name(dest.name + ".sig"))
            platforms[key] = {"signature": sig.read_text(encoding="utf-8").strip(), "url": f"{base}/{dest.name}"}
            if key == "windows-x86_64":
                platforms["windows-x86_64-msi"] = platforms[key]
        else:
            print(f"warning: {src.name} has no updater signature; {key} gets no automatic update")
        print(f"{key}: {dest.name}")

    dmg = None
    for pattern, name in EXTRA.items():
        src = find_one(args.artifacts, pattern)
        if src is None:
            print(f"skip: no {pattern}")
            continue
        dest = out / name.format(v=v)
        shutil.copy2(src, dest)
        if pattern == "*.dmg":
            dmg = dest
        print(f"installer: {dest.name}")

    if platforms:
        notes = args.notes.read_text(encoding="utf-8").strip() if args.notes and args.notes.is_file() else ""
        latest = {
            "version": v,
            "notes": notes or f"BilicFont Editor {v}",
            "pub_date": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "platforms": platforms,
        }
        (out / "latest.json").write_text(json.dumps(latest, indent=2) + "\n", encoding="utf-8")
        print(f"latest.json: {', '.join(platforms)}")
    if dmg:
        sha = hashlib.sha256(dmg.read_bytes()).hexdigest()
        (out.parent / "bilicfont-editor.rb").write_text(CASK.format(version=v, sha256=sha, repo=args.repo), encoding="utf-8")
        print("cask: bilicfont-editor.rb")


if __name__ == "__main__":
    main()
