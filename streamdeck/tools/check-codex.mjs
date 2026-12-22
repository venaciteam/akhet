import { findCodexExecutable, readCodexRateLimits, normalizeRateLimits } from "../city.vena.akhet.sdPlugin/lib/codex.js";
try {
	const executable = await findCodexExecutable(process.argv[2]);
	const data = normalizeRateLimits(await readCodexRateLimits({ executable }));
	// Uniquement les quotas normalisés : aucun jeton, e-mail ni identifiant de compte.
	console.log(JSON.stringify(data, null, 2));
} catch (error) {
	console.error(`Lecture Codex impossible : ${error.code || "unavailable"}`);
	process.exitCode = 1;
}
