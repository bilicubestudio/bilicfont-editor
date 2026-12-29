# Build FontForge headless di Windows (MSYS2)

Skrip di folder ini mem-build FontForge **tanpa GUI**, berupa `libfontforge` dan modul Python `fontforge`, dari submodule `engine/fontforge`. Hasilnya dipakai oleh sidecar Python.

## Persiapan (sekali saja)

1. Install MSYS2 dari <https://www.msys2.org/> ke lokasi default `C:\msys64`.
2. Buka **MSYS2 UCRT64** lalu update sampai tidak ada update lagi (shell mungkin minta ditutup lalu dibuka ulang):
   ```bash
   pacman -Syu
   ```
3. Pastikan submodule sudah ter-clone:
   ```powershell
   git submodule update --init --recursive
   ```

## Build

Dari PowerShell di root repo:

```powershell
.\scripts\windows\build-fontforge.ps1
```

Opsi:

| Opsi | Arti |
|---|---|
| `-DepsOnly` | hanya install dependensi lewat pacman |
| `-SkipDeps` | lewati install dependensi |
| `-Clean` | hapus folder build lalu konfigurasi ulang |
| `-DebugBuild` | build Debug (default Release) |
| `-MsysEnv MINGW64` | pakai MINGW64, bukan UCRT64 |
| `-MsysRoot <path>` | lokasi MSYS2 bila bukan `C:\msys64` |
| `-JunctionPath <path>` | lokasi junction tanpa spasi (default `D:\bilicfont`) |

**Kenapa ada junction?** Path repo (`D:\App Development\BilicFont-Editor`) mengandung spasi di folder induk `App Development`, dan build FontForge tidak tahan terhadap spasi di path. Jadi skrip membuat junction `D:\bilicfont` yang menunjuk ke folder repo lalu build dari sana. Junction hanya berupa tautan: menghapusnya (`Remove-Item D:\bilicfont`) tidak menghapus isi repo.

Bisa juga dijalankan langsung dari shell MSYS2 UCRT64, asalkan path-nya tanpa spasi:

```bash
cd /d/bilicfont && ./scripts/windows/build-fontforge.sh
```

## Hasil

| Lokasi | Isi |
|---|---|
| `build/fontforge-ucrt64/` | folder build CMake |
| `build/install-ucrt64/bin/` | `libfontforge.dll` dan DLL lain |
| `build/install-ucrt64/lib/python3.x/site-packages/` | modul `fontforge` dan `psMat` |

Di akhir build, `smoke_test.py` otomatis dijalankan. Tes ini membuat font, menggambar glyph, menjalankan `removeOverlap`/`addExtrema`/`stroke`, mengekspor OTF lalu membukanya lagi. Build dianggap berhasil kalau muncul `OK: headless FontForge smoke test passed`.

## Konfigurasi CMake yang dipakai

`-DENABLE_GUI=OFF -DENABLE_PYTHON_SCRIPTING=ON -DENABLE_PYTHON_EXTENSION=ON -DBUILD_SHARED_LIBS=ON -DENABLE_DOCS=OFF -DENABLE_LIBREADLINE=OFF`

Daftar dependensi mengikuti skrip build Windows resmi FontForge (`fontforge/fontforgebuilds`), dikurangi paket yang hanya dibutuhkan GUI (gtk3, gtkmm3, qt6).

## Update FontForge dari upstream

Submodule dipatok ke rilis `20251009`. Remote `upstream` sudah menunjuk ke `fontforge/fontforge`:

```powershell
cd engine\fontforge
git fetch upstream --tags
git checkout <tag-baru>
git push origin --tags
cd ..\..
git add engine/fontforge
git commit -m "Update FontForge ke <tag-baru>"
```
