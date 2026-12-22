/** Aperçu des touches avec des valeurs d'exemple : preview/touches.png. */
import { mkdir, writeFile } from "node:fs/promises";
import { Resvg } from "@resvg/resvg-js";
import { renderClaudeGauge } from "../city.vena.akhet.sdPlugin/lib/claude-view.js";
import { renderCodexGauge } from "../city.vena.akhet.sdPlugin/lib/codex-view.js";

const now = 1_800_000_000_000;
const out = new URL("../preview/", import.meta.url);
await mkdir(out, { recursive: true });

const strings = { waiting: "en attente", percent: "{p} %", days: "{d}j", daysHours: "{d}j {h}h", windowShort: { five_hour: "5h", seven_day: "7j" } };
const claude = (usedPercent, settings = {}, options = {}) =>
	renderClaudeGauge({ data: { five_hour: { usedPercent, resetAt: now + 5_520_000 } }, stale: false, settings, strings, now, ...options });
const codex = (usedPercent) =>
	renderCodexGauge({ state: { data: { primary: { usedPercent, resetAt: now + 5_520_000, windowDurationMins: 300 } }, stale: false }, strings, now });

const body = (data) => decodeURIComponent(data.slice(data.indexOf(",") + 1)).replace(/^<svg[^>]+>/, "").replace(/<\/svg>$/, "");
const key = (data, x, y, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${body(data)}</g>`;
const text = (value, x, y, size = 16, color = "#a5a7af") =>
	`<text x="${x}" y="${y}" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="${size}" fill="${color}">${value}</text>`;

const small = [
	["Sans liseré", claude(68, { layout: "percent" })],
	["Dès 70 %", claude(72, { layout: "percent" })],
	["Dès 80 %", claude(82, { layout: "percent" })],
	["Dès 90 %", claude(92, { layout: "percent" })],
	["Plus d'une heure", claude(82, {}, { stale: true })],
	["Remise à zéro", claude(82, {}, { now: now + 6_000_000 })],
];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="600" viewBox="0 0 1100 600">
<rect width="1100" height="600" rx="24" fill="#17181b"/>
${key(claude(46), 290, 60, 1.6)}${key(codex(82), 580, 60, 1.6)}
${small.map(([label, image], i) => key(image, 62 + i * 170, 350, 0.9) + text(label, 127 + i * 170, 510)).join("")}
${text("Valeurs d’exemple", 550, 565, 13, "#747780")}</svg>`;
await writeFile(new URL("touches.png", out), new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
console.log("✓ preview/touches.png");
