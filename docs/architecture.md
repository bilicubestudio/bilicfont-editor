# Rencana & Arsitektur: Font Editor Desktop (FontForge engine + Tauri UI + MCP)

## Context
Anda ingin aplikasi editor font desktop yang **UI-nya ramah pengguna** tetapi **fiturnya profesional**, dengan **FontForge sebagai mesin** di belakang layar (fork/vendoring source code-nya), dan **integrasi MCP** sehingga AI bisa membuat/menggenerate font langsung di aplikasi. Target: Windows, macOS, Linux. Pilihan yang sudah disepakati: **Tauri + React** untuk UI, AI lewat **MCP server + panel AI internal**.

Masalah yang diselesaikan: UI FontForge (GDraw) kuno dan sulit dipakai, padahal mesinnya sangat lengkap (bezier, hinting, OpenType, validasi, ekspor). Kita pisahkan mesin dari UI, lalu tambahkan lapisan AI.

## Arsitektur (3 proses, 1 sumber kebenaran)

```
┌──────────────────────────── Aplikasi (Tauri 2) ────────────────────────────┐
│  Frontend React + TypeScript (WebView)                                      │
│   • Font Overview (grid glyph)   • Glyph Editor (canvas bezier)             │
│   • Metrics & Kerning            • OpenType Features   • Preview teks       │
│   • Panel AI (chat + pratinjau perubahan)                                    │
│                 ▲ events (glyphChanged, fontSaved…)   │ commands             │
│  Rust core (Tauri): spawn & awasi sidecar, dialog file, keychain API key   │
└─────────────────┬───────────────────────────────────────────────────────────┘
                  │ JSON-RPC 2.0 (stdio / WebSocket localhost)
┌─────────────────▼──────────── Sidecar "engine" (Python) ────────────────────┐
│  Command Layer (satu registri perintah, undo/redo, event bus)               │
│     ├─ RPC adapter  → untuk UI                                               │
│     ├─ MCP adapter  → MCP server (stdio + Streamable HTTP localhost)         │
│     └─ AI agent     → loop Claude API memakai tool yang SAMA dengan MCP      │
│  Wrapper di atas modul `fontforge` / `psMat` (Python binding FontForge)     │
└─────────────────┬───────────────────────────────────────────────────────────┘
                  │ in-process
           libfontforge (C, fork FontForge, build headless tanpa GUI)
```

Prinsip kunci:
- **Sidecar = sumber kebenaran.** UI hanya menampilkan salinan data glyph (JSON) dan mengirim perintah. Perubahan dari AI (MCP atau panel) memancarkan event yang sama → UI langsung ter-update secara live.
- **Satu registri perintah** dipakai tiga adapter (UI, MCP, AI internal) → tidak ada duplikasi logika, semua aksi AI bisa di-undo.
- **Fork FontForge seminimal mungkin**: dijadikan git submodule, di-build dengan `ENABLE_GUI=OFF` + Python extension. Patch hanya bila perlu (mis. build Windows, fungsi yang belum terekspos ke Python). Ini memudahkan menarik update upstream.

## Komponen

### 1. `engine/fontforge` — fork FontForge
- Submodule dari fork GitHub Anda atas `fontforge/fontforge`.
- Build CMake headless: `-DENABLE_GUI=OFF -DENABLE_PYTHON_SCRIPTING=ON -DENABLE_PYTHON_EXTENSION=ON`.
- Windows: build via MSYS2/MinGW (cara resmi FontForge di Windows); macOS/Linux: CMake biasa. Dibangun di CI (GitHub Actions matrix 3 OS).

