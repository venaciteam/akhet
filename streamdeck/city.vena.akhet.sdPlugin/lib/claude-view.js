import { DEFAULT_STRINGS, renderGauge } from "./render.js";
import { selectedWindow } from "./windows.js";

export const CLAUDE_WINDOWS = ["five_hour", "seven_day"];
export const CLAUDE_DEFAULT_SETTINGS = { window: "five_hour", labelMode: "plain", layout: "time" };

export function renderClaudeGauge({ data, stale, settings = {}, strings = DEFAULT_STRINGS, now = Date.now() }) {
	const options = { ...CLAUDE_DEFAULT_SETTINGS, ...settings };
	const key = selectedWindow(data, options.window, CLAUDE_WINDOWS);
	const win = data?.[key];
	// Remise à zéro depuis le relevé : son pourcentage ne vaut plus rien.
	const current = win && !(win.resetAt != null && win.resetAt <= now) ? win : null;
	return renderGauge({
		title: "Claude",
		percent: current?.usedPercent ?? null,
		resetAt: current?.resetAt ?? null,
		windowKey: key,
		labelMode: options.labelMode,
		layout: options.layout,
		strings,
		stale,
		now,
	});
}
