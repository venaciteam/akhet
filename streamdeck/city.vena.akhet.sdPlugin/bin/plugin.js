/**
 * Akhet pour Stream Deck : la touche Claude. La touche Codex est dans
 * `codex-action.js`.
 *
 * Une seule source, sans réseau : le fichier local écrit par le mod d'Akhet
 * dans Claude Code (`lib/snapshot.js`). Seule la recherche d'une mise à jour,
 * à la demande, va sur Internet (`update.js`).
 */

import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import streamDeck, { SingletonAction } from "@elgato/streamdeck";

import { ClaudeModInstaller } from "../lib/claude-mod.js";
import { CLAUDE_DEFAULT_SETTINGS, CLAUDE_WINDOWS, claudeLimits, renderClaudeGauge } from "../lib/claude-view.js";
import { createSnapshotSource } from "../lib/snapshot.js";
import { LimitWatch } from "../lib/watch.js";
import { nextWindow } from "../lib/windows.js";
import "./codex-action.js";
import { handleUpdateMessage } from "./update.js";

const ACTION_UUID = "city.vena.akhet.gauge";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const TICK_MS = 5_000; // Relecture du fichier et compte à rebours.

// Au-delà, la touche passe en gris. Le chiffre n'arrive qu'avec une réponse de
// Claude Code : 90 % du temps, il a moins de 20 minutes.
const STALE_AFTER_MS = 60 * 60_000;

/**
 * Chaînes affichées sur la touche. `language` vaut undefined en mode
 * automatique : le SDK suit alors la langue de Stream Deck, puis l'anglais.
 */
function buildStrings(language) {
	const t = (key) => streamDeck.i18n.t(key, language);
	return {
		waiting: t("key.waiting"),
		percent: t("format.percent"),
		lessThanMinute: t("format.lessThanMinute"),
		minutes: t("format.minutes"),
		hoursMinutes: t("format.hoursMinutes"),
		days: t("format.days"),
		daysHours: t("format.daysHours"),
		windowShort: {
			five_hour: t("window.fiveHour.short"),
			seven_day: t("window.sevenDay.short"),
		},
	};
}

const stringsCache = new Map();

function stringsFor(language) {
	const key = language ?? "__auto__";
	if (!stringsCache.has(key)) stringsCache.set(key, buildStrings(language));
	return stringsCache.get(key);
}

// Réglages communs à toutes les touches (langue, chemin de Codex), en cache
// pour éviter un aller-retour à chaque rendu.
let globalSettings = {};

async function refreshGlobalSettings() {
	try {
		globalSettings = (await streamDeck.settings.getGlobalSettings()) ?? {};
	} catch (err) {
		streamDeck.logger.error(`Lecture des réglages globaux impossible : ${err?.message ?? err}`);
	}
}

/**
 * Écrit la langue choisie dans un fichier voisin du panneau, qui doit la
 * connaître avant de s'afficher : les composants sdpi figent leurs libellés au
 * chargement, et les réglages de Stream Deck n'arrivent qu'après. Recharger la
 * page n'est pas possible : elle y perdrait sa liaison avec Stream Deck.
 */
async function publishLanguage() {
	try {
		await writeFile(join(ROOT, "ui", "language.json"), JSON.stringify({ language: globalSettings.language ?? "auto" }), "utf8");
	} catch (err) {
		// Sans ce fichier, le panneau retombe sur la langue de Stream Deck.
		streamDeck.logger.warn(`Langue non publiée pour le panneau : ${err?.message ?? err}`);
	}
}

function activeLanguage() {
	const choice = globalSettings.language;
	return !choice || choice === "auto" ? undefined : choice;
}

/** Un seul relevé pour toutes les touches. */
const usage = {
	data: null,
	read: createSnapshotSource(),
	watch: new LimitWatch("claude", { journal: true }),
	get stale() {
		return !this.data || Date.now() - this.data.capturedAt > STALE_AFTER_MS;
	},
	async refresh() {
		this.data = (await this.read()) ?? this.data;
		if (this.data) await this.watch.update(this.data.capturedAt, claudeLimits(this.data));
	},
};

const modInstaller = new ClaudeModInstaller({ source: join(ROOT, "claude-mod") });

/** Écrit au panneau, s'il est ouvert. Un échec ne doit jamais coûter la jauge. */
async function sendToPanel(message) {
	if (streamDeck.ui.action?.manifestId !== ACTION_UUID) return;
	try {
		await streamDeck.ui.sendToPropertyInspector(message);
	} catch (err) {
		streamDeck.logger.warn(`État non transmis au panneau : ${err?.message ?? err}`);
	}
}

