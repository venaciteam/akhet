import { DEFAULT_LOOK, DEFAULT_STRINGS, renderGauge } from "./render.js";
import { selectedWindow } from "./windows.js";

export const CODEX_WINDOWS = ["primary", "secondary"];
export const CODEX_DEFAULT_SETTINGS = { window: "primary", ...DEFAULT_LOOK };

export function windowLabel(window, key, french = false) {
	const minutes = window?.windowDurationMins;
	if (!minutes) return key === "primary" ? (french ? "courte" : "short") : (french ? "longue" : "long");
	if (minutes % 1440 === 0) return `${minutes / 1440}${french ? "j" : "d"}`;
	if (minutes % 60 === 0) return `${minutes / 60}h`;
	return `${minutes}m`;
}

const limit = (win) => win && { percent: win.usedPercent, resetAt: win.resetAt, duration: win.windowDurationMins * 60_000 };

/** Les fenêtres d'un relevé, telles que la prévision les attend. */
export const codexLimits = (data) => ({ primary: limit(data.primary), secondary: limit(data.secondary) });

/** `warnings` : par fenêtre, limite prévue avant la remise à zéro (`LimitWatch`). */
export function renderCodexGauge({ state, warnings = {}, settings = {}, strings = DEFAULT_STRINGS, french = false, now = Date.now() }) {
	const options = { ...CODEX_DEFAULT_SETTINGS, ...settings };
	const key = selectedWindow(state.data, options.window, CODEX_WINDOWS);
	const win = state.data?.[key];
	// Au reset, ne jamais présenter l'ancienne mesure comme un quota actuel.
	const expired = win?.resetAt != null && win.resetAt <= now;
	return renderGauge({
		...options,
		title: "Codex",
		percent: win?.usedPercent ?? null,
		resetAt: win?.resetAt ?? null,
		windowKey: key,
		stale: state.stale || expired,
		warning: warnings[key] && !expired,
		now,
		strings: {
			...strings,
			waiting: state.error ? (french ? "indisponible" : "unavailable") : strings.waiting,
			windowShort: {
				primary: windowLabel(state.data?.primary, "primary", french),
				secondary: windowLabel(state.data?.secondary, "secondary", french),
			},
		},
	});
}
