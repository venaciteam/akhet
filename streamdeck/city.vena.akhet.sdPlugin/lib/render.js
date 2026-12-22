/**
 * Rendu SVG de la jauge.
 *
 * Priorité absolue : la lisibilité sur une touche de 72 px. D'où le parti pris
 * fond noir / texte blanc plein contraste, un seul chiffre dominant, et aucun
 * ornement qui vole des pixels à la valeur. Le nom du service, en petit et en
 * gris, tient en haut de l'arc.
 *
 * Toutes les chaînes affichées viennent de l'extérieur (`strings`), traduites
 * par le plugin. Ce module reste pur : mêmes entrées, même SVG.
 */

const SIZE = 144;
const CX = 72;
const CY = 68;
// L'arc frôle les bords de la touche : c'est ce qui laisse la place à un
// texte assez gros pour rester lisible sur 72 px.
const RADIUS = 56;
const STROKE = 11;

// L'arc couvre 280°, ouvert vers le bas, mesuré depuis midi dans le sens horaire.
const ARC_START = -140;
const ARC_SWEEP = 280;
const SEGMENTS = 64;

// Largeurs utiles, mesurées pour laisser une respiration visible entre le texte
// et l'arc. Le bloc central tient dans le disque intérieur ; le libellé se loge
// dans l'ouverture basse, entre les deux branches.
const MAIN_MAX_WIDTH = 82;
const MAIN_MAX_SIZE = 42;
const MAIN_MIN_SIZE = 17;
const LABEL_MAX_WIDTH = 70;
const LABEL_MAX_SIZE = 22;
const LABEL_MIN_SIZE = 11;
const TITLE_SIZE = 18;
const TITLE_Y = 43;

// Pile de polices : Helvetica Neue côté macOS, Segoe UI côté Windows, avec les
// familles CJK système en repli pour le japonais, le coréen et le chinois.
const FONT =
	"'Helvetica Neue',-apple-system,'Segoe UI','Hiragino Sans','Yu Gothic','Apple SD Gothic Neo','Malgun Gothic','PingFang SC','Microsoft YaHei',Arial,sans-serif";

const GREY = "#8E8E93";

// Liseré d'alerte à l'approche de la limite, du seuil le plus haut au plus bas.
// Les teintes sont celles de la rampe : le cadre reprend la couleur que l'arc
// affiche à cet endroit, sans introduire de couleur nouvelle.
const ALERTS = [
	{ from: 90, color: "#FF3B18" },
	{ from: 80, color: "#FF8C00" },
	{ from: 70, color: "#FFD500" },
];

/** Couleur du liseré pour un pourcentage affiché, ou null sous le premier seuil. */
function alertColor(value) {
	return ALERTS.find((a) => value >= a.from)?.color ?? null;
}

/** Chaînes anglaises par défaut, utilisées si le plugin n'en fournit pas. */
export const DEFAULT_STRINGS = {
	waiting: "waiting",
	percent: "{p}%",
	lessThanMinute: "<1m",
	minutes: "{m}m",
	hoursMinutes: "{h}h{mm}",
	days: "{d}d",
	daysHours: "{d}d {h}h",
	windowShort: { five_hour: "5h", seven_day: "7d" },
};

/** Rampe de couleur parcourue le long de l'arc, du vert au rouge. */
const RAMP = [
	{ at: 0.0, rgb: [76, 195, 0] },
	{ at: 0.45, rgb: [200, 220, 0] },
	{ at: 0.62, rgb: [255, 213, 0] },
	{ at: 0.8, rgb: [255, 140, 0] },
	{ at: 1.0, rgb: [255, 59, 24] },
];

function rampColor(t) {
	const x = Math.max(0, Math.min(1, t));
	for (let i = 1; i < RAMP.length; i++) {
		const prev = RAMP[i - 1];
		const next = RAMP[i];
		if (x > next.at) continue;

		const span = next.at - prev.at;
		const k = span === 0 ? 0 : (x - prev.at) / span;
		const [r, g, b] = prev.rgb.map((c, j) => Math.round(c + (next.rgb[j] - c) * k));
		return `rgb(${r},${g},${b})`;
	}
	return `rgb(${RAMP[RAMP.length - 1].rgb.join(",")})`;
}

