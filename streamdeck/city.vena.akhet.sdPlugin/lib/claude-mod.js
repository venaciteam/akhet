/**
 * Le mod d'Akhet dans Claude Code : le poser, le mettre à jour, le retirer.
 *
 * Tout passe par les commandes officielles `claude plugin` : Akhet ne modifie
 * jamais lui-même les réglages de Claude Code. Le mod est copié dans
 * `~/.claude/akhet-mod` avant d'être déclaré, car Claude Code le lit à cet
 * endroit : désinstaller le plugin Stream Deck ne le casse pas. Mêmes règles
 * dans `windows/src/mod_claude.rs` et `mac/…/ClaudeMod.swift`.
 */

import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, cp, readFile, readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MARKETPLACE = "akhet";
const MOD_ID = `akhet@${MARKETPLACE}`;
const COMMAND_TIMEOUT_MS = 60_000;

/** Erreur porteuse d'un code exploitable par l'appelant. */
export class ClaudeModError extends Error {
	constructor(code, detail = "") {
		super(detail ? `${code} : ${detail}` : code);
		this.name = "ClaudeModError";
		this.code = code;
	}
}

async function subfolders(path) {
	try {
		const entries = await readdir(path, { withFileTypes: true });
		return entries.filter((entry) => entry.isDirectory()).map((entry) => join(path, entry.name));
	} catch {
		return []; // Dossier absent : l'appli Claude n'est pas installée ici.
	}
}

/** Exécutables fournis avec l'appli Claude, le plus récent en premier. */
async function desktopExecutables(root, filename) {
	const candidates = [];
	for (const version of await subfolders(root)) {
		for (const folder of [version, ...(await subfolders(version))]) candidates.push(join(folder, filename));
	}

	const dated = await Promise.all(
		candidates.map(async (path) => ({ path, time: await stat(path).then((s) => s.mtimeMs).catch(() => 0) })),
	);
	return dated.sort((a, b) => b.time - a.time).map((candidate) => candidate.path);
}

async function desktopRoots({ isWindows, env, home }) {
	if (!isWindows) return [join(home, "Library", "Application Support")];

	const roots = [env.APPDATA || join(home, "AppData", "Roaming")];
	// Appli venue du Microsoft Store : ses données sont dans son paquet.
	for (const folder of await subfolders(join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "Packages"))) {
		if (basename(folder).startsWith("Claude_")) roots.push(join(folder, "LocalCache", "Roaming"));
	}
	return roots;
}

/** Stream Deck n'hérite pas toujours du PATH du terminal : on regarde aussi l'appli Claude. */
export async function findClaudeExecutable({ platform = process.platform, env = process.env, home = homedir() } = {}) {
	const isWindows = platform === "win32";
	const filename = isWindows ? "claude.exe" : "claude";
	const embedded = isWindows ? filename : join("claude.app", "Contents", "MacOS", filename);

	const candidates = [join(home, ".local", "bin", filename)];
	for (const dir of (env.PATH || "").split(delimiter).filter(Boolean)) candidates.push(join(dir, filename));
	if (!isWindows) candidates.push("/opt/homebrew/bin/claude", "/usr/local/bin/claude");
	for (const root of await desktopRoots({ isWindows, env, home })) {
		candidates.push(...(await desktopExecutables(join(root, "Claude", "claude-code"), embedded)));
	}

	for (const path of new Set(candidates)) {
		try {
			await access(path, isWindows ? constants.F_OK : constants.X_OK);
			if ((await stat(path)).isFile()) return path;
		} catch {
			// Candidat suivant.
		}
	}
	throw new ClaudeModError("not_found");
}

async function runClaude(executable, args) {
	try {
		const { stdout } = await execFileAsync(executable, args, {
			windowsHide: true,
			shell: false,
			timeout: COMMAND_TIMEOUT_MS,
			cwd: homedir(),
		});
		return stdout;
	} catch (err) {
		// Le panneau renvoie aux journaux : ils doivent dire quelle commande a échoué.
		const reason = String(err?.stderr || err?.code || "").trim().slice(0, 200);
		throw new ClaudeModError("command_failed", `${args.slice(0, 3).join(" ")} (${reason})`);
	}
}

