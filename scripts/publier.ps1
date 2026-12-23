# Fabrique la partie Windows d'Akhet et le plugin Stream Deck, et les envoie dans la publication GitHub.
#
#   .\scripts\publier.ps1             fabrique origin/main et envoie la version de windows\Cargo.toml
#   .\scripts\publier.ps1 -Essai      fabrique tout et copie les fichiers, sans rien envoyer (dernier commit local
#                                     si la branche n'est pas main)
#
# Deux machines : le PC d'abord (ce script, qui crée la version en brouillon), le Mac ensuite (scripts/publier.sh, qui
# ajoute ses fichiers et publie). Les copies installées ne voient donc une version que quand elle est complète.
#
# Avant : node outils\version.mjs X.Y.Z, notes\vX.Y.Z.md, commit sur main, push.
#
# Prérequis : Rust, Visual Studio Build Tools (C++), .NET 8 (pour vpk), Node.js, gh.
# La fabrication se fait dans une copie propre, hors du dépôt : $env:AKHET_BUILD_DIR s'il existe, sinon
# $env:VENACITY_BUILD\akhet, sinon %LOCALAPPDATA%\venacity-build\akhet.
# Fichiers produits : sorties\akhet-<version>\, à côté de la copie propre.
param([switch]$Essai)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:USERPROFILE\.dotnet\tools;$env:PATH"
$vpkVersion = '1.2.161'           # même version que la bibliothèque velopack (Cargo.lock)
$Versions = 'venaciteam/akhet'    # même adresse que DEPOT dans windows\src\maj.rs ; doit être public
$packId = 'AkhetApp'              # dossier d'installation %LOCALAPPDATA%\AkhetApp ; les réglages sont dans %APPDATA%\Akhet
function Etape($t) { Write-Host "`n[*] $t" -ForegroundColor Cyan }
function Alerte($t) { Write-Host "    !! $t" -ForegroundColor Yellow }
function Arreter($t) { Write-Host "`n[!] $t" -ForegroundColor Red; exit 1 }
function Verifier($quoi) { if ($LASTEXITCODE -ne 0) { Arreter "$quoi a échoué (code $LASTEXITCODE)" } }

$Depot = Split-Path -Parent $PSScriptRoot
# Aussi lue dans les réglages de l'utilisateur : un programme ouvert avant qu'elle soit posée ne l'a pas.
$Racine = if ($env:VENACITY_BUILD) { $env:VENACITY_BUILD } else { [Environment]::GetEnvironmentVariable("VENACITY_BUILD", "User") }
if (-not $Racine) { $Racine = Join-Path $env:LOCALAPPDATA "venacity-build" }
$Base = if ($env:AKHET_BUILD_DIR) { $env:AKHET_BUILD_DIR } else { Join-Path $Racine "akhet" }
$Cible = Join-Path $Base "copie"

Etape "Outils"
foreach ($c in "git", "gh", "cargo", "dotnet", "npm") {
    if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Arreter "$c introuvable (prérequis : Rust, Build Tools C++, .NET 8, Node.js, gh)." }
}
if (-not $Essai) {
    $vis = gh repo view $Versions --json visibility --jq .visibility
    if ($vis -ne 'PUBLIC') { Arreter "$Versions est introuvable ou n'est pas public : Akhet ne pourrait pas y lire ses mises à jour." }
}

Etape "État du dépôt ($Depot)"
$enLigne = @(git -C $Depot remote) -contains 'origin'
if (-not $enLigne -and -not $Essai) { Arreter "le dépôt n'est pas encore sur GitHub." }
$probleme = @()
if (git -C $Depot status --porcelain) { $probleme += "modifications non commitées dans le dépôt local" }
if ($enLigne) {
    git -C $Depot fetch -q origin --tags; Verifier "git fetch"
    $Commit = git -C $Depot rev-parse origin/main; Verifier "git rev-parse"
    if ([int](git -C $Depot rev-list --count "origin/main..main") -gt 0) { $probleme += "main a des commits non poussés" }
}
if (-not $enLigne -or ($Essai -and (git -C $Depot branch --show-current) -ne 'main')) {
    $Commit = git -C $Depot rev-parse HEAD; Verifier "git rev-parse"
}
if ($probleme) {
    $texte = $probleme -join " ; "
    if ($Essai) { Alerte "$texte (ignoré en essai)" } else { Arreter "$texte. Pousser d'abord : la version publiée est origin/main." }
}
Write-Host "    commit fabriqué : $(git -C $Depot log -1 --format='%h %s' $Commit)"