/** Pastille du panneau : à quand remonte le dernier relevé. */
function publishStatus() {
	return sendToPanel({ kind: "claude-status", capturedAt: usage.data?.capturedAt ?? null, stale: usage.stale });
}

async function publishMod(failed = false) {
	await sendToPanel({ kind: "claude-mod", status: await modInstaller.status(), failed });
}

async function runModAction(action) {
	await sendToPanel({ kind: "claude-mod", status: "working", failed: false });

	let failed = false;
	try {
		await modInstaller[action]();
	} catch (err) {
		failed = true;
		streamDeck.logger.warn(`Mod de Claude Code, ${action} impossible : ${err?.message ?? err}`);
	}
	await publishMod(failed);
}

class UsageGauge extends SingletonAction {
	manifestId = ACTION_UUID;

	onWillAppear(ev) {
		return this.#draw(ev.action, ev.payload.settings);
	}

	onDidReceiveSettings(ev) {
		return this.#draw(ev.action, ev.payload.settings);
	}

	/**
	 * Le panneau signale que sa liaison répond : c'est le moment sûr pour lui
	 * envoyer l'état, il écoute forcément.
	 */
	async onSendToPlugin(ev) {
		const { probe, modAction } = ev?.payload ?? {};

		if (probe === "link") {
			streamDeck.logger.info("Panneau connecté.");
			await publishStatus();
			await handleUpdateMessage({ probe });
			await publishMod();
		} else if (modAction === "install" || modAction === "uninstall") {
			await runModAction(modAction);
		} else {
			await handleUpdateMessage(ev?.payload);
		}
	}

	/** Un appui bascule la fenêtre affichée par cette touche. */
	async onKeyDown(ev) {
		const settings = { ...CLAUDE_DEFAULT_SETTINGS, ...ev.payload.settings };
		settings.window = nextWindow(usage.data, settings.window, CLAUDE_WINDOWS);

		await ev.action.setSettings(settings);
		await this.#draw(ev.action, settings);
	}

	async redrawAll() {
		for (const action of this.actions) {
			try {
				await this.#draw(action, await action.getSettings());
			} catch (err) {
				streamDeck.logger.error(`Échec du rendu d'une touche : ${err?.message ?? err}`);
			}
		}
	}

	async #draw(action, settings) {
		if (typeof action.setImage !== "function") return; // Molette (Stream Deck +) : non gérée.
		await action.setImage(
			renderClaudeGauge({
				data: usage.data,
				stale: usage.stale,
				warnings: usage.watch.warnings,
				settings,
				strings: stringsFor(activeLanguage()),
			}),
		);
	}
}

const gauge = new UsageGauge();
streamDeck.actions.registerAction(gauge);

// Sans ces filets, la moindre exception dans un gestionnaire d'événement arrête
// le plugin, et la touche se fige jusqu'au redémarrage de Stream Deck.
process.on("uncaughtException", (err) => {
	streamDeck.logger.error(`Exception non capturée : ${err?.stack ?? err}`);
});

process.on("unhandledRejection", (reason) => {
	streamDeck.logger.error(`Promesse rejetée sans traitement : ${reason?.stack ?? reason}`);
});

async function tick() {
	try {
		await usage.refresh();
		await gauge.redrawAll();
		await publishStatus();
	} catch (err) {
		streamDeck.logger.error(`Échec du cycle de rafraîchissement : ${err?.message ?? err}`);
	}
}

// Un changement de langue se voit tout de suite, sans attendre le prochain cycle.
streamDeck.settings.onDidReceiveGlobalSettings(async (ev) => {
	globalSettings = ev.settings ?? {};
	await publishLanguage();
	await gauge.redrawAll();
});

streamDeck.connect().then(async () => {
	// Le SDK cherche les traductions depuis le dossier courant : ailleurs que
	// dans celui du plugin, les touches afficheraient les clés brutes.
	const probe = streamDeck.i18n.t("key.waiting");
	streamDeck.logger.info(
		`langue=${streamDeck.i18n.language} cwd=${process.cwd()} traduction="${probe}"` +
			(probe === "key.waiting" ? " ← ÉCHEC : locales introuvables" : ""),
	);

	await refreshGlobalSettings();
	await publishLanguage();
	streamDeck.logger.info(`Prévision : ${await usage.watch.load()} relevés repris.`);
	await tick();
	setInterval(tick, TICK_MS);
});
