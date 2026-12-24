import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { CodexUsageProvider } from "../lib/codex.js";
import { CODEX_DEFAULT_SETTINGS, CODEX_WINDOWS, codexLimits, renderCodexGauge, windowLabel } from "../lib/codex-view.js";
import { LimitWatch } from "../lib/watch.js";
import { nextWindow } from "../lib/windows.js";
import { handleUpdateMessage } from "./update.js";

const UUID = "city.vena.akhet.codex";
const provider = new CodexUsageProvider();
const watch = new LimitWatch("codex");
let globalSettings = {};
let timer = null;
let cycle = null;
let initialized = null;
let lastError = null;

function language() {
	return globalSettings.language && globalSettings.language !== "auto" ? globalSettings.language : undefined;
}

function isFrench() {
	return (language() || streamDeck.i18n.language || "en").startsWith("fr");
}

function strings() {
	const t = key => streamDeck.i18n.t(key, language());
	return {
		waiting: t("key.waiting"), percent: t("format.percent"),
		lessThanMinute: t("format.lessThanMinute"), minutes: t("format.minutes"),
		hoursMinutes: t("format.hoursMinutes"), days: t("format.days"), daysHours: t("format.daysHours"),
	};
}

async function initialize() {
	if (!initialized) initialized = streamDeck.settings.getGlobalSettings().then(async settings => {
		globalSettings = settings || {};
		provider.configure(globalSettings.codexPath);
		await watch.load();
	}).catch(() => { initialized = null; });
	await initialized;
}

class CodexGauge extends SingletonAction {
	manifestId = UUID;
	async onWillAppear(ev) {
		await this.draw(ev.action, ev.payload.settings);
		if (!timer) timer = setInterval(() => void tick(), 5_000);
		void tick();
	}
	onWillDisappear() {
		if ([...this.actions].length === 0) {
			clearInterval(timer);
			timer = null;
		}
	}
	onDidReceiveSettings(ev) { return this.draw(ev.action, ev.payload.settings); }
	async onKeyDown(ev) {
		const settings = { ...CODEX_DEFAULT_SETTINGS, ...ev.payload.settings };
		settings.window = nextWindow(provider.state.data, settings.window, CODEX_WINDOWS);
		await ev.action.setSettings(settings);
		await this.draw(ev.action, settings);
	}
	onPropertyInspectorDidAppear() { return publishStatus(); }
	async onSendToPlugin(ev) {
		if (ev?.payload?.probe === "codex") await publishStatus();
		await handleUpdateMessage(ev?.payload);
	}
	async draw(action, settings) {
		if (typeof action.setImage !== "function") return;
		await action.setImage(renderCodexGauge({ state: provider.state, warnings: watch.warnings, settings, strings: strings(), french: isFrench() }));
	}
	async redrawAll() {
		for (const action of this.actions) {
			try { await this.draw(action, await action.getSettings()); }
			catch { streamDeck.logger.warn("Rendu de la touche Codex indisponible."); }
		}
	}
}

const gauge = new CodexGauge();
streamDeck.actions.registerAction(gauge);

async function publishStatus() {
	if (streamDeck.ui.action?.manifestId !== UUID) return;
	const { data, error, stale } = provider.state;
	try {
		await streamDeck.ui.sendToPropertyInspector({
			kind: "codex-status", error, stale, capturedAt: data?.capturedAt ?? null,
			windows: CODEX_WINDOWS.map(key => ({
				key, available: !!data?.[key], label: windowLabel(data?.[key], key, isFrench()),
			})),
		});
	} catch { /* Le panneau peut avoir été fermé pendant le rafraîchissement. */ }
}

async function tick() {
	if (cycle || [...gauge.actions].length === 0) return;
	cycle = (async () => {
		await initialize();
		await provider.refresh();
		const { data } = provider;
		if (data) await watch.update(data.capturedAt, codexLimits(data));
		if (provider.state.error !== lastError) {
			lastError = provider.state.error;
			if (lastError) streamDeck.logger.warn(`Source Codex : ${lastError}`);
		}
		await gauge.redrawAll();
		await publishStatus();
	})().catch(() => {
		streamDeck.logger.warn("Cycle de rafraîchissement Codex indisponible.");
	}).finally(() => { cycle = null; });
	return cycle;
}

streamDeck.settings.onDidReceiveGlobalSettings(async ev => {
	globalSettings = ev.settings || {};
	provider.configure(globalSettings.codexPath);
	await gauge.redrawAll();
	void tick();
});