Etape "Copie propre dans $Cible"
if (-not (Test-Path (Join-Path $Cible ".git"))) {
    New-Item -ItemType Directory -Force (Split-Path $Cible) | Out-Null
    git clone -q --no-checkout -c core.autocrlf=false $Depot $Cible; Verifier "git clone"
}
git -C $Cible fetch -q $Depot $Commit; Verifier "git fetch (copie)"
git -C $Cible checkout -q --force --detach $Commit; Verifier "git checkout"
git -C $Cible clean -q -ffdx -e node_modules; Verifier "git clean"
Set-Location (Join-Path $Cible "windows")
$env:CARGO_TARGET_DIR = Join-Path $Base "target"

Etape "Version"
$Version = ((cargo metadata --no-deps --format-version 1 | ConvertFrom-Json).packages | Where-Object name -eq 'akhet').version
$Etiquette = "v$Version"
$Notes = Join-Path $Cible "notes\$Etiquette.md"
Write-Host "    $Etiquette, notes : $(Test-Path $Notes)"
if (-not $Essai -and -not (Test-Path $Notes)) { Arreter "notes de version manquantes : $Notes" }

node ..\outils\version.mjs --verifier; Verifier "numéros de version"

# Les compilateurs écrivent dans le programme les chemins des sources (messages d'erreur internes) : le dossier
# personnel devient /home, la copie de fabrication /build. rustc d'abord, puis le compilateur C (bibliothèque TLS).
$Perso = [Environment]::GetFolderPath("UserProfile")
$Copie = (Resolve-Path $Cible).Path
$env:CARGO_ENCODED_RUSTFLAGS = ("--remap-path-prefix=$Perso=/home", "--remap-path-prefix=$Copie=/build") -join [char]0x1f
$env:CL = "/d1trimfile:$Perso\ $env:CL".Trim()

Etape "Vérifications"
cargo clippy --all-targets --locked -- -D warnings; Verifier "clippy"
cargo test --locked; Verifier "tests"

Etape "Compilation"
# Sans la fonction « essai-maj » : elle laisserait choisir une autre source de mises à jour.
cargo build --release --locked; Verifier "compilation"
# Octet pour octet (Latin-1) : les chemins y sont écrits en ASCII.
$Contenu = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes("$env:CARGO_TARGET_DIR\release\Akhet.exe"))
foreach ($c in $Perso, ($Perso -replace '\\', '/'), $Copie, ($Copie -replace '\\', '/')) {
    $n = [regex]::Matches($Contenu, [regex]::Escape($c), "IgnoreCase").Count
    if ($n) { Arreter "« $c » figure $n fois dans le programme : chemins de la machine non retirés" }
}

Etape "Plugin Stream Deck"
Push-Location (Join-Path $Cible "streamdeck")
npm ci --no-audit --no-fund; Verifier "npm ci"
npm ci --no-audit --no-fund --omit=dev --prefix city.vena.akhet.sdPlugin; Verifier "npm ci (plugin)"
npm test; Verifier "tests du plugin"
npm run validate; Verifier "validation du plugin"
npm run pack; Verifier "paquet du plugin"
# Le paquet laisse des fichiers de côté (.sdignore) : l'essayer tel qu'il sera installé.
$ouvert = Join-Path $Base "plugin-ouvert"
if (Test-Path $ouvert) { Remove-Item -Recurse -Force $ouvert }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path "dist\city.vena.akhet.streamDeckPlugin").Path, $ouvert)
$env:AKHET_PLUGIN = Join-Path $ouvert "city.vena.akhet.sdPlugin"
node --test tests/integration.test.mjs; Verifier "essai du paquet"
Remove-Item Env:AKHET_PLUGIN
Pop-Location

