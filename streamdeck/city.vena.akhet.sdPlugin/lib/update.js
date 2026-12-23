/**
 * Recherche d'une nouvelle version du plugin, sur GitHub et seulement à la
 * demande. Stream Deck ne met à jour seul que les plugins de sa boutique.
 */

import { isOlder } from "./claude-mod.js";

const LATEST_URL = "https://api.github.com/repos/venaciteam/akhet/releases/latest";
const FILE = "Akhet.streamDeckPlugin";
export const DOWNLOAD_URL = `https://github.com/venaciteam/akhet/releases/latest/download/${FILE}`;
const TIMEOUT_MS = 15_000;

/** Stream Deck compte en quatre nombres, les publications en trois. */
const shortVersion = (version) => version.replace(/^v/, "").split(".").slice(0, 3).join(".");

export class UpdateChecker {
	#pending = null;
	#fetch;

	constructor({ version, fetch = globalThis.fetch }) {
		this.#fetch = fetch;
		this.state = { status: "idle", version: shortVersion(version), latest: null };
	}

	/** À l'ouverture du panneau : un ancien « à jour » ou un échec ne valent plus rien. */
	refresh() {
		if (this.state.status !== "available" && !this.#pending) this.#set("idle");
	}

	/** Rend l'erreur, s'il y en a une. Un double appui ne lance pas deux recherches. */
	check() {
		this.#pending ??= this.#search().finally(() => {
			this.#pending = null;
		});
		return this.#pending;
	}

	opened() {
		this.#set("opened", this.state.latest);
	}

	#set(status, latest = null) {
		this.state = { ...this.state, status, latest };
	}

	async #search() {
		this.#set("working");
		try {
			const response = await this.#fetch(LATEST_URL, {
				headers: { Accept: "application/vnd.github+json", "User-Agent": "Akhet" },
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok) throw new Error(`réponse ${response.status}`);

			const { tag_name: tag, assets } = await response.json();
			if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("version illisible");

			// Une version peut sortir sans le plugin : rien à télécharger alors.
			const latest = shortVersion(tag);
			const isNew = isOlder(this.state.version, latest) && assets.some((asset) => asset.name === FILE);
			this.#set(isNew ? "available" : "current", isNew ? latest : null);
			return null;
		} catch (err) {
			this.#set("failed");
			return err;
		}
	}
}
