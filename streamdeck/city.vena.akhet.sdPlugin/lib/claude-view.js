import { FIVE_HOURS, WEEK } from "./forecast.js";
import { DEFAULT_LOOK, DEFAULT_STRINGS, renderGauge } from "./render.js";
import { selectedWindow } from "./windows.js";

export const CLAUDE_WINDOWS = ["five_hour", "seven_day"];
export const CLAUDE_DEFAULT_SETTINGS = { window: "five_hour", ...DEFAULT_LOOK };

const limit = (win, duration) =>
	win && { percent: Math.max(0, Math.min(100, win.precisePercent ?? win.usedPercent)), resetAt: win.resetAt, duration };

/** Les fenêtres d'un relevé, telles que la prévision les attend. */
export const claudeLimits = (data) => ({ five_hour: limit(data.five_hour, FIVE_HOURS), seven_day: limit(data.seven_day, WEEK) });

/** `warnings` : par fenêtre, limite prévue avant la remise à zéro (`LimitWatch`). */
export function renderClaudeGauge({ data, stale, warnings = {}, settings = {}, strings = DEFAULT_STRINGS, now = Date.now() }) {
	const options = { ...CLAUDE_DEFAULT_SETTINGS, ...settings };
	const key = selectedWindow(data, options.window, CLAUDE_WINDOWS);
	const win = data?.[key];
	// Remise à zéro depuis le relevé : son pourcentage ne vaut plus rien.
	const current = win && !(win.resetAt != null && win.resetAt <= now) ? win : null;
	return renderGauge({
		...options,
		title: "Claude",
		percent: current?.usedPercent ?? null,
		resetAt: current?.resetAt ?? null,
		windowKey: key,
		strings,
		stale,
		warning: warnings[key],
		now,
	});
}