Etape "Installateur Velopack"
if (-not (dotnet tool list -g | Select-String -Pattern "^vpk\s+$([regex]::Escape($vpkVersion))\b")) {
    dotnet tool update -g vpk --version $vpkVersion; Verifier "installation de vpk"
}
$dist = "$env:CARGO_TARGET_DIR\dist"; $releases = "$env:CARGO_TARGET_DIR\releases"
foreach ($d in $dist, $releases) {
    if (Test-Path $d) { Remove-Item -Recurse -Force $d }
    New-Item -ItemType Directory -Force $d | Out-Null
}
Copy-Item "$env:CARGO_TARGET_DIR\release\Akhet.exe" $dist
Copy-Item ..\LICENSE "$dist\LICENSE.txt"
node ..\outils\licences.mjs "$dist\LICENCES-TIERCES.txt"; Verifier "licences des bibliothèques"
if (-not $Essai) {
    # Paquets de mise à jour partielle : télécharger la version précédente (la première n'en a pas).
    $precedente = @(gh release list --repo $Versions --exclude-drafts --limit 1 --json tagName | ConvertFrom-Json)
    Verifier "lecture des publications précédentes"
    if ($precedente.Count -gt 0) {
        vpk download github --repoUrl "https://github.com/$Versions" --token (gh auth token) --outputDir $releases
        Verifier "téléchargement de la version précédente"
    }
}
$notesVersion = @(); if (Test-Path $Notes) { $notesVersion += '--releaseNotes', $Notes }
vpk pack --packId $packId --packVersion $Version --packDir $dist --mainExe Akhet.exe --packTitle Akhet `
    --packAuthors Venacity --icon ..\assets\logo\akhet.ico --runtime win10.0.19041-x64 @notesVersion --outputDir $releases
Verifier "vpk pack"

$Sortie = Join-Path (Split-Path $Base) "sorties\akhet-$Version"
if (Test-Path $Sortie) { Remove-Item -Recurse -Force $Sortie }
New-Item -ItemType Directory -Force $Sortie | Out-Null
Copy-Item "$releases\$packId-win-Setup.exe" "$Sortie\Akhet-Setup.exe"
Copy-Item (Join-Path $Cible "streamdeck\dist\city.vena.akhet.streamDeckPlugin") "$Sortie\Akhet.streamDeckPlugin"
Get-ChildItem $Sortie | ForEach-Object { Write-Host ("    {0}  {1:N1} Mo" -f $_.Name, ($_.Length / 1MB)) }

if ($Essai) { Write-Host "`nEssai terminé, rien n'est envoyé : $Sortie" -ForegroundColor Green; exit 0 }

Etape "Brouillon $Etiquette sur $Versions"
git -C $Depot rev-parse -q --verify "refs/tags/$Etiquette" | Out-Null
if ($LASTEXITCODE -ne 0) { git -C $Depot tag $Etiquette $Commit; Verifier "git tag" }
if ((git -C $Depot rev-parse "$Etiquette^{commit}") -ne $Commit) { Arreter "l'étiquette $Etiquette existe déjà sur un autre commit" }
git -C $Depot push origin "refs/tags/$Etiquette"; Verifier "git push de l'étiquette"
# Sans --publish : la version reste en brouillon jusqu'à l'envoi des fichiers du Mac.
vpk upload github --repoUrl "https://github.com/$Versions" --token (gh auth token) `
    --outputDir $releases --tag $Etiquette --releaseName "Akhet $Version"
Verifier "vpk upload"
# Noms fixes du README et du site. Les mises à jour n'utilisent que les paquets (.nupkg) et releases.win.json.
gh release upload $Etiquette "$Sortie\Akhet-Setup.exe" "$Sortie\Akhet.streamDeckPlugin" --repo $Versions --clobber
Verifier "envoi des fichiers"
$fichiers = (gh release view $Etiquette --repo $Versions --json assets | ConvertFrom-Json).assets.name
foreach ($f in "$packId-win-Setup.exe", "$packId-win-Portable.zip") {
    if ($fichiers -contains $f) { gh release delete-asset $Etiquette $f --repo $Versions --yes; Verifier "suppression de $f" }
}
Write-Host "`nBrouillon prêt. Reste à lancer scripts/publier.sh sur le Mac, sur le même commit : il publie." -ForegroundColor Green
