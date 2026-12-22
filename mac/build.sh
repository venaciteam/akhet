#!/bin/bash
# Construit Akhet.app, l'installe dans /Applications et l'ouvre.
#
#   mac/build.sh                    tests, fabrication, installation, ouverture
#   mac/build.sh --sans-installer   s'arrête après la fabrication
#   mac/build.sh --essai-maj        accepte AKHET_MAJ_SOURCE (essais de mise à jour) ; jamais pour une version publiée
#
# Pas d'Xcode requis pour fabriquer : les Command Line Tools suffisent (les tests, eux, demandent Xcode et sont
# sautés sans lui). La signature est ad hoc.
#
# Fabrication hors du dépôt : AKHET_BUILD_DIR, sinon ~/Library/Caches/venacity-build/akhet.
set -euo pipefail

cd "$(dirname "$0")"

APP_NAME="Akhet"
CIBLE="${AKHET_BUILD_DIR:-$HOME/Library/Caches/venacity-build/akhet}"
BUNDLE="$CIBLE/dist/${APP_NAME}.app"
INSTALLED="/Applications/${APP_NAME}.app"

INSTALL=1
OPTIONS=()
for arg in "$@"; do
	case "$arg" in
		--sans-installer) INSTALL=0 ;;
		--essai-maj) OPTIONS=(-Xswiftc -DESSAI_MAJ) ;;
		*) echo "Option inconnue : $arg" >&2; exit 2 ;;
	esac
done

if xcrun --find xctest >/dev/null 2>&1; then
	echo "→ Tests…"
	swift test --scratch-path "$CIBLE/tests"
else
	echo "→ Tests sautés : Xcode absent."
fi

echo "→ Compilation (release)…"
swift build -c release --scratch-path "$CIBLE/build" ${OPTIONS[@]+"${OPTIONS[@]}"}

echo "→ Assemblage…"
rm -rf "$BUNDLE"
mkdir -p "$BUNDLE/Contents/MacOS" "$BUNDLE/Contents/Resources"
cp "$CIBLE/build/release/${APP_NAME}" "$BUNDLE/Contents/MacOS/${APP_NAME}"
# Repères de débogage retirés : ils donnent le chemin de chaque fichier source sur la machine qui fabrique (dossier
# personnel compris), et l'app n'en a pas besoin.
strip -S "$BUNDLE/Contents/MacOS/${APP_NAME}"
cp Info.plist "$BUNDLE/Contents/Info.plist"
cp ../assets/logo/akhet.icns "$BUNDLE/Contents/Resources/akhet.icns"
cp ../LICENSE "$BUNDLE/Contents/Resources/LICENSE.txt"
ditto --norsrc ../mod "$BUNDLE/Contents/Resources/mod"
find "$BUNDLE/Contents/Resources/mod" -name "*.test.ts" -delete
printf 'APPL????' > "$BUNDLE/Contents/PkgInfo"
xattr -cr "$BUNDLE"

echo "→ Signature ad hoc…"
codesign --force --sign - --timestamp=none "$BUNDLE" >/dev/null
codesign --verify --strict "$BUNDLE"
echo "✓ ${BUNDLE}"

if (( ! INSTALL )); then
	exit 0
fi

echo "→ Installation dans /Applications…"
# L'instance en cours doit s'arrêter avant le remplacement, sinon c'est
# l'ancien programme qui continue de tourner jusqu'au prochain redémarrage.
pkill -x "$APP_NAME" 2>/dev/null || true
for _ in $(seq 1 20); do
	pgrep -x "$APP_NAME" >/dev/null || break
	sleep 0.25
done
if pgrep -x "$APP_NAME" >/dev/null; then
	echo "L'app en cours ne s'arrête pas : installation abandonnée." >&2
	exit 1
fi

rm -rf "$INSTALLED"
# ditto plutôt que cp : il conserve la signature telle quelle.
ditto "$BUNDLE" "$INSTALLED"
codesign --verify --strict "$INSTALLED"
open "$INSTALLED"
echo "✓ ${INSTALLED} (ouverte)"
