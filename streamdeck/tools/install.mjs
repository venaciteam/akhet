#!/usr/bin/env node
/**
 * Installe le plugin dans le dossier Plugins de Stream Deck, pour le
 * développement. Pour une installation normale, préférer le paquet
 * `.streamDeckPlugin` produit par `npm run pack`.
 *
 * Installation par copie : Stream Deck ne détecte pas un dossier de plugin qui
 * n'est qu'un lien symbolique. `--link` reste possible pour essayer, mais ne
 * fonctionne pas en pratique.
 */

import { cpSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = "city.vena.akhet.sdPlugin";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, PLUGIN_DIR);

function pluginsDirectory() {
	if (process.platform === "darwin") {
		return join(homedir(), "Library", "Application Support", "com.elgato.StreamDeck", "Plugins");
	}
	if (process.platform === "win32") {
		const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
		return join(appData, "Elgato", "StreamDeck", "Plugins");
	}
	throw new Error(`Plateforme non gérée : ${process.platform}`);
}

const useCopy = !process.argv.includes("--link") || process.platform === "win32";

if (!existsSync(join(SOURCE, "node_modules", "@elgato", "streamdeck"))) {
	console.error(`✗ Dépendances manquantes. Lancez d'abord :\n    cd ${PLUGIN_DIR} && npm install`);
	process.exit(1);
}

const target = join(pluginsDirectory(), PLUGIN_DIR);
mkdirSync(dirname(target), { recursive: true });

// lstat et pas exists : un lien symbolique cassé doit être retiré lui aussi.
try {
	lstatSync(target);
	rmSync(target, { recursive: true, force: true });
	console.log("• Ancienne installation retirée");
} catch {
	// Rien d'installé, cas nominal.
}

if (useCopy) {
	cpSync(SOURCE, target, { recursive: true });
	console.log(`✓ Copié dans ${target}`);
} else {
	symlinkSync(SOURCE, target, "dir");
	console.log(`✓ Lié à ${target}`);
}

console.log("\nRedémarrez Stream Deck, puis ajoutez les touches de la catégorie « Akhet ».");
