/**
 * Lecture de `~/.claude/usage-snapshot.json`, écrit par le mod d'Akhet dans
 * Claude Code. Un simple fichier local : aucune requête, aucun jeton. Mêmes
 * règles dans `windows/src/source.rs` et `mac/…/UsageSource.swift`.
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const SNAPSHOT_PATH = join(homedir(), ".claude", "usage-snapshot.json");

const validWindow = (win) => (Number.isFinite(win?.usedPercent) ? win : null);

export async function readSnapshot(path = SNAPSHOT_PATH, now = Date.now()) {
	let parsed;
	try {
		parsed = JSON.parse(await readFile(path, "utf8"));
	} catch {
		return null; // Mod pas encore posé, ou lecture pendant une écriture : repris au cycle suivant.
	}

	const five_hour = validWindow(parsed?.five_hour);
	const seven_day = validWindow(parsed?.seven_day);
	if ((!five_hour && !seven_day) || !Number.isFinite(parsed.capturedAt)) return null;

	return {
		// Une horloge remise à l'heure ne doit pas figer l'affichage dans le futur.
		capturedAt: parsed.capturedAt - now > 60_000 ? now : parsed.capturedAt,
		source: parsed.source === "mod" ? "mod" : "statusline",
		five_hour,
		seven_day,
	};
}

const signature = (snapshot) =>
	["five_hour", "seven_day"].map((key) => `${snapshot[key]?.usedPercent}@${snapshot[key]?.resetAt}`).join("|");

/**
 * Lecteur à mémoire. Une ligne d'état de terminal réécrit les mêmes valeurs sans
 * cesse : sa date ne prouve pas qu'une réponse est arrivée, le relevé garde donc
 * celle où ses valeurs sont apparues. Le mod, lui, n'écrit qu'après une réponse :
 * sa date est prise telle quelle.
 *
 * @returns {() => Promise<{capturedAt: number, source: string, five_hour: object|null, seven_day: object|null}|null>}
 */
export function createSnapshotSource(path = SNAPSHOT_PATH) {
	let last = null;

	return async function read() {
		const snapshot = await readSnapshot(path);
		if (!snapshot) return null;

		const unchanged = last && signature(last) === signature(snapshot);
		if (!unchanged || snapshot.source === "mod") last = snapshot;
		return last;
	};
}
