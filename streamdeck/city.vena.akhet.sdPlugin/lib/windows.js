/** Choix de la fenêtre affichée, commun aux touches Claude et Codex. */

/**
 * La fenêtre demandée, ou celle qui existe : certaines offres n'ont pas de
 * limite courte.
 */
export function selectedWindow(data, requested, keys) {
	return data?.[requested] ? requested : (keys.find((key) => data?.[key]) ?? requested);
}

/**
 * La fenêtre suivante après un appui. Sans deux fenêtres, le choix enregistré ne
 * bouge pas : il resservira quand l'autre reviendra.
 */
export function nextWindow(data, requested, keys) {
	const available = keys.filter((key) => data?.[key]);
	if (available.length < 2) return requested;
	return available[(available.indexOf(selectedWindow(data, requested, keys)) + 1) % available.length];
}