### 2. `sidecar/` — layanan Python
- Python 3.12, modul: `commands/` (registri perintah), `model/` (serialisasi glyph ⇄ JSON: contour, point on/off-curve, anchor, komponen, metrics), `rpc/`, `mcp_server/`, `agent/` (orchestrator, designer, critic), `designkit/` (Design Spec + DSL resep → outline), `qa/` (pengukuran metrik deterministik), `skills/` (skill pack Markdown), `render/` (render glyph/proof sheet ke PNG untuk umpan balik visual AI).
- MCP memakai SDK resmi `mcp` (FastMCP). Dua mode:
  - `engine --mcp-stdio`: diluncurkan Claude Desktop/Claude Code langsung.
  - Streamable HTTP di `127.0.0.1` (dengan token) → AI eksternal mengendalikan **instance aplikasi yang sedang terbuka**, perubahan terlihat live.
- AI internal: Anthropic Python SDK, model default `claude-opus-5-6` (opsi `claude-sonnet-5-6` untuk hemat), API key disimpan di OS keychain via Rust.
- Dikemas dengan PyInstaller sebagai binary sidecar Tauri (`externalBin`).

### 3. `app/` — Tauri 2 + React
- React + TypeScript + Vite, state: Zustand; UI kit: Radix/shadcn untuk tampilan bersih.
- **Glyph editor canvas** kustom (Canvas2D, nanti WebGL bila perlu): pen tool, seleksi titik/handle, smooth/corner, snap, guideline, layer background, zoom/pan, ruler.
- Tampilan pemula vs. pro: mode "Simple" menyembunyikan panel lanjutan (hinting, lookup OT), mode "Pro" membuka semuanya.

### 4. Tool MCP (juga dipakai AI internal)
| Kelompok | Contoh tool |
|---|---|
| Font | `create_font`, `open_font`, `save_font`, `get_font_info`, `set_font_info` (nama, em, ascent/descent) |
| Glyph | `list_glyphs`, `get_glyph`, `create_glyph`, `set_glyph_outline` (SVG path / daftar titik), `set_width`, `add_component` |
| Operasi | `transform`, `remove_overlap`, `simplify`, `add_extrema`, `correct_direction`, `expand_stroke`, `round_to_int` |
| Spacing | `set_sidebearings`, `set_kerning_pair`, `auto_kern`, `auto_width` |
| OpenType | `add_lookup`, `set_feature_code` (fea), `add_ligature` |
| Kualitas | `validate_font`, `autohint`, `render_glyph_png`, `render_text_png` |
| Ekspor | `generate_font` (OTF/TTF/WOFF2/UFO) |
| Workflow | `trace_image_to_glyph` (potrace), `derive_glyph_from` (mis. turunkan "b,d,p,q" dari "n,o") |

Tool tingkat rendah di atas tetap ada untuk koreksi manual, tetapi AI **tidak** menggenerate font dengan menggambar koordinat bezier mentah. Caranya dijelaskan di bagian berikut.

## Arsitektur AI Type Designer (inti agar hasilnya bagus)

### Kenapa AI selama ini gagal membuat font
1. **Menulis koordinat bezier mentah.** LLM buruk dalam geometri numerik presisi: kurva penyok, handle tidak sejajar, extrema tidak ada.
2. **Tidak melihat hasilnya.** Tanpa render, AI "menggambar dengan mata tertutup".
3. **Tidak konsisten antar glyph.** Setiap glyph dibuat terpisah, jadi lebar stem, x-height, overshoot dan kontras berbeda-beda. Font terlihat "tidak sekeluarga".
4. **Tidak punya pengetahuan type design.** Koreksi optis, overshoot, stress, spacing dan urutan kerja desainer huruf tidak diketahui atau tidak diterapkan.
5. **Satu langkah besar.** "Buatkan font A–Z" dalam satu prompt, tanpa tahap, tanpa kritik.

Solusinya ada lima lapis: **representasi parametrik**, **konstruksi modular**, **workflow bertahap**, **loop kritik visual + metrik**, dan **skill yang ditanamkan**.

