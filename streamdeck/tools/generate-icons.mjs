#!/usr/bin/env node
/**
 * Génère les icônes des actions et de la catégorie. L'image de touche par
 * défaut sort du moteur de rendu : l'aperçu dans Stream Deck correspond à ce
 * qui s'affichera. L'icône du plugin est celle d'Akhet (`prepare.mjs`).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { renderGauge } from "../city.vena.akhet.sdPlugin/lib/render.js";

const ROOT = fileURLToPath(new URL("../city.vena.akhet.sdPlugin/imgs/", import.meta.url));

/** Deux tailles d'un même dessin : seules les dimensions déclarées changent. */
function write(name, size, viewBox, body) {
	for (const [suffix, scale] of [["", 1], ["@2x", 2]]) {
		const path = join(ROOT, `${name}${suffix}.svg`);
		const side = size * scale;
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${viewBox} ${viewBox}">${body}</svg>\n`);
	}
}

const now = 1_800_000_000_000;
for (const [action, title, percent] of [["gauge", "Claude", 62], ["codex", "Codex", 38]]) {
	const url = renderGauge({ title, percent, resetAt: now + 2 * 3600_000, windowKey: "five_hour", now });
	const svg = decodeURIComponent(url.slice(url.indexOf(",") + 1));
	write(`actions/${action}/key`, 72, 144, svg.replace(/^<svg[^>]+>/, "").replace(/<\/svg>$/, ""));
}

// Elgato demande du blanc sur fond transparent dans la liste des actions.
write("actions/gauge/icon", 20, 20, '<path d="M5.5 15.36A7 7 0 1 1 14.5 15.36" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>');
write("actions/codex/icon", 20, 20, '<path d="M3 5l5 5-5 5M10 15h7" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>');
// Le disque d'Akhet : pâle en haut, rempli par l'eau.
write("category", 28, 28, '<circle cx="14" cy="14" r="11" fill="#FFFFFF" fill-opacity=".4"/><path d="M3 14.4C5.6 14.4 7 12.6 9.6 12.6 13 12.6 14.6 15.8 18 15.8 20.6 15.8 22.4 14 25 14A11 11 0 0 1 3 14.4Z" fill="#FFFFFF"/>');
console.log("✓ icônes refaites dans", ROOT);
