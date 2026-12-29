<#
.SYNOPSIS
  Build FontForge headless + Python extension on Windows through MSYS2.

.DESCRIPTION
  Runs scripts/windows/build-fontforge.sh in an MSYS2 shell. If the repository
  path contains spaces, it first creates a directory junction without spaces
  (default D:\bilicfont) pointing at the repository and builds through it,
  because the FontForge build does not cope with spaces in paths.

.EXAMPLE
  .\scripts\windows\build-fontforge.ps1
.EXAMPLE
  .\scripts\windows\build-fontforge.ps1 -MsysEnv MINGW64 -Clean
.EXAMPLE
  .\scripts\windows\build-fontforge.ps1 -DepsOnly
#>
[CmdletBinding()]
param(
  [string]$MsysRoot = 'C:\msys64',
  [ValidateSet('UCRT64', 'MINGW64')]
  [string]$MsysEnv = 'UCRT64',
  [string]$JunctionPath = 'D:\bilicfont',
  [switch]$DepsOnly,
  [switch]$SkipDeps,
  [switch]$Clean,
  [switch]$DebugBuild
)

$ErrorActionPreference = 'Stop'

$bash = Join-Path $MsysRoot 'usr\bin\bash.exe'
if (-not (Test-Path $bash)) {
  throw "MSYS2 not found at $MsysRoot. Install it from https://www.msys2.org/ (or pass -MsysRoot)."
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$buildRoot = $repoRoot

if ($repoRoot.Contains(' ')) {
  if (Test-Path $JunctionPath) {
    $item = Get-Item $JunctionPath -Force
    $target = @($item.Target)[0]
    if ($item.LinkType -ne 'Junction' -or ((Resolve-Path $target).Path.TrimEnd('\') -ne $repoRoot.TrimEnd('\'))) {
      throw "$JunctionPath already exists and is not a junction to $repoRoot. Pass -JunctionPath with another path without spaces."
    }
  } else {
    if ($JunctionPath.Contains(' ')) { throw "-JunctionPath must not contain spaces." }
    Write-Host "==> Repository path has spaces; creating junction $JunctionPath -> $repoRoot"
    New-Item -ItemType Junction -Path $JunctionPath -Target $repoRoot | Out-Null
  }
  $buildRoot = $JunctionPath
}

$unixRoot = '/' + $buildRoot.Substring(0, 1).ToLower() + ($buildRoot.Substring(2) -replace '\\', '/')
$shArgs = @()
if ($DepsOnly)   { $shArgs += '--deps-only' }
if ($SkipDeps)   { $shArgs += '--skip-deps' }
if ($Clean)      { $shArgs += '--clean' }
if ($DebugBuild) { $shArgs += '--debug' }

$env:MSYSTEM = $MsysEnv
$env:CHERE_INVOKING = '1'
$env:MSYS2_PATH_TYPE = 'minimal'

Write-Host "==> Building in $buildRoot with MSYS2 $MsysEnv"
& $bash -lc "cd '$unixRoot' && ./scripts/windows/build-fontforge.sh $($shArgs -join ' ')"
if ($LASTEXITCODE -ne 0) { throw "FontForge build failed (exit $LASTEXITCODE)." }
