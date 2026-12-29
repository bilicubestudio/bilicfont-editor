"""M7: the engine behaves when frozen by PyInstaller, and the release files are built right."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from bilic_engine.commands.mcp_commands import _stdio_command
from bilic_engine.mcp import protocol

REPO = Path(__file__).resolve().parents[2]


def test_frozen_paths(monkeypatch, tmp_path):
    source = _stdio_command()
    assert source["args"] == ["-m", "bilic_engine", "mcp"] and source["env"]["PYTHONPATH"].endswith("src")
    assert (protocol.skills_dir() / "workflow.md").is_file()

    exe = tmp_path / "bilic-engine.exe"
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path / "_internal"), raising=False)
    monkeypatch.setattr(sys, "executable", str(exe))
    monkeypatch.delenv("BILIC_SKILLS_DIR", raising=False)
    assert _stdio_command() == {"command": str(exe), "args": ["mcp"], "env": {}}
    assert protocol.skills_dir() == tmp_path / "_internal" / "skills"


def test_release_files(tmp_path):
    art = tmp_path / "artifacts"
    files = {
        "bundle-windows/BilicFont Editor_0.7.0_x64_en-US.msi": "msi",
        "bundle-windows/BilicFont Editor_0.7.0_x64_en-US.msi.sig": "sig-win",
        "bundle-macos/dmg/BilicFont Editor_0.7.0_aarch64.dmg": "dmg",
        "bundle-macos/macos/BilicFont Editor.app.tar.gz": "tgz",
        "bundle-macos/macos/BilicFont Editor.app.tar.gz.sig": "sig-mac",
        "bundle-linux/appimage/BilicFont Editor_0.7.0_amd64.AppImage": "appimage",
        "bundle-linux/deb/BilicFont Editor_0.7.0_amd64.deb": "deb",
    }
    for rel, content in files.items():
        (art / rel).parent.mkdir(parents=True, exist_ok=True)
        (art / rel).write_text(content)
    out = tmp_path / "dist"
    subprocess.run([sys.executable, str(REPO / "scripts" / "release" / "make_release_files.py"), "--version", "0.7.0",
                    "--artifacts", str(art), "--out", str(out)], check=True, capture_output=True)
    names = sorted(p.name for p in out.iterdir())
    assert "BilicFont-Editor_0.7.0_aarch64.dmg" in names and "BilicFont-Editor_0.7.0_amd64.deb" in names
    assert all(" " not in n for n in names)
    latest = json.loads((out / "latest.json").read_text())
    assert latest["version"] == "0.7.0" and latest["pub_date"].endswith("Z")
    win = latest["platforms"]["windows-x86_64"]
    assert win["signature"] == "sig-win"
    assert win["url"] == "https://github.com/bilicubestudio/bilicfont-editor/releases/download/v0.7.0/BilicFont-Editor_0.7.0_x64_en-US.msi"
    assert latest["platforms"]["darwin-aarch64"]["url"].endswith("BilicFont-Editor_0.7.0_aarch64.app.tar.gz")
    assert "linux-x86_64" not in latest["platforms"]  # the AppImage had no signature
    cask = (tmp_path / "bilicfont-editor.rb").read_text()
    assert 'version "0.7.0"' in cask and 'app "BilicFont Editor.app"' in cask
    import hashlib

    assert hashlib.sha256(b"dmg").hexdigest() in cask