### Lapis 1 — Representasi parametrik: AI menulis *resep*, mesin yang menggambar
AI mengisi **Design Spec** (parameter global) dan **resep glyph** dalam DSL (YAML/JSON). Modul `designkit` di sidecar mengubahnya secara deterministik menjadi outline lewat FontForge: skeleton → `expand_stroke` dengan pena/kontras → union → `remove_overlap` → `add_extrema` → `simplify` → `round_to_int`. Konsepnya mirip Metafont/Prototypo: geometri bersih dijamin mesin, AI cukup memutuskan *desainnya*.

```yaml
# design_spec.yaml (diisi AI, dapat diubah user lewat slider di UI)
upm: 1000
metrics: {cap: 700, xheight: 520, ascender: 740, descender: -210, overshoot: 12}
stems: {vertical: 88, horizontal: 74, round_extra: 6}   # horizontal lebih tipis = koreksi optis
contrast: 0.15          # 0 = monoline
stress_angle: 0         # 0 = vertikal (geometris), ~15–20 = humanis
terminals: flat         # flat | angled | ball | serif
serif: none             # none | bracketed | slab | hairline
width: normal           # condensed | normal | extended
aperture: open
```
```yaml
# resep glyph "n"
glyph: n
width: auto            # dihitung dari spacing
parts:
  - stem: {x: 0, from: baseline, to: xheight}
  - arch: {from: stem.top, to: stem2.top, peak: xheight+overshoot, join_depth: 0.55}
  - stem2: {x: counter_n, from: baseline, to: arch.end}
```

### Lapis 2 — Konstruksi modular (grafik ketergantungan glyph)
Glyph disusun dari **part bersama** (stem, bowl, arch, shoulder, serif, terminal, tail, diagonal). Mengubah satu part akan memperbarui semua glyph yang memakainya, sehingga konsistensi terjamin.
- `n` = stem + arch → `m`, `h`, `r`, `u` (n diputar)
- `o` = bowl → `c`, `e`, lalu `b d p q` = bowl + stem
- `H` = stem + crossbar → `E F L T I`; `O` → `C G Q D`
- `v` = diagonal → `w y`; `V`/`A` berbagi diagonal
- Diakritik = komponen + anchor (otomatis untuk ratusan glyph Latin Extended)

### Lapis 3 — Workflow bertahap (orchestrator, seperti desainer huruf profesional)
| Tahap | Keluaran | Gerbang |
|---|---|---|
| 1. Brief | penggunaan, mood, referensi gaya, cakupan karakter | user setuju |
| 2. Design Spec | parameter global (di atas) | proof "HOno" disetujui user |
| 3. Glyph kontrol | `H O n o v a e s g` (penentu karakter) | lolos critic + user |
| 4. Propagasi | lowercase → uppercase → angka → tanda baca, per grup konstruksi | QA otomatis |
| 5. Spacing | sidebearing metode kontrol (H/O/n/o, gaya Tracy) | proof kata |
| 6. Kerning | kelas kerning + pasangan penting, dicek di proof | proof pasangan |
| 7. OpenType & diakritik | fitur `kern`, `liga`, `mark`, komposit | validasi |
| 8. QA & Ekspor | `validate_font`, autohint, OTF/TTF/WOFF2 | laporan bersih |

Glyph yang sudah disetujui user bisa **dikunci** sehingga AI tidak mengubahnya lagi.

### Lapis 4 — Loop kritik: mata (vision) + penggaris (metrik)
Agen dibagi peran (sub-agent dengan tool yang sama):
- **Designer**: menulis spec dan resep.
- **Critic**: tidak menggambar; hanya menilai dan memberi daftar perbaikan spesifik.
- **Orchestrator**: menjalankan tahap, memutuskan lanjut atau ulang (maks. N iterasi per glyph).