// Plages pleine chasse : hangul, kana, idéogrammes, ponctuation CJK. Un de ces
// glyphes occupe en largeur toute la taille de police, contre ~0,56 pour un
// chiffre latin — sans quoi le japonais ou le coréen déborderait sur l'arc.
const FULLWIDTH = /[ᄀ-ᇿ⺀-鿿ꥠ-꥿가-퟿豈-﫿＀-｠￠-￦]/;

/** Largeur d'un glyphe, en cadratins. */
function glyphWidth(ch) {
	if (FULLWIDTH.test(ch)) return 1;
	if (ch >= "0" && ch <= "9") return 0.56;
	if (ch === "%") return 0.9;
	if (ch === " " || ch === " " || ch === " ") return 0.26;
	if (ch === "·" || ch === "." || ch === ",") return 0.28;
	return 0.52;
}

function estimateWidth(text, fontSize) {
	let em = 0;
	for (const ch of text) em += glyphWidth(ch);
	return em * fontSize;
}

/**
 * Plus grande taille de police à laquelle le texte tient dans la largeur
 * donnée. Remplace un barème par nombre de caractères, qui ne pouvait pas
 * fonctionner d'une langue à l'autre.
 */
function fitFontSize(text, maxWidth, maxSize, minSize) {
	for (let size = maxSize; size > minSize; size--) {
		if (estimateWidth(text, size) <= maxWidth) return size;
	}
	return minSize;
}

/** Point du cercle pour un angle en degrés (0 = midi, sens horaire). */
function pointAt(deg) {
	const rad = (deg * Math.PI) / 180;
	return [CX + RADIUS * Math.sin(rad), CY - RADIUS * Math.cos(rad)];
}

/**
 * Construit l'arc en segments courts colorés individuellement : un dégradé
 * linéaire SVG ne sait pas suivre une courbe, alors qu'un empilement de
 * segments à bouts ronds donne un rendu continu et exact.
 */
function buildArc(percent, muted) {
	if (percent <= 0) return "";

	const filled = Math.max(1, Math.round((percent / 100) * SEGMENTS));
	const parts = [];

	for (let i = 0; i < filled; i++) {
		const from = ARC_START + (i / SEGMENTS) * ARC_SWEEP;
		// Léger chevauchement pour masquer les jointures entre segments.
		const to = ARC_START + ((i + 1.06) / SEGMENTS) * ARC_SWEEP;
		const [x1, y1] = pointAt(from);
		const [x2, y2] = pointAt(Math.min(to, ARC_START + ARC_SWEEP));
		const color = muted ? GREY : rampColor(i / (SEGMENTS - 1));

		parts.push(
			`<path d="M${x1.toFixed(2)} ${y1.toFixed(2)}A${RADIUS} ${RADIUS} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" ` +
				`fill="none" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round"/>`,
		);
	}

	return parts.join("");
}

/** Remplace les {jetons} d'un patron de traduction. */
function fill(pattern, values) {
	return String(pattern).replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match));
}

/**
 * Formate le temps restant selon les patrons de la langue active.
 *
 * Toujours arrondi vers le bas : un compte à rebours qui surestime le temps
 * restant est trompeur. « 1h32 » plutôt que « 1h » ou « 2h ».
 */
export function formatCountdown(resetAt, now = Date.now(), strings = DEFAULT_STRINGS) {
	if (typeof resetAt !== "number" || !Number.isFinite(resetAt)) return null;

	const remaining = resetAt - now;
	if (remaining <= 0) return fill(strings.minutes, { m: 0 });

	const totalMinutes = Math.floor(remaining / 60_000);
	if (totalMinutes < 1) return strings.lessThanMinute;
	if (totalMinutes < 60) return fill(strings.minutes, { m: totalMinutes });

	const totalHours = Math.floor(totalMinutes / 60);
	if (totalHours < 24) {
		return fill(strings.hoursMinutes, {
			h: totalHours,
			mm: String(totalMinutes % 60).padStart(2, "0"),
		});
	}

	// Au-delà d'un jour, les minutes n'apportent rien et coûtent de la place.
	const days = Math.floor(totalHours / 24);
	const hours = totalHours % 24;
	return hours === 0 ? fill(strings.days, { d: days }) : fill(strings.daysHours, { d: days, h: hours });
}