const numbers = (version) => String(version ?? "").split(/[.\-+]/, 3).map((part) => Number.parseInt(part, 10) || 0);

export function isOlder(a, b) {
	const [left, right] = [numbers(a), numbers(b)];
	for (let i = 0; i < 3; i++) {
		if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) < (right[i] ?? 0);
	}
	return false;
}

const isSameFolder = (a, b) => typeof a === "string" && resolve(a).toLowerCase() === resolve(b).toLowerCase();

const versionOf = async (mod) => JSON.parse(await readFile(join(mod, ".claude-plugin", "plugin.json"), "utf8")).version;

export class ClaudeModInstaller {
	#pending = null;

	/**
	 * @param {{source: string, target?: string, find?: Function, run?: Function}} options
	 *   `source` : le mod livré avec le plugin ; `target` : sa copie durable.
	 */
	constructor({ source, target = join(homedir(), ".claude", "akhet-mod"), find = findClaudeExecutable, run = runClaude }) {
		this.source = source;
		this.target = target;
		this.find = find;
		this.run = run;
	}

	async #list(executable, ...args) {
		return JSON.parse(await this.run(executable, ["plugin", ...args, "list", "--json"]));
	}

	async #entry(executable, id = MOD_ID) {
		return (await this.#list(executable)).find((entry) => entry.id === id) ?? null;
	}

	/**
	 * Une appli Akhet plus récente a pu poser un mod plus récent : on n'y touche
	 * pas.
	 */
	#judge(entry, version) {
		if (!entry || entry.enabled === false) return "not_installed";
		return isOlder(entry.version, version) || !isSameFolder(entry.readFromFolder, this.target) ? "outdated" : "installed";
	}

	/** @returns {Promise<"missing"|"not_installed"|"outdated"|"installed"|"unavailable">} */
	async status() {
		try {
			return this.#judge(await this.#entry(await this.find()), await versionOf(this.source));
		} catch (err) {
			return err?.code === "not_found" ? "missing" : "unavailable";
		}
	}

	/** Un double appui ne doit pas lancer deux installations à la fois. */
	#exclusive(work) {
		this.#pending ??= work().finally(() => {
			this.#pending = null;
		});
		return this.#pending;
	}

	/** Pose, répare ou met à jour : la même suite vaut pour les trois. */
	install() {
		return this.#exclusive(async () => {
			const executable = await this.find();
			const version = await versionOf(this.source);
			if (this.#judge(await this.#entry(executable), version) !== "installed") await this.#place(executable, version);
		});
	}

	async #place(executable, version) {
		// Réactiver un mod plus récent que celui d'Akhet ne doit pas l'écraser.
		const onDisk = await versionOf(this.target).catch(() => null);
		if (onDisk === null || !isOlder(version, onDisk)) {
			await rm(this.target, { recursive: true, force: true });
			await cp(this.source, this.target, { recursive: true });
		}
		// Redéclarer la marketplace repointe aussi une installation venue d'ailleurs.
		await this.run(executable, ["plugin", "marketplace", "add", this.target]);

		const entry = await this.#entry(executable);
		if (!entry) {
			await this.run(executable, ["plugin", "install", MOD_ID, "--scope", "user"]);
			return;
		}
		if (isOlder(entry.version, version)) await this.run(executable, ["plugin", "update", MOD_ID]);
		if (entry.enabled === false) await this.run(executable, ["plugin", "enable", MOD_ID]);
	}

	uninstall() {
		return this.#exclusive(async () => {
			const executable = await this.find();
			// Chaque commande échoue quand sa cible n'est plus là : on regarde avant.
			if (await this.#entry(executable)) {
				await this.run(executable, ["plugin", "uninstall", MOD_ID, "--scope", "user"]);
			}
			if ((await this.#list(executable, "marketplace")).some((entry) => entry.name === MARKETPLACE)) {
				await this.run(executable, ["plugin", "marketplace", "remove", MARKETPLACE]);
			}
			await rm(this.target, { recursive: true, force: true });
		});
	}
}
