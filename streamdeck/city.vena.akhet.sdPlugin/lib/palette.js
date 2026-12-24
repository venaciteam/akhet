/** Couleurs des touches. Toute la règle est ici : qui prend quelle teinte, et quand. */

export const GREY = "#8E8E93";

/** Le point d'alerte, celui des applis Mac et Windows : plus vif que la jauge rouge. */
export const WARNING = "#FF3B30";

/** Rampe de couleur parcourue le long de la jauge, du vert au rouge. */
const RAMP = [
	{ at: 0.0, rgb: [76, 195, 0] },
	{ at: 0.45, rgb: [200, 220, 0] },
	{ at: 0.62, rgb: [255, 213, 0] },
	{ at: 0.8, rgb: [255, 140, 0] },
	{ at: 1.0, rgb: [255, 59, 24] },
];

/** Couleur de la rampe en `t` (0 à 1), assombrie par `shade` sous un texte blanc. */
export function rampColor(t, shade = 1) {
	const css = (rgb) => `rgb(${rgb.map((c) => Math.round(c * shade)).join(",")})`;
	const x = Math.max(0, Math.min(1, t));
	for (let i = 1; i < RAMP.length; i++) {
		const prev = RAMP[i - 1];
		const next = RAMP[i];
		if (x > next.at) continue;

		const k = (x - prev.at) / (next.at - prev.at);
		return css(prev.rgb.map((c, j) => c + (next.rgb[j] - c) * k));
	}
	return css(RAMP[RAMP.length - 1].rgb);
}

/**
 * Une teinte unie : `track` pour la partie libre, `line` pour un trait plein,
 * `fill` pour un aplat sous un texte blanc, `text` pour un chiffre sur fond noir.
 * Les quatre premières sont celles des applis Mac et Windows.
 */
const TONES = {
	neutral: { track: "#3C3C40", line: "#FFFFFF", fill: "#76767C", text: "#FFFFFF" },
	plum: { track: "#45205A", line: "#9A45B5", fill: "#9A45B5", text: "#D686E8" },
	blue: { track: "#173A66", line: "#2B6CB8", fill: "#2B6CB8", text: "#86B8F2" },
	green: { track: "#1B4630", line: "#2A8150", fill: "#2A8150", text: "#74CF98" },
};
const YELLOW = { track: "#4A3D00", line: "#FFD500", fill: "#8C7500", text: "#FFD500" };
const RED = { track: "#5E1A1A", line: "#FF3B18", fill: "#BE2E14", text: "#FF3B18" };
const MUTED = { track: "#242426", line: GREY, fill: "#3A3A3E", text: GREY };

/**
 * Teinte unie de la jauge, ou null pour le dégradé, qui la calcule point par
 * point. La couleur choisie ne vaut que tant qu'il reste de la marge : jaune à
 * partir de 70 %, rouge à partir de 90 %.
 */
export function gaugeTone(color, value, muted) {
	if (muted) return MUTED;
	if (!Object.hasOwn(TONES, color)) return null;
	if (value >= 90) return RED;
	if (value >= 70) return YELLOW;
	return TONES[color];
}

/**
 * Couleur du liseré pour un pourcentage affiché, ou null sous `from`. Elle
 * reprend celle que la jauge affiche à cet endroit : le dégradé passe par
 * l'orange, une couleur unie va du jaune au rouge.
 */
export function alertColor(value, color, from) {
	if (!(value >= Math.max(70, Number(from)))) return null;
	const tone = gaugeTone(color, value, false);
	if (tone) return tone.line;
	return value >= 90 ? "#FF3B18" : value >= 80 ? "#FF8C00" : "#FFD500";
}