function escapeXml(value) {
	return String(value).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]);
}

function textNode({ text, y, size, weight, fill: color }) {
	return (
		`<text x="${CX}" y="${y}" text-anchor="middle" font-family="${FONT}" ` +
		`font-size="${size}" font-weight="${weight}" fill="${color}">${escapeXml(text)}</text>`
	);
}

/**
 * Génère l'image de la touche.
 *
 * Disposition « time » (par défaut) : le compte à rebours occupe le centre, le
 * pourcentage passe en second plan — l'arc le donne déjà à l'œil, alors que le
 * temps restant n'est lisible nulle part ailleurs.
 * Disposition « percent » : l'inverse, le pourcentage au centre.
 *
 * @param {object} opts
 * @param {number|null} opts.percent      pourcentage consommé, ou null si inconnu
 * @param {number|null} opts.resetAt      instant de reset (ms epoch)
 * @param {string} opts.windowKey         "five_hour" | "seven_day"
 * @param {string} opts.labelMode         "plain" | "window" — ajoute ou non le nom de la fenêtre au libellé
 * @param {string} opts.layout            "time" | "percent"
 * @param {boolean} opts.stale            donnée figée (Claude Code fermé)
 * @param {string} [opts.title]           nom du service, en haut de l'arc
 * @param {object} [opts.strings]         chaînes traduites
 * @param {number} [opts.now]
 * @returns {string} data URL prête pour setImage
 */
export function renderGauge({
	percent,
	resetAt,
	windowKey,
	labelMode = "plain",
	layout = "time",
	stale = false,
	title = "",
	strings = DEFAULT_STRINGS,
	now = Date.now(),
}) {
	const s = { ...DEFAULT_STRINGS, ...strings };
	const known = typeof percent === "number" && Number.isFinite(percent);
	const value = known ? Math.max(0, Math.min(100, Math.round(percent))) : null;

	const countdown = known ? formatCountdown(resetAt, now, s) : null;
	const percentText = known ? fill(s.percent, { p: value }) : "—";
	const windowName = s.windowShort?.[windowKey] ?? "";
	const withWindow = (text) => (labelMode === "window" && windowName ? `${windowName} · ${text}` : text);

	// Le temps ne peut occuper le centre que s'il est connu ; sinon on retombe
	// sur le pourcentage plutôt que d'afficher une touche vide.
	const timeLeads = layout === "time" && countdown !== null;

	let mainText;
	let subText;

	if (!known) {
		mainText = "—";
		subText = s.waiting;
	} else if (timeLeads) {
		mainText = countdown;
		subText = withWindow(percentText);
	} else {
		mainText = percentText;
		subText = countdown ? withWindow(countdown) : windowName;
	}

	const mainSize = fitFontSize(mainText, MAIN_MAX_WIDTH, MAIN_MAX_SIZE, MAIN_MIN_SIZE);
	const color = stale || !known ? GREY : "#FFFFFF";
	// Calculé sur la valeur arrondie, celle qui s'affiche : jamais « 70 % » sans
	// liseré. Absent sur une donnée figée, que l'arc gris dit déjà peu fiable.
	const accent = known && !stale ? alertColor(value) : null;

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
		`<rect width="${SIZE}" height="${SIZE}" rx="26" fill="#000000"/>` +
		(known ? buildArc(value, stale) : "") +
		(title ? textNode({ text: title, y: TITLE_Y, size: TITLE_SIZE, weight: 600, fill: GREY }) : "") +
		// Baseline : ~0.35 em sous le centre du cercle, pour un bloc optiquement centré.
		textNode({ text: mainText, y: (CY + mainSize * 0.35).toFixed(1), size: mainSize, weight: 500, fill: color }) +
		// Le libellé se loge dans l'ouverture basse de l'arc, entre ses deux branches.
		(subText
			? textNode({
					text: subText,
					y: 133,
					size: fitFontSize(subText, LABEL_MAX_WIDTH, LABEL_MAX_SIZE, LABEL_MIN_SIZE),
					weight: 600,
					fill: color,
				})
			: "") +
		(accent
			? `<rect x="2.5" y="2.5" width="139" height="139" rx="24" fill="none" stroke="${accent}" stroke-width="5"/>`
			: "") +
		`</svg>`;

	return `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
}
