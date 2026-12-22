/** Lecture seule des quotas via le protocole officiel Codex app-server.
 * Aucun jeton n'est lu par le plugin et aucune conversation n'est créée.
 */
import { spawn } from "node:child_process";
import { access, readdir, stat } from "node:fs/promises";
import { constants, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

// Présenté à Codex à chaque lecture.
const { version: VERSION } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export class CodexUsageError extends Error {
	constructor(code) {
		super(code);
		this.name = "CodexUsageError";
		this.code = code;
	}
}

/** Les applications graphiques n'héritent pas toujours du PATH du terminal. */
export async function findCodexExecutable(customPath = "", {
	platform = process.platform, env = process.env, home = homedir(),
} = {}) {
	const valid = async (path) => {
		try {
			if (platform === "win32" && !path.toLowerCase().endsWith(".exe")) return false;
			await access(path, platform === "win32" ? constants.F_OK : constants.X_OK);
			return (await stat(path)).isFile();
		} catch { return false; }
	};
	if (customPath.trim()) {
		const path = customPath.trim();
		if (!isAbsolute(path) || !await valid(path)) throw new CodexUsageError("invalid_path");
		return path;
	}
	const candidates = [];
	if (platform === "win32") {
		const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
		const root = join(local, "OpenAI", "Codex", "bin");
		try {
			const dirs = await readdir(root, { withFileTypes: true });
			const versions = await Promise.all(dirs.filter(d => d.isDirectory()).map(async d => {
				const path = join(root, d.name, "codex.exe");
				return { path, time: await stat(path).then(s => s.mtimeMs).catch(() => 0) };
			}));
			candidates.push(...versions.sort((a, b) => b.time - a.time).map(v => v.path));
		} catch { /* Pas d'application installée à cet emplacement. */ }
		// Installation officielle npm : lancer le binaire, jamais un .cmd via un shell.
		const npmRoot = join(env.APPDATA || join(home, "AppData", "Roaming"), "npm", "node_modules", "@openai");
		for (const arch of ["x86_64", "aarch64"]) {
			const target = `${arch}-pc-windows-msvc`;
			candidates.push(join(npmRoot, "codex", "vendor", target, "codex", "codex.exe"));
			for (const folder of [`codex-win32-${arch === "x86_64" ? "x64" : "arm64"}`, `codex/node_modules/@openai/codex-win32-${arch === "x86_64" ? "x64" : "arm64"}`]) {
				candidates.push(join(npmRoot, folder, "vendor", target, "codex", "codex.exe"));
			}
		}
	} else {
		for (const app of ["Codex", "ChatGPT"]) {
			for (const root of ["/Applications", join(home, "Applications")]) {
				candidates.push(join(root, `${app}.app`, "Contents", "Resources", "codex"));
			}
		}
		candidates.push("/opt/homebrew/bin/codex", "/usr/local/bin/codex", join(home, ".local", "bin", "codex"));
	}
	const filename = platform === "win32" ? "codex.exe" : "codex";
	for (const dir of (env.PATH || "").split(delimiter).filter(Boolean)) candidates.push(join(dir, filename));
	for (const path of new Set(candidates)) if (await valid(path)) return path;
	throw new CodexUsageError("not_installed");
}

function rpcError(error) {
	// Le texte distant peut contenir des détails privés : ne jamais le journaliser.
	const text = String(error?.message || "");
	if (/auth|sign.?in|log.?in|token|401|403|chatgpt.*required/i.test(text)) return new CodexUsageError("sign_in");
	if (/method not found|unknown method|unsupported|not supported|api.?key/i.test(text)) return new CodexUsageError("unsupported");
	return new CodexUsageError("unavailable");
}

/** Un processus borné par lecture : reconnexion et mise à jour du compte à chaque minute. */
export function readCodexRateLimits({ executable, timeoutMs = 20_000, spawnProcess = spawn } = {}) {
	return new Promise((resolve, reject) => {
		let child;
		let buffer = "";
		let finished = false;
		let phase = "initialize";
		const timer = setTimeout(() => finish(new CodexUsageError("timeout")), timeoutMs);
		function finish(error, result) {
			if (finished) return;
			finished = true;
			clearTimeout(timer);
			child?.stdin?.end();
			child?.kill();
			if (error) reject(error); else resolve(result);
		}
		function send(message) {
			child.stdin.write(JSON.stringify(message) + "\n");
		}
		try {
			child = spawnProcess(executable, ["app-server", "--listen", "stdio://"], {
				windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"],
				// Le protocole ne dépend d'aucun projet et n'a pas à charger ses réglages.
				cwd: homedir(),
			});
		} catch { finish(new CodexUsageError("unavailable")); return; }
		child.on("error", () => finish(new CodexUsageError("unavailable")));
		child.on("close", () => finish(new CodexUsageError("unavailable")));
		child.stdin.on("error", () => finish(new CodexUsageError("unavailable")));
		child.stderr.resume();
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			if (finished) return;
			buffer += chunk;
			if (buffer.length > 2_000_000) { finish(new CodexUsageError("unavailable")); return; }
			let end;
			while (!finished && (end = buffer.indexOf("\n")) !== -1) {
				const line = buffer.slice(0, end);
				buffer = buffer.slice(end + 1);
				let message;
				try { message = JSON.parse(line); } catch { continue; }
				const expectedId = phase === "initialize" ? 1 : 2;
				if (message.id !== expectedId || message.method) continue;
				if (message.error) { finish(rpcError(message.error)); return; }
				if (!message.result || typeof message.result !== "object") {
					finish(new CodexUsageError("unavailable")); return;
				}
				if (phase === "initialize") {
					phase = "limits";
					send({ method: "initialized" });
					send({ id: 2, method: "account/rateLimits/read" });
				} else finish(null, message.result);
			}
		});
		send({ id: 1, method: "initialize", params: {
			clientInfo: { name: "akhet_streamdeck", title: "Akhet", version: VERSION },
		} });
	});
}