Masukan untuk Critic:
- **Proof sheet render** (`render_proof`): glyph besar dengan garis metrik, string uji (`HOHOH nonon`, `hamburgefonstiv`, `Handgloves`), paragraf kecil untuk melihat "warna" teks, dan glyph berdampingan dengan tetangganya.
- **Laporan QA numerik** (`qa_report`, deterministik, tanpa AI): lebar stem terukur vs spec, deviasi x-height/cap, ada tidaknya overshoot pada huruf bulat, arah kontur, extrema hilang, titik berlebih, sudut patah (kink), kepadatan hitam per glyph (konsistensi warna), sidebearing dan rasio counter.
Critic menggabungkan keduanya ("stem `b` 96 vs spec 88; bowl `e` terlihat lebih gelap dari `o`") lalu Designer memperbaiki resep, bukan koordinat.

### Lapis 5 — Skill & prompt yang ditanamkan
Pengetahuan type design dikemas sebagai **skill pack** (file Markdown + contoh), dimuat sesuai tahap agar konteks tetap ringkas:

| Skill | Isi |
|---|---|
| `type-fundamentals` | anatomi huruf, overshoot (~1–3% em), koreksi optis (horizontal lebih tipis, bulat lebih besar, ink trap, sambungan menipis), stress, kontras |
| `style-archetypes` | resep parameter untuk geometric sans, grotesque, humanist sans, transitional serif, slab, monospace, rounded, display/script |
| `latin-construction` | resep tiap glyph Latin + grafik ketergantungan + kesalahan umum per glyph (`a`, `g`, `s`, `S`, `R`, `k` yang sulit) |
| `spacing-kerning` | metode Tracy/kontrol, kelas kerning, daftar pasangan prioritas |
| `critique-rubric` | rubrik penilaian Critic: konsistensi, ritme, warna, keterbacaan, karakter |
| `qa-checklist` | syarat teknis sebelum ekspor (validasi, hinting, nama, metrik vertikal) |
| `dsl-reference` | sintaks resep + contoh few-shot glyph yang sudah bagus |
| `color-fonts` | palet, layer warna, gradien, cadangan hitam-putih, kontras, format ekspor COLR v0/v1 dan SVG (M16) |

Prompt sistem untuk tiap peran (Designer/Critic/Orchestrator) mewajibkan: kerja bertahap, selalu render sebelum melanjutkan, menyebut angka terukur saat mengkritik, dan tidak pernah menyunting outline mentah kecuali untuk koreksi kecil.

**Skill yang sama dipakai di dalam dan luar aplikasi:**
- Panel AI internal: dimuat langsung oleh agen di sidecar.
- MCP: diekspos sebagai **MCP Resources** (`skill://type-fundamentals`, …) dan **MCP Prompts** (`design_new_font`, `critique_glyph`, `space_font`, `build_masters`, `color_glyphs`), sehingga Claude Desktop/Claude Code yang tersambung juga mendapat workflow dan pengetahuan yang sama.
- Opsional: dipaketkan sebagai Agent Skill (`SKILL.md`) untuk Claude Code.

### Lapis tambahan (opsional, fase lanjut)
- **Dari sketsa/gambar:** user mengunggah sketsa → `trace_image_to_glyph` (potrace) → AI membaca parameternya menjadi Design Spec, lalu meneruskan ke huruf lain.
- **Data proporsi dari font OFL:** ekstrak statistik (rasio x-height, lebar relatif tiap glyph, sidebearing) dari korpus font open-source berlisensi OFL sebagai acuan proporsi untuk setiap arketipe. Yang dipakai hanya angka statistik, bukan outline.
- **Interpolasi/variable font:** dua Design Spec (Light & Bold) → master FontForge → instance/variable font.

### Tambahan tool MCP untuk lapis ini
`get_design_spec` / `set_design_spec`, `define_part`, `set_glyph_recipe`, `build_glyphs` (bangun ulang berdasarkan grafik ketergantungan), `render_proof`, `qa_report`, `measure_glyph`, `lock_glyph`, `run_stage` (orchestrator).

