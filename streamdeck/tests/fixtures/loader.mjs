export function resolve(specifier, context, nextResolve) {
	if (specifier === "../lib/codex.js" && context.parentURL?.endsWith("/bin/codex-action.js")) {
		return { url: new URL("./provider.mjs", import.meta.url).href, shortCircuit: true };
	}
	return nextResolve(specifier, context);
}