function normalizeWindow(window) {
	if (!window || typeof window.usedPercent !== "number" || !Number.isFinite(window.usedPercent)) return null;
	const seconds = window.resetsAt;
	return {
		usedPercent: Math.max(0, Math.min(100, window.usedPercent)),
		resetAt: typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
		windowDurationMins: typeof window.windowDurationMins === "number" && window.windowDurationMins > 0
			&& Number.isFinite(window.windowDurationMins) ? window.windowDurationMins : null,
	};
}

export function normalizeRateLimits(result, now = Date.now()) {
	const map = result?.rateLimitsByLimitId;
	// La vue multi-quota fait autorité. Ne jamais additionner des quotas indépendants.
	const bucket = map && Object.keys(map).length ? map.codex : result?.rateLimits;
	if (!bucket) throw new CodexUsageError("no_limits");
	const primary = normalizeWindow(bucket.primary);
	const secondary = normalizeWindow(bucket.secondary);
	if (!primary && !secondary) throw new CodexUsageError("no_limits");
	return { capturedAt: now, source: "codex-app-server", primary, secondary };
}

/** Cache partagé par toutes les touches Codex, isolé de la source Claude. */
export class CodexUsageProvider {
	constructor({ read = readCodexRateLimits, find = findCodexExecutable, now = Date.now } = {}) {
		this.read = read;
		this.find = find;
		this.now = now;
		this.data = null;
		this.error = null;
		this.lastAttempt = -Infinity;
		this.pending = null;
		this.path = "";
		this.generation = 0;
	}
	configure(path = "") {
		path = typeof path === "string" ? path.trim() : "";
		if (path === this.path) return;
		this.path = path;
		this.generation++;
		this.data = null;
		this.error = null;
		this.lastAttempt = -Infinity;
	}
	get state() {
		return { data: this.data, error: this.error,
			stale: !!this.error || !this.data || this.now() - this.data.capturedAt > 180_000 };
	}
	async refresh() {
		if (this.pending) return this.pending;
		if (this.now() - this.lastAttempt < 60_000) return;
		this.lastAttempt = this.now();
		const generation = this.generation;
		const path = this.path;
		this.pending = (async () => {
			try {
				const executable = await this.find(path);
				const raw = await this.read({ executable });
				const data = normalizeRateLimits(raw, this.now());
				if (generation !== this.generation) return;
				this.data = data;
				this.error = null;
			} catch (error) {
				if (generation !== this.generation) return;
				this.error = error instanceof CodexUsageError ? error.code : "unavailable";
				// Ne pas montrer les quotas du compte précédent après une déconnexion.
				if (["sign_in", "no_limits", "unsupported"].includes(this.error)) this.data = null;
			}
		})().finally(() => { this.pending = null; });
		return this.pending;
	}
}