Semua perubahan AI masuk undo stack dan ditampilkan sebagai diff visual (sebelum/sesudah) di panel AI untuk diterima atau ditolak.

## Struktur repo (monorepo)
```
fontapp/
  engine/fontforge/        # submodule fork
  sidecar/                 # Python: commands, rpc, mcp_server, agent, designkit, qa, render, tests
  sidecar/skills/          # skill pack Markdown + resep contoh (few-shot)
  evals/                   # brief standar + skrip penilaian kualitas AI
  app/                     # Tauri: src-tauri (Rust) + src (React)
  shared/schema/           # JSON Schema perintah & model glyph → generate tipe TS & Python
  .github/workflows/       # build FontForge + sidecar + installer 3 OS
```

## Tahapan (milestone)
- **M0 – Spike build (risiko terbesar):** build FontForge headless + modul Python di Win/mac/Linux di CI; sidecar kecil membuka .sfd/.otf dan mengembalikan JSON glyph.
- **M1 – Fondasi:** registri perintah, JSON-RPC, Tauri spawn sidecar, Font Overview + buka/simpan.
- **M2 – Glyph Editor:** canvas bezier lengkap, undo/redo, layer.
- **M3 – Fitur profesional:** metrics/kerning, OpenType features, hinting, validasi, ekspor, preview teks.
- **M4 – Designkit & QA:** Design Spec, DSL resep, part library, grafik ketergantungan, `qa_report`, `render_proof`, plus panel slider Design Spec di UI (berguna juga tanpa AI).
- **M5 – MCP server:** stdio + HTTP localhost, tools + resources (skill) + prompts, sinkron live dengan UI.
- **M6 – AI Type Designer:** orchestrator/designer/critic, skill pack v1 (mulai dari satu arketipe: geometric sans, lowercase + uppercase), panel chat dengan diff visual dan gerbang persetujuan per tahap. Arketipe lain menyusul.
- **M7 – Distribusi:** installer (MSI, DMG, AppImage/deb), code signing, auto-update.

## Catatan penting
- **Lisensi:** FontForge berlisensi GPLv3+. Karena aplikasi ini mendistribusikan dan menautkan FontForge, keseluruhan aplikasi juga harus didistribusikan di bawah lisensi kompatibel GPLv3 (source code terbuka). Penamaan & branding harus berbeda dari FontForge.
- **Windows** adalah platform build tersulit untuk FontForge; M0 harus membuktikannya dulu sebelum investasi UI besar.
- Ukuran installer akan didominasi Python + libfontforge (~80–150 MB).

## Verifikasi
- Unit test sidecar (pytest): setiap perintah dijalankan atas font contoh, hasil dibandingkan (round-trip JSON ⇄ fontforge, `validate_font` bersih).
- Test MCP: jalankan `engine --mcp-stdio` dengan MCP Inspector; daftarkan di Claude Desktop/Claude Code dan minta AI membuat glyph "A" → terlihat di UI.
- Test kualitas AI (eval set): 10–20 brief standar (mis. "geometric sans untuk logo", "humanist untuk teks panjang"). Tiap run diukur dengan `qa_report` (skor konsistensi stem/metrik, error validasi = 0) dan dinilai manusia memakai proof sheet. Dipakai untuk membandingkan versi prompt/skill agar perbaikannya terukur.
- Test designkit: resep golden menghasilkan outline yang stabil (snapshot test), tanpa self-intersection, extrema lengkap.
- Test E2E UI: Playwright/WebDriver pada build Tauri (buka font, edit titik, undo, ekspor OTF lalu muat ulang).
- CI matrix 3 OS menghasilkan installer yang bisa dijalankan.

## Langkah pertama setelah disetujui
Mulai **M0**: siapkan monorepo, tambahkan fork FontForge sebagai submodule, skrip build headless untuk Windows (MSYS2), dan sidecar minimal + test yang membuka font dan mengeluarkan JSON glyph.
