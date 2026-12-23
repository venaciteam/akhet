// Le numéro de version, le même dans les trois outils.
//
//   node outils/version.mjs 0.2.0        l'écrit partout
//   node outils/version.mjs --verifier   s'arrête si un fichier en donne un autre
//
// Le mod (mod/.claude-plugin/plugin.json) garde son propre numéro : il ne change que quand le mod change.
import { readFileSync, writeFileSync } from "node:fs";

const racine = new URL("../", import.meta.url);
const PLUGIN = "streamdeck/city.vena.akhet.sdPlugin";
// Chaque motif isole le numéro dans son premier groupe.
const ENDROITS = [
	["windows/Cargo.toml", /^version = "([^"]+)"/m],
	["windows/Cargo.lock", /name = "akhet"\r?\nversion = "([^"]+)"/],
	["mac/Info.plist", /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)</],
	["mac/Info.plist", /<key>CFBundleVersion<\/key>\s*<string>([^<]+)</],
	["streamdeck/package.json", /"version": "([^"]+)"/],
	[`${PLUGIN}/package.json`, /"version": "([^"]+)"/],
	// Dans un package-lock.json, le numéro figure deux fois : en tête et dans la fiche du paquet lui-même.
	...["streamdeck", PLUGIN].flatMap((dossier) => [
		[`${dossier}/package-lock.json`, /^\{\s*"name": "[^"]+",\s*"version": "([^"]+)"/],
		[`${dossier}/package-lock.json`, /"": \{\s*"name": "[^"]+",\s*"version": "([^"]+)"/],
	]),
	// Stream Deck veut quatre nombres.
	[`${PLUGIN}/manifest.json`, /"Version": "(\d+\.\d+\.\d+)\.0"/],
];

const demande = process.argv[2];
if (demande !== "--verifier" && !/^\d+\.\d+\.\d+$/.test(demande ?? "")) {
	console.error("usage : node outils/version.mjs X.Y.Z | --verifier");
	process.exit(2);
}

const trouvees = new Map();
for (const [fichier, motif] of ENDROITS) {
	const chemin = new URL(fichier, racine);
	const texte = readFileSync(chemin, "utf8");
	const trouve = texte.match(motif);
	if (!trouve) throw new Error(`numéro introuvable dans ${fichier}`);
	if (demande === "--verifier") {
		trouvees.set(trouve[1], [...(trouvees.get(trouve[1]) ?? []), fichier]);
	} else {
		writeFileSync(chemin, texte.replace(motif, (ligne, ancien) => ligne.replace(ancien, demande)));
	}
}

if (trouvees.size > 1) {
	console.error("numéros différents :", Object.fromEntries(trouvees));
	process.exit(1);
}
console.log(demande === "--verifier" ? `version ${[...trouvees.keys()][0]}` : `version ${demande} écrite partout`);
