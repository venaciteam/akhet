import { DEFAULT_STRINGS, renderGauge } from "./render.js";
import { selectedWindow } from "./windows.js";

export const CODEX_WINDOWS = ["primary", "secondary"];
export const CODEX_DEFAULT_SETTINGS = { window: "primary", labelMode: "plain", layout: "time" };

export function windowLabel(window, key, french = false) {
	const minutes = window?.windowDurationMins;
	if (!minutes) return key === "primary" ? (french ? "courte" : "short") : (french ? "longue" : "long");
	if (minutes % 1440 === 0) return `${minutes / 1440}${french ? "j" : "d"}`;
	if (minutes % 60 === 0) return `${minutes / 60}h`;
	return `${minutes}m`;
}

export function renderCodexGauge({ state, settings = {}, strings = DEFAULT_STRINGS, french = false, now = Date.now() }) {
	const options = { ...CODEX_DEFAULT_SETTINGS, ...settings };
	const key = selectedWindow(state.data, options.window, CODEX_WINDOWS);
	const win = state.data?.[key];
	// Au reset, ne jamais présenter l'ancienne mesure comme un quota actuel.
	const expired = win?.resetAt != null && win.resetAt <= now;
	return renderGauge({
		title: "Codex",
		percent: win?.usedPercent ?? null,
		resetAt: win?.resetAt ?? null,
		windowKey: key,
		labelMode: options.labelMode,
		layout: options.layout,
		stale: state.stale || expired,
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
