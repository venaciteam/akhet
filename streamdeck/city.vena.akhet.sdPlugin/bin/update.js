/** Mise à jour du plugin, commune aux panneaux des deux touches. */

import streamDeck from "@elgato/streamdeck";

import { DOWNLOAD_URL, UpdateChecker } from "../lib/update.js";

let checker = null;

async function publish() {
	try {
		await streamDeck.ui.sendToPropertyInspector({ kind: "update", ...checker.state });
	} catch {
		/* Le panneau peut avoir été fermé pendant la recherche. */
	}
}

/** Messages du panneau : son ouverture (`probe`) et les appuis sur le bouton. */
export async function handleUpdateMessage({ probe, updateAction } = {}) {
	checker ??= new UpdateChecker({ version: streamDeck.info.plugin.version });

	if (probe) {
		checker.refresh();
	} else if (updateAction === "check") {
		const search = checker.check();
		await publish();
		const error = await search;
		if (error) streamDeck.logger.warn(`Recherche de mise à jour impossible : ${error.message}`);
	} else if (updateAction === "download") {
		await streamDeck.system.openUrl(DOWNLOAD_URL);
		checker.opened();
	} else {
		return;
	}
	await publish();
}
