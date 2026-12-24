/**
 * Rendu SVG de la jauge.
 *
 * Priorité absolue : la lisibilité sur une touche de 72 px. D'où le parti pris
 * fond noir / texte blanc plein contraste, un seul chiffre dominant, et aucun
 * ornement qui vole des pixels à la valeur. Le nom du service, en petit et en
 * gris, tient en haut de la touche.
 *
 * Rien que des formes de base (tracés, textes, aplats) : l'image est dessinée par
 * Stream Deck, pas par un navigateur, et rien n'y garantit découpes ni filtres.
 *
 * Toutes les chaînes affichées viennent de l'extérieur (`strings`), traduites
 * par le plugin. Ce module reste pur : mêmes entrées, même SVG.
 */

import { GREY, WARNING, alertColor, gaugeTone, rampColor } from "./palette.js";

const SIZE = 144;
const CORNER = 26;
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

// L'anneau est centré sur la touche et laisse passer le liseré d'alerte.
const RING = { cy: 72, radius: 57 };
const BAR = { x: 22.5, y: 122.5, width: 99, stroke: 13 };

// Le point d'alerte tient dans le coin que tous les styles laissent libre, entre
// l'arc et le liseré. Un filet noir le détache d'un aplat, rouge compris.
const DOT = { x: 125, y: 19, radius: 8.5, gap: 2.5 };

// Partie libre de la jauge sous le dégradé, qui n'a pas de teinte à lui prêter.
const NEUTRAL_TRACK = "#26262A";

/**
 * Place des textes, mesurée pour laisser une respiration visible autour d'eux :
 * dans le disque intérieur et l'ouverture basse pour l'arc, dans le disque pour
 * l'anneau, sur toute la largeur ailleurs.
 *
 * Quatre dispositions, selon ce qui reste affiché autour du chiffre : `both` (le
 * nom et la deuxième ligne), `noName`, `noSub`, `alone`. Moins il en reste, plus
 * il est gros et centré. `digits` : taille permise sans le signe %, où la hauteur
 * limite avant la largeur.
 */
const TEXTS = {
	arc: {
		title: { y: 43, size: 18 },
		both: { main: { cy: CY, width: 82, size: 42, digits: 50 }, sub: { y: 133, width: 70, size: 22 } },
		noName: { main: { cy: CY, width: 88, size: 46, digits: 66 }, sub: { y: 133, width: 70, size: 22 } },
		noSub: { main: { cy: 80, width: 86, size: 48, digits: 60 } },
		alone: { main: { cy: CY, width: 90, size: 50, digits: 72 } },
	},
	ring: {
		title: { y: 45, size: 16 },
		both: { main: { cy: 69, width: 84, size: 40, digits: 48 }, sub: { y: 107, width: 66, size: 19 } },
		noName: { main: { cy: 65, width: 88, size: 44, digits: 58 }, sub: { y: 106, width: 66, size: 20 } },
		noSub: { main: { cy: 80, width: 86, size: 46, digits: 60 } },
		alone: { main: { cy: 72, width: 90, size: 50, digits: 72 } },
	},
	fill: {
		title: { y: 36, size: 19 },
		both: { main: { cy: 70, width: 120, size: 46, digits: 62 }, sub: { y: 122, width: 112, size: 24 } },
		noName: { main: { cy: 61, width: 120, size: 52, digits: 82 }, sub: { y: 118, width: 112, size: 26 } },
		noSub: { main: { cy: 88, width: 122, size: 56, digits: 86 } },
		alone: { main: { cy: 72, width: 122, size: 60, digits: 100 } },
	},
	bar: {
		title: { y: 33, size: 19 },
		both: { main: { cy: 60, width: 120, size: 44, digits: 52 }, sub: { y: 104, width: 112, size: 22 } },
		noName: { main: { cy: 48, width: 120, size: 52, digits: 72 }, sub: { y: 102, width: 112, size: 24 } },
		noSub: { main: { cy: 75, width: 122, size: 54, digits: 74 } },
		alone: { main: { cy: 61, width: 122, size: 60, digits: 98 } },
	},
	text: {
		title: { y: 36, size: 19 },
		both: { main: { cy: 70, width: 120, size: 50, digits: 62 }, sub: { y: 122, width: 112, size: 24 } },
		noName: { main: { cy: 61, width: 120, size: 56, digits: 82 }, sub: { y: 118, width: 112, size: 26 } },
		noSub: { main: { cy: 88, width: 122, size: 58, digits: 86 } },
		alone: { main: { cy: 72, width: 122, size: 62, digits: 102 } },
	},
};
const MAIN_MIN_SIZE = 17;
const LABEL_MIN_SIZE = 11;

// Pile de polices : Helvetica Neue côté macOS, Segoe UI côté Windows, avec les
// familles CJK système en repli pour le japonais, le coréen et le chinois.
const FONT =
	"'Helvetica Neue',-apple-system,'Segoe UI','Hiragino Sans','Yu Gothic','Apple SD Gothic Neo','Malgun Gothic','PingFang SC','Microsoft YaHei',Arial,sans-serif";

