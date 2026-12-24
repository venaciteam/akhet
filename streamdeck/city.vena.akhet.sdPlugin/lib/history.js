/**
 * Les relevés récents de la fenêtre 7 jours, pour mesurer le rythme des
 * 8 dernières heures. Mêmes règles dans `windows/src/historique.rs` et
 * `mac/…/UsageHistory.swift`.
 *
 * Un point : `{ at, percent, resetAt }`, dates en millisecondes.
 */

const HOUR = 3_600_000;
export const SPAN = 8 * HOUR;

/**
 * L'heure de remise à zéro donnée par Claude oscille d'une seconde autour de
 * l'heure ronde : deux relevés sont de la même fenêtre à une heure près.
 */
const sameWindow = (a, b) => Math.abs(a - b) < HOUR;

export class History {
	/** Du plus ancien au plus récent, tous de la même fenêtre. */
	points = [];

	/** @returns {boolean} faux pour un relevé déjà noté */
	add(point) {
		const last = this.points.at(-1);
		if (last && !sameWindow(last.resetAt, point.resetAt)) this.points = [];
		else if (last && point.at <= last.at) return false;
		this.points.push(point);

		// Ne sert plus : tout ce qui précède le dernier relevé vieux de 8 h.
		const useful = this.points.findLastIndex((p) => p.at <= point.at - SPAN);
		if (useful > 0) this.points.splice(0, useful);
		return true;
	}

	/**
	 * Le dernier relevé vieux d'au moins 8 h, ou plus ancien après une coupure.
	 * Sans lui, null : le rythme se mesure depuis le début de la fenêtre.
	 */
	reference(now, resetAt) {
		return this.points.findLast((p) => p.at <= now - SPAN && sameWindow(p.resetAt, resetAt)) ?? null;
	}
}

/** Les relevés 7 jours du journal des applis Mac et Windows (`releves.jsonl`). */
export function journalPoints(text) {
	return text.split("\n").flatMap((line) => {
		try {
			const { t, "7j": week } = JSON.parse(line);
			return [{ at: Date.parse(t), percent: week.pct, resetAt: Date.parse(week.reset) }];
		} catch {
			return []; // Ligne vide, d'une mise à jour, ou coupée pendant une écriture.
		}
	});
}
