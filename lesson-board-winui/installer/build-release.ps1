$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$distDir = Join-Path $root "dist\LessonBoardStudio"
Remove-Item -Recurse -Force $distDir -ErrorAction SilentlyContinue

Write-Host "==> Publishing self-contained Release win-x64..." -ForegroundColor Cyan
dotnet publish -c Release -p:Platform=x64 -r win-x64 --self-contained true -o $distDir

# Unpackaged WinUI 3 with EnableMsixTooling=false omits .xbf and <AssemblyName>.pri from publish dir; copy them from Release bin
$relBin = Join-Path $root "bin\x64\Release\net10.0-windows10.0.19041.0\win-x64"
Get-ChildItem -Path $relBin -Filter "*.xbf" | Copy-Item -Destination $distDir -Force
Get-ChildItem -Path $relBin -Filter "*.pri" | Copy-Item -Destination $distDir -Force

# Bundle static ffmpeg.exe (prefer lighter essentials build if available)
$wingetPkgs = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
$realFfmpeg = Get-ChildItem -Path $wingetPkgs -Filter "ffmpeg.exe" -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match 'essentials' -and $_.Length -gt 20MB } | Select-Object -First 1
if (-not $realFfmpeg) {
    $realFfmpeg = Get-ChildItem -Path $wingetPkgs -Filter "ffmpeg.exe" -Recurse -ErrorAction SilentlyContinue |
        Sort-Object Length -Descending | Select-Object -First 1
}
if (-not $realFfmpeg) {
    $cmd = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
    if ($cmd) { $realFfmpeg = Get-Item $cmd.Source }
}
if ($realFfmpeg) {
    $ffDir = Join-Path $distDir "ffmpeg"
    New-Item -ItemType Directory -Force -Path $ffDir | Out-Null
    Copy-Item -Path $realFfmpeg.FullName -Destination (Join-Path $ffDir "ffmpeg.exe") -Force
    Write-Host ("==> Bundled FFmpeg ({0:N1} MB)" -f ($realFfmpeg.Length / 1MB)) -ForegroundColor Green
}

# Strip debug symbols
Get-ChildItem -Path $distDir -Filter "*.pdb" -Recurse | Remove-Item -Force -ErrorAction SilentlyContinue

# Locate makensis.exe
$makensis = (Get-Command makensis.exe -ErrorAction SilentlyContinue)?.Source
if (-not $makensis -and (Test-Path "C:\Program Files (x86)\NSIS\makensis.exe")) {
    $makensis = "C:\Program Files (x86)\NSIS\makensis.exe"
}
if (-not $makensis) {
    throw "makensis.exe not found. Install NSIS via: winget install NSIS.NSIS"
}

Write-Host "==> Compiling NSIS installer..." -ForegroundColor Cyan
& $makensis (Join-Path $PSScriptRoot "LessonBoardStudio.nsi")
Write-Host "==> Done! Outputs are in dist\" -ForegroundColor Green
