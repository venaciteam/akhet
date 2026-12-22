#!/usr/bin/env node
/**
 * Planche de contrôle multilingue.
 *
 * Rend les cas de durée les plus larges dans chaque langue livrée, pour
 * vérifier qu'aucune traduction ne déborde sur l'arc — le risque principal
 * avec le japonais, le coréen et le chinois, dont les glyphes occupent le
 * double d'un chiffre latin.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { renderGauge } from "../city.vena.akhet.sdPlugin/lib/render.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "city.vena.akhet.sdPlugin");
const OUT = join(ROOT, "tools", "preview-i18n.html");

const LANGUAGES = [
	["fr", "Français"],
	["en", "English"],
	["de", "Deutsch"],
	["es", "Español"],
	["ja", "日本語"],
	["ko", "한국어"],
	["zh_CN", "简体中文"],
	["zh_TW", "繁體中文"],
];

const MIN = 60_000;
const H = 3600_000;
const now = Date.now();

// Les cas les plus larges de chaque famille de format.
const CASES = [
	{ label: "6j 23h", percent: 63, in: 6 * 24 * H + 23 * H, win: "seven_day" },
	{ label: "12h05", percent: 100, in: 12 * H + 5 * MIN, win: "five_hour" },
	{ label: "4h59", percent: 8, in: 299 * MIN, win: "five_hour" },
	{ label: "24m", percent: 47, in: 24 * MIN, win: "five_hour" },
	{ label: "+ fenêtre", percent: 45, in: 90 * MIN, win: "seven_day", mode: "window" },
	{ label: "% au centre", percent: 100, in: 92 * MIN, win: "five_hour", layout: "percent" },
];

/** Reconstruit l'objet `strings` comme le fait le plugin. */
function stringsFor(code) {
	const path = join(PLUGIN, `${code}.json`);
	if (!existsSync(path)) return null;

	const loc = JSON.parse(readFileSync(path, "utf8")).Localization;
	if (!loc) return null;

	// Résolution par chemin, à l'identique du SDK : les locales sont imbriquées.
	const t = (key) => key.split(".").reduce((node, part) => node?.[part], loc);

	return {
		waiting: t("key.waiting"),
		percent: t("format.percent"),
		lessThanMinute: t("format.lessThanMinute"),
		minutes: t("format.minutes"),
		hoursMinutes: t("format.hoursMinutes"),
		days: t("format.days"),
		daysHours: t("format.daysHours"),
		windowShort: {
			five_hour: t("window.fiveHour.short"),
			seven_day: t("window.sevenDay.short"),
		},
	};
}

const rows = [];
const missing = [];

for (const [code, name] of LANGUAGES) {
	const strings = stringsFor(code);
	if (!strings) {
		missing.push(code);
		continue;
	}

	const cells = CASES.map((c) => {
		const url = renderGauge({
			title: "Claude",
			percent: c.percent,
			resetAt: now + c.in,
			windowKey: c.win,
			labelMode: c.mode ?? "plain",
			layout: c.layout ?? "time",
			strings,
			now,
		});
		return `<td><img src="${url}"><img class="big" src="${url}"></td>`;
	}).join("");

	rows.push(`<tr><th>${name}<br><span>${code}</span></th>${cells}</tr>`);
}

writeFileSync(
	OUT,
	`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Akhet : toutes les langues</title>
<style>
body{background:#1c1c1e;color:#e5e5ea;font:14px -apple-system,'Segoe UI',sans-serif;margin:0;padding:26px}
h1{font-size:16px;margin:0 0 6px}
p.sub{color:#8e8e93;margin:0 0 20px;font-size:13px}
table{border-collapse:separate;border-spacing:10px}
th{text-align:right;font-weight:500;font-size:12px;color:#e5e5ea;white-space:nowrap;vertical-align:middle}
th span{color:#8e8e93;font-weight:400;font-size:11px}
thead th{color:#8e8e93;font-weight:400;text-align:center}
td{background:#2c2c2e;border-radius:12px;padding:8px 10px;text-align:center}
img{width:72px;height:72px;vertical-align:bottom}
img.big{width:110px;height:110px;margin-left:8px;vertical-align:bottom}
</style></head><body>
<h1>Akhet : toutes les langues</h1>
<p class="sub">Cas de durée les plus larges. À 72 px (taille réelle) et 110 px. Aucun texte ne doit toucher l'arc.</p>
<table>
<thead><tr><th></th>${CASES.map((c) => `<th>${c.label}</th>`).join("")}</tr></thead>
${rows.join("\n")}
</table>
${missing.length ? `<p class="sub">Langues pas encore livrées : ${missing.join(", ")}</p>` : ""}
</body></html>`,
	"utf8",
);

console.log(`✓ ${OUT}${missing.length ? `  (manquantes : ${missing.join(", ")})` : ""}`);
