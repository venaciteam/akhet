/**
 * Met une partie du panneau avant ou après les réglages. Déjà en place, elle ne
 * bouge pas : un élément déplacé perd la saisie en cours.
 */
function placeAroundSettings(id, first) {
	const settings = document.getElementById("settings");
	const part = document.getElementById(id);
	const isFirst = Boolean(settings.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_PRECEDING);
	if (isFirst !== first) settings[first ? "before" : "after"](part);
}
