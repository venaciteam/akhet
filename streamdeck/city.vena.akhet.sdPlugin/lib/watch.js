/**
 * Surveille les limites d'un service, et retient ses relevés d'une ouverture de
 * Stream Deck à l'autre.
 *
 * Le fichier est dans le dossier de données d'Akhet, commun aux applis : celui du
 * plugin est remplacé à chaque mise à jour. Que des pourcentages et des dates,
 * et seulement de quoi mesurer les 8 dernières heures.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { WEEK, runsOut } from "./forecast.js";
import { History, journalPoints } from "./history.js";

const DATA_FOLDER =
	process.platform === "win32"
		? join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Akhet")
		: join(homedir(), "Library", "Application Support", "Akhet");

// Mêmes chiffres : une écriture toutes les 10 minutes suffit.
const SAVE_EVERY = 10 * 60_000;

const valid = (now) => (p) => [p?.at, p?.percent, p?.resetAt].every(Number.isFinite) && p.resetAt > now;

export class LimitWatch {
	/** Par fenêtre : la limite tombera-t-elle avant la remise à zéro ? */
	warnings = {};
	#history = new History();
	#folder;
	#file;
	#journal;
	#saved = null;

	/**
	 * @param {string} service nom du fichier : `stream-deck-<service>.json`
	 * @param {{ folder?: string, journal?: boolean }} [options] `journal` : reprendre
	 *   aussi les relevés de l'appli Mac ou Windows, si elle est installée
	 */
	constructor(service, { folder = DATA_FOLDER, journal = false } = {}) {
		this.#folder = folder;
		this.#file = join(folder, `stream-deck-${service}.json`);
		this.#journal = journal;
	}

	/** Reprend les relevés gardés. @returns {Promise<number>} combien */
	async load(now = Date.now()) {
		const own = await readFile(this.#file, "utf8").then(JSON.parse).catch(() => []);
		const shared = this.#journal ? await readFile(join(this.#folder, "releves.jsonl"), "utf8").then(journalPoints).catch(() => []) : [];
		const points = [...(Array.isArray(own) ? own : []), ...shared].filter(valid(now)).sort((a, b) => a.at - b.at);
		for (const point of points) this.#history.add(point);
		return this.#history.points.length;
	}

	/**
	 * Note un relevé, puis juge chaque fenêtre à l'heure qu'il est.
	 *
	 * @param {number} capturedAt
	 * @param {Record<string, {percent: number, resetAt: number, duration: number}|null>} windows
	 */
	async update(capturedAt, windows, now = Date.now()) {
		const week = Object.values(windows).find((w) => w?.duration === WEEK);
		const point = week && { at: capturedAt, percent: week.percent, resetAt: week.resetAt };
		const added = valid(now)(point) && this.#history.add(point);

		for (const [key, window] of Object.entries(windows)) {
			const reference = window?.duration === WEEK ? this.#history.reference(now, window.resetAt) : null;
			this.warnings[key] = window != null && runsOut(window, reference, now, this.warnings[key]);
		}
		if (added) await this.#save(point);
	}

	async #save(point) {
		const saved = this.#saved;
		if (saved && saved.percent === point.percent && point.at - saved.at < SAVE_EVERY) return;
		this.#saved = point;
		try {
			await mkdir(this.#folder, { recursive: true });
			await writeFile(`${this.#file}.tmp`, JSON.stringify(this.#history.points), "utf8");
			await rename(`${this.#file}.tmp`, this.#file);
		} catch {
			// Sans fichier, la mémoire ne dure que le temps de cette ouverture.
		}
	}
}
