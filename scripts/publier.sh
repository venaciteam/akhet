#!/bin/bash
# Fabrique Akhet pour Mac et l'envoie dans la publication GitHub, puis publie la version.
#
#   scripts/publier.sh            fabrique origin/main, envoie et publie
#   scripts/publier.sh --essai    fabrique et copie les fichiers, sans rien envoyer
#
# Le PC passe d'abord (scripts/publier.ps1) : il crée la version en brouillon, avec Akhet-Setup.exe, les paquets de
# mise à jour de Windows et le plugin Stream Deck. Ce script ajoute Akhet-macOS.dmg (téléchargement) et Akhet-macOS.zip
# (mise à jour automatique), puis publie quand tout est là : les copies installées ne voient que des versions complètes.
#
# La fabrication se fait dans une copie propre : AKHET_BUILD_DIR, sinon ~/Library/Caches/venacity-build/akhet.
set -euo pipefail

ATTENDUS="Akhet-Setup.exe Akhet.streamDeckPlugin releases.win.json Akhet-macOS.dmg Akhet-macOS.zip"
ESSAI=0
case "${1:-}" in
	"") ;;
	--essai) ESSAI=1 ;;
	*) echo "Option inconnue : $1" >&2; exit 2 ;;
esac

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
etape() { printf '\n[*] %s\n' "$1"; }
stop() { printf '\n[!] %s\n' "$1" >&2; exit 1; }

DEPOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="${AKHET_BUILD_DIR:-$HOME/Library/Caches/venacity-build/akhet}"
COPIE="$BASE/copie"
NOM="venaciteam/akhet"

etape "État du dépôt ($DEPOT)"
for c in git gh node swift; do command -v "$c" >/dev/null || stop "$c introuvable"; done
[ "$(uname -m)" = "arm64" ] || stop "ce Mac n'a pas de puce Apple : la version publiée est pour elles"
git -C "$DEPOT" fetch -q origin --tags
COMMIT="$(git -C "$DEPOT" rev-parse origin/main)"
if [ "$ESSAI" = 1 ]; then
	[ "$(git -C "$DEPOT" branch --show-current)" = main ] || COMMIT="$(git -C "$DEPOT" rev-parse HEAD)"
else
	[ -z "$(git -C "$DEPOT" status --porcelain)" ] || stop "modifications non commitées dans le dépôt local"
	[ "$(git -C "$DEPOT" rev-parse main)" = "$COMMIT" ] || stop "main local différent de origin/main"
fi
echo "    commit fabriqué : $(git -C "$DEPOT" log -1 --format='%h %s' "$COMMIT")"

etape "Copie propre dans $COPIE"
[ -d "$COPIE/.git" ] || { mkdir -p "$BASE"; git clone -q --no-checkout "$DEPOT" "$COPIE"; }
git -C "$COPIE" fetch -q "$DEPOT" "$COMMIT"
git -C "$COPIE" checkout -q --force --detach "$COMMIT"
git -C "$COPIE" clean -q -ffdx

etape "Version"
node "$COPIE/outils/version.mjs" --verifier
VERSION="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$COPIE/mac/Info.plist")"
ETIQUETTE="v$VERSION"
if [ "$ESSAI" = 0 ]; then
	[ "$(git -C "$DEPOT" rev-parse "$ETIQUETTE^{commit}" 2>/dev/null || true)" = "$COMMIT" ] \
		|| stop "l'étiquette $ETIQUETTE manque ou vise un autre commit : lancer d'abord scripts\\publier.ps1 sur le PC"
fi

etape "Fabrication"
AKHET_BUILD_DIR="$BASE" "$COPIE/mac/build.sh" --sans-installer
APP="$BASE/dist/Akhet.app"
# Le programme part en public : il ne doit pas contenir le dossier personnel de la machine qui l'a fabriqué.
if LC_ALL=C grep -aqF "$HOME" "$APP/Contents/MacOS/Akhet"; then stop "le programme contient le chemin $HOME : rien n'est envoyé"; fi

SORTIE="$(dirname "$BASE")/sorties/akhet-$VERSION"
rm -rf "$SORTIE" && mkdir -p "$SORTIE"
ditto -c -k --keepParent --norsrc "$APP" "$SORTIE/Akhet-macOS.zip"
IMAGE="$(mktemp -d)"
ditto "$APP" "$IMAGE/Akhet.app"
ln -s /Applications "$IMAGE/Applications"
hdiutil create -quiet -volname Akhet -srcfolder "$IMAGE" -format UDZO -ov "$SORTIE/Akhet-macOS.dmg"
rm -rf "$IMAGE"
ls -lh "$SORTIE"

if [ "$ESSAI" = 1 ]; then printf '\nEssai terminé, rien n est envoyé : %s\n' "$SORTIE"; exit 0; fi

etape "Publication $ETIQUETTE sur $NOM"
gh release upload "$ETIQUETTE" "$SORTIE/Akhet-macOS.dmg" "$SORTIE/Akhet-macOS.zip" -R "$NOM" --clobber
FICHIERS="$(gh release view "$ETIQUETTE" -R "$NOM" --json assets -q '.assets[].name')"
for f in $ATTENDUS; do
	printf '%s\n' "$FICHIERS" | grep -qx "$f" || stop "il manque $f : la version reste en brouillon"
done
gh release edit "$ETIQUETTE" -R "$NOM" --notes-file "$COPIE/notes/$ETIQUETTE.md" --draft=false --latest
printf '\nPubliée : https://github.com/%s/releases/tag/%s\n' "$NOM" "$ETIQUETTE"
