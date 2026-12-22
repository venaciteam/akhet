import { CodexUsageProvider as Provider, CodexUsageError } from "../../city.vena.akhet.sdPlugin/lib/codex.js";
export class CodexUsageProvider extends Provider {
	constructor() {
		super({ find: async path => path || "fixture", read: async ({ executable }) => {
			if (executable === "offline") throw new CodexUsageError("unavailable");
			return { rateLimits: {
				primary: { usedPercent: 72, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 3600 },
				secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: Math.floor(Date.now() / 1000) + 86400 },
			} };
		} });
	}
}
