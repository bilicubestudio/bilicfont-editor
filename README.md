# BilicFont Editor

Editor font desktop dengan UI yang ramah pengguna dan fitur profesional.
Mesinnya FontForge (headless), UI-nya Tauri + React, dan ada integrasi MCP agar AI bisa menyusun font langsung di aplikasi.

> Status: **M0 – spike build**. Belum ada aplikasi yang bisa dijalankan.

## Struktur

```
engine/fontforge/   submodule: mirror privat FontForge (mesin, build headless)
sidecar/            layanan Python di atas modul `fontforge` (RPC, MCP, agen AI)
sidecar/skills/     skill pack pengetahuan type design untuk AI
app/                aplikasi Tauri 2 + React (M1)
shared/schema/      JSON Schema perintah & model glyph
evals/              brief standar untuk mengukur kualitas AI
scripts/windows/    skrip build FontForge di Windows (MSYS2)
docs/               dokumen arsitektur
```

## Clone

```powershell
git clone --recurse-submodules https://github.com/errysn/bilicfont-editor.git
```

Kalau sudah ter-clone tanpa submodule:

```powershell
git submodule update --init --recursive
```

## Build FontForge headless di Windows

Lihat [scripts/windows/README.md](scripts/windows/README.md).

## Lisensi

FontForge berlisensi GPLv3+. Aplikasi ini menautkan FontForge, jadi ketika didistribusikan harus memakai lisensi yang kompatibel dengan GPLv3, dan penerimanya berhak mendapat source code-nya.
