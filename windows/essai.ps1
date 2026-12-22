# Fabrique Akhet et ouvre une version d'essai, à part de celle installée par Akhet-Setup.exe.
#
#   .\windows\essai.ps1                 tests, fabrication, copie dans sorties\Akhet (essai), ouverture
#   .\windows\essai.ps1 -SansOuvrir     s'arrête après la fabrication
#
# Fabrication hors du dépôt : $env:AKHET_BUILD_DIR s'il existe, sinon $env:VENACITY_BUILD\akhet, sinon
# %LOCALAPPDATA%\venacity-build\akhet. Une version d'essai ne se met pas à jour toute seule.
param([switch]$SansOuvrir)

$ErrorActionPreference = 'Stop'
$Racine = if ($env:VENACITY_BUILD) { $env:VENACITY_BUILD } else { [Environment]::GetEnvironmentVariable("VENACITY_BUILD", "User") }
if (-not $Racine) { $Racine = Join-Path $env:LOCALAPPDATA "venacity-build" }
$Cible = if ($env:AKHET_BUILD_DIR) { $env:AKHET_BUILD_DIR } else { Join-Path $Racine "akhet" }
$env:CARGO_TARGET_DIR = Join-Path $Cible "target"

Push-Location $PSScriptRoot
try {
    Write-Host "Tests…"
    cargo test --locked --quiet
    if ($LASTEXITCODE -ne 0) { throw "Les tests ont échoué." }
    Write-Host "Fabrication…"
    cargo build --release --locked --quiet
    if ($LASTEXITCODE -ne 0) { throw "La fabrication a échoué." }
} finally {
    Pop-Location
}
$Exe = Join-Path $env:CARGO_TARGET_DIR "release\Akhet.exe"
Write-Host ("Fabriqué : {0} ({1:N1} Mo)" -f $Exe, ((Get-Item $Exe).Length / 1MB))
if ($SansOuvrir) { return }

$Dossier = Join-Path (Split-Path $Cible) "sorties\Akhet (essai)"
New-Item -ItemType Directory -Force $Dossier | Out-Null
$Essai = Join-Path $Dossier "Akhet.exe"
# Seulement la copie d'essai : une version installée n'est pas touchée.
Get-Process Akhet -ErrorAction SilentlyContinue | Where-Object Path -eq $Essai | Stop-Process -Force
Start-Sleep -Milliseconds 500
Copy-Item $Exe $Essai -Force
# Par l'Explorateur, pour que l'appli tourne hors de tout terminal.
Start-Process explorer.exe -ArgumentList "`"$Essai`""
Write-Host "Ouvert : $Essai"