/** Apparence d'une touche neuve, commune à Claude et Codex. */
export const DEFAULT_LOOK = {
	labelMode: "plain",
	layout: "time",
	style: "arc",
	color: "gradient",
	alertFrom: "70",
	showName: true,
	showSign: true,
	showSecond: true,
};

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

/** Point d'un cercle pour un angle en degrés (0 = midi, sens horaire). */
function pointAt(deg, cy, radius) {
	const rad = (deg * Math.PI) / 180;
	return [CX + radius * Math.sin(rad), cy - radius * Math.cos(rad)];
}

const stroke = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;

/** Tracé d'un arc de cercle entre deux angles. */
function arcPath(from, to, cy = CY, radius = RADIUS) {
	const [x1, y1] = pointAt(from, cy, radius);
	const [x2, y2] = pointAt(to, cy, radius);
	const large = to - from > 180 ? 1 : 0;
	return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/**
 * Trace une jauge, `path(a, b)` donnant le chemin entre deux parts de 0 à 1.
 *
 * Le dégradé est fait de segments courts colorés individuellement : un dégradé
 * linéaire SVG ne sait pas suivre une courbe, alors qu'un empilement de
 * segments à bouts ronds donne un rendu continu et exact.
 */
function buildLine(path, share, tone, width) {
	if (share <= 0) return "";
	if (tone) return stroke(path(0, share), tone.line, width);

	const filled = Math.max(1, Math.round(share * SEGMENTS));
	return Array.from({ length: filled }, (_, i) =>
		// Léger chevauchement pour masquer les jointures entre segments.
		stroke(path(i / SEGMENTS, Math.min((i + 1.06) / SEGMENTS, 1)), rampColor(i / (SEGMENTS - 1)), width),
	).join("");
}

/** Bas de la touche, coins arrondis compris, à partir de la hauteur `y`. */
function fillPath(y) {
	const low = SIZE - CORNER;
	const inset = (depth) => CORNER - Math.sqrt(CORNER ** 2 - (CORNER - depth) ** 2);
	const x = y < CORNER ? inset(y) : y > low ? inset(SIZE - y) : 0;
	const arc = (toX, toY) => `A${CORNER} ${CORNER} 0 0 1 ${toX.toFixed(2)} ${toY.toFixed(2)}`;
	const right = (y < CORNER ? arc(SIZE, CORNER) : "") + (y < low ? `V${low}` : "") + arc(low, SIZE);
	const left = y < low ? arc(0, low) + `V${Math.max(y, CORNER).toFixed(2)}` + (y < CORNER ? arc(x, y) : "") : arc(x, y);
	return `M${x.toFixed(2)} ${y.toFixed(2)}H${(SIZE - x).toFixed(2)}${right}H${CORNER}${left}Z`;
}

/** Une jauge par style : la part utilisée (0 à 1), et sa teinte unie ou null. */
const GAUGES = {
	arc(share, tone) {
		const path = (a, b) => arcPath(ARC_START + a * ARC_SWEEP, ARC_START + b * ARC_SWEEP);
		// Le dégradé et le gris se passent de fond : l'arc seul se lit déjà.
		const track = tone && tone.line !== GREY ? stroke(path(0, 1), tone.track, STROKE) : "";
		return track + buildLine(path, share, tone, STROKE);
	},
	ring(share, tone) {
		const { cy, radius } = RING;
		const circle = (color) => `<circle cx="${CX}" cy="${cy}" r="${radius}" fill="none" stroke="${color}" stroke-width="${STROKE}"/>`;
		// Un arc de 360° commence où il finit : SVG n'en dessine rien.
		if (tone && share >= 1) return circle(tone.line);
		return circle(tone?.track ?? NEUTRAL_TRACK) + buildLine((a, b) => arcPath(a * 360, b * 360, cy, radius), share, tone, STROKE);
	},
	fill(share, tone) {
		const [free, used] = tone ? [tone.track, tone.fill] : [rampColor(share, 0.28), rampColor(share, 0.55)];
		return (
			`<rect width="${SIZE}" height="${SIZE}" rx="${CORNER}" fill="${free}"/>` +
			(share > 0 ? `<path d="${fillPath(SIZE * (1 - share))}" fill="${used}"/>` : "")
		);
	},
	bar(share, tone) {
		const { x, y, width } = BAR;
		const path = (a, b) => `M${(x + a * width).toFixed(2)} ${y}H${(x + b * width).toFixed(2)}`;
		return stroke(path(0, 1), tone?.track ?? NEUTRAL_TRACK, BAR.stroke) + buildLine(path, share, tone, BAR.stroke);
	},
	text: () => "",
};

const dot = (radius, color) => `<circle cx="${DOT.x}" cy="${DOT.y}" r="${radius}" fill="${color}"/>`;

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
 * Disposition « percent » : l'inverse, le pourcentage au centre. Les deux valent
 * pour tous les styles.
 *
 * @param {object} opts
 * @param {number|null} opts.percent      pourcentage consommé, ou null si inconnu
 * @param {number|null} opts.resetAt      instant de reset (ms epoch)
 * @param {string} opts.windowKey         "five_hour" | "seven_day"
 * @param {string} opts.labelMode         "plain" | "window" — ajoute ou non le nom de la fenêtre au libellé
 * @param {string} opts.layout            "time" | "percent"
 * @param {string} opts.style             "arc" | "ring" | "fill" | "bar" | "text"
 * @param {string} opts.color             "gradient" | "neutral" | "plum" | "blue" | "green"
 * @param {string} opts.alertFrom         "70" | "80" | "90" | "never" — seuil du liseré
 * @param {boolean} opts.showName         nom du service
 * @param {boolean} opts.showSign         signe % après le pourcentage
 * @param {boolean} opts.showSecond       deuxième valeur, sous celle du centre
 * @param {boolean} opts.stale            donnée figée (Claude Code fermé)
 * @param {boolean} opts.warning          limite prévue avant la remise à zéro : point rouge
 * @param {string} [opts.title]           nom du service, en haut de la touche
 * @param {object} [opts.strings]         chaînes traduites
 * @param {number} [opts.now]
 * @returns {string} data URL prête pour setImage
 */
export function renderGauge({
	percent,
	resetAt,
	windowKey,
	labelMode = DEFAULT_LOOK.labelMode,
	layout = DEFAULT_LOOK.layout,
	style = DEFAULT_LOOK.style,
	color = DEFAULT_LOOK.color,
	alertFrom = DEFAULT_LOOK.alertFrom,
	showName = DEFAULT_LOOK.showName,
	showSign = DEFAULT_LOOK.showSign,
	showSecond = DEFAULT_LOOK.showSecond,
	stale = false,
	warning = false,
	title = "",
	strings = DEFAULT_STRINGS,
	now = Date.now(),
}) {
	const s = { ...DEFAULT_STRINGS, ...strings };
	const known = typeof percent === "number" && Number.isFinite(percent);
	const value = known ? Math.max(0, Math.min(100, Math.round(percent))) : null;

	const countdown = known ? formatCountdown(resetAt, now, s) : null;
	const percentText = !known ? "—" : showSign ? fill(s.percent, { p: value }) : String(value);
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
	// Sans chiffre, la deuxième ligne dit pourquoi : elle reste toujours.
	if (known && !showSecond) subText = labelMode === "window" ? windowName : "";

	// Un réglage inconnu (touche venue d'une version plus récente) : l'arc.
	const shape = Object.hasOwn(GAUGES, style) ? style : "arc";
	const { title: titlePlace, ...layouts } = TEXTS[shape];
	const { main, sub } = layouts[subText ? (showName ? "both" : "noName") : showName ? "noSub" : "alone"];

	const muted = stale || !known;
	const tone = gaugeTone(color, value, muted);
	const textColor = muted ? GREY : "#FFFFFF";
	// Sans jauge, c'est le chiffre qui porte la couleur.
	const mainColor = shape === "text" && !muted ? (tone?.text ?? rampColor(value / 100)) : textColor;
	// Calculé sur la valeur arrondie, celle qui s'affiche : jamais « 70 % » sans
	// liseré. Absent sur une donnée figée, que le gris dit déjà peu fiable.
	const accent = muted ? null : alertColor(value, color, alertFrom);

	const digitsOnly = known && !timeLeads && !showSign;
	const mainSize = fitFontSize(mainText, main.width, digitsOnly ? main.digits : main.size, MAIN_MIN_SIZE);

	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
		`<rect width="${SIZE}" height="${SIZE}" rx="${CORNER}" fill="#000000"/>` +
		(known || shape !== "arc" ? GAUGES[shape]((value ?? 0) / 100, tone) : "") +
		(showName && title ? textNode({ text: title, y: titlePlace.y, size: titlePlace.size, weight: 600, fill: shape === "fill" && !muted ? "#E6E6E6" : GREY }) : "") +
		// Baseline : ~0.35 em sous le centre voulu, pour un bloc optiquement centré.
		textNode({ text: mainText, y: (main.cy + mainSize * 0.35).toFixed(1), size: mainSize, weight: 500, fill: mainColor }) +
		(subText
			? textNode({
					text: subText,
					y: sub.y,
					size: fitFontSize(subText, sub.width, sub.size, LABEL_MIN_SIZE),
					weight: 600,
					fill: textColor,
				})
			: "") +
		(accent
			? `<rect x="2.5" y="2.5" width="139" height="139" rx="24" fill="none" stroke="${accent}" stroke-width="5"/>`
			: "") +
		(known && warning ? dot(DOT.radius + DOT.gap, "#000000") + dot(DOT.radius, WARNING) : "") +
		`</svg>`;

	return `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
}
