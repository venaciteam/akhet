/**
 * Prévision : la limite tombera-t-elle avant la remise à zéro ? Mêmes règles et
 * mêmes essais dans `windows/src/prevision.rs` et `mac/…/Forecast.swift`.
 *
 * Sur 7 jours, le rythme des 8 dernières heures, prolongé jusqu'à la remise à
 * zéro ; sur les autres fenêtres, la moyenne depuis leur début. Le calcul se fait
 * à l'heure qu'il est, pas à celle du dernier relevé, qui peut dater.
 */

import { SPAN } from "./history.js";

const HOUR = 3_600_000;
export const FIVE_HOURS = 5 * HOUR;
export const WEEK = 7 * 24 * HOUR;

/**
 * De combien le pourcentage prévu doit dépasser 100 % pour allumer le signal, ou
 * passer dessous pour l'éteindre : les pourcentages sont entiers.
 */
const MARGIN = 2;

/** Temps écoulé avant de prévoir : 8 h sur 7 jours, 30 min sur 5 h. */
const minElapsed = (duration) => (duration === WEEK ? SPAN : duration / 10);

/**
 * Pourcentage attendu à la remise à zéro, ou null s'il n'y a rien à prévoir.
 *
 * @param {{percent: number, resetAt: number, duration: number}} window
 * @param {{at: number, percent: number}|null} reference d'où mesurer le rythme ;
 *   à défaut, le début de la fenêtre, à 0 %
 */
export function percentAtReset({ percent, resetAt, duration }, reference, now) {
	if (!(resetAt > now) || !(duration > 0)) return null;
	const start = resetAt - duration;
	if (now - start < minElapsed(duration)) return null;
	// Rien à prolonger sous 1 %, plus rien à prévoir une fois la limite atteinte.
	if (!(percent >= 1 && percent < 100)) return null;

	const from = reference ?? { at: start, percent: 0 };
	if (now <= from.at) return null;
	// Jamais négatif : un compteur remis à zéro en cours de semaine baisse, sans
	// que le rythme s'inverse.
	const rate = Math.max(0, percent - from.percent) / (now - from.at);
	return percent + rate * (resetAt - now);
}

/** La limite tombe-t-elle avant la remise à zéro ? `warned` : signal déjà allumé. */
export function runsOut(window, reference, now, warned = false) {
	const expected = percentAtReset(window, reference, now);
	return expected !== null && expected > window.percent && expected > (warned ? 100 - MARGIN : 100 + MARGIN);
}
