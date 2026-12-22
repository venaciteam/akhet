import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { ClaudeModError, ClaudeModInstaller, findClaudeExecutable, isOlder } from "../city.vena.akhet.sdPlugin/lib/claude-mod.js";
import { createSnapshotSource, readSnapshot } from "../city.vena.akhet.sdPlugin/lib/snapshot.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "city.vena.akhet.sdPlugin", "claude-mod");
const fixtureRoot = join(root, ".test-runs");
const MOD_ID = "akhet@akhet";

async function sandbox(work) {
	await mkdir(fixtureRoot, { recursive: true });
	const folder = await mkdtemp(join(fixtureRoot, "claude-mod-"));
	try {
		await work(folder);
	} finally {
		// Suppression limitée au répertoire temporaire créé par ce test.
		assert.ok(resolve(folder).startsWith(resolve(fixtureRoot) + sep));
		await rm(folder, { recursive: true, force: true });
	}
}

/** Faux `claude` : répond aux lectures et consigne les commandes de modification. */
function fakeClaude({ installed = [], marketplaces = [], fail = null } = {}) {
	const calls = [];
	const run = async (_executable, args) => {
		const command = args.join(" ");
		if (fail && command.includes(fail)) throw new ClaudeModError("command_failed");
		if (command === "plugin list --json") return JSON.stringify(installed);
		if (command === "plugin marketplace list --json") return JSON.stringify(marketplaces);
		calls.push(command);
		return "";
	};
	return { run, calls };
}

const bundledVersion = async () => JSON.parse(await readFile(join(source, ".claude-plugin", "plugin.json"), "utf8")).version;

test("status tells apart every state of the mod", async () => {
	const version = await bundledVersion();
	const target = join(fixtureRoot, "mod");
	const status = (installed, find = async () => "claude") =>
		new ClaudeModInstaller({ source, target, find, run: fakeClaude({ installed }).run }).status();
	const entry = { id: MOD_ID, version, enabled: true, readFromFolder: target };

	assert.equal(await status([]), "not_installed");
	assert.equal(await status([{ ...entry, enabled: false }]), "not_installed");
	assert.equal(await status([entry]), "installed");
	assert.equal(await status([{ ...entry, version: "0.0.1" }]), "outdated");
	// Une appli Akhet plus récente a posé un mod plus récent.
	assert.equal(await status([{ ...entry, version: "99.0.0" }]), "installed");
	// Le mod d'avant Akhet ne compte pas.
	assert.equal(await status([{ ...entry, id: "autre@autre" }]), "not_installed");
	// Une installation venue d'un autre dossier doit être reprise par le bouton.
	assert.equal(await status([{ ...entry, readFromFolder: join(fixtureRoot, "ailleurs") }]), "outdated");
	assert.equal(await status([], async () => { throw new ClaudeModError("not_found"); }), "missing");
	assert.equal(await new ClaudeModInstaller({ source, target, find: async () => "claude", run: async () => "pas du JSON" }).status(), "unavailable");
});

test("install copies the mod outside the plugin, then declares it", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		const { run, calls } = fakeClaude();
		await new ClaudeModInstaller({ source, target, find: async () => "claude", run }).install();

		assert.deepEqual(calls, [`plugin marketplace add ${target}`, `plugin install ${MOD_ID} --scope user`]);
		assert.equal(JSON.parse(await readFile(join(target, ".claude-plugin", "marketplace.json"), "utf8")).name, "akhet");
		assert.ok((await readFile(join(target, "hooks", "register.ts"), "utf8")).includes("session.measure"));
	});
});

test("install updates and re-enables an existing mod", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		const { run, calls } = fakeClaude({ installed: [{ id: MOD_ID, version: "0.0.1", enabled: false }] });
		await new ClaudeModInstaller({ source, target, find: async () => "claude", run }).install();

		assert.deepEqual(calls.slice(1), [`plugin update ${MOD_ID}`, `plugin enable ${MOD_ID}`]);
	});
});

test("install leaves a newer mod alone", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		const { run, calls } = fakeClaude({
			installed: [{ id: MOD_ID, version: "99.0.0", enabled: true, readFromFolder: target }],
			marketplaces: [{ name: "akhet" }],
		});
		await new ClaudeModInstaller({ source, target, find: async () => "claude", run }).install();

		assert.deepEqual(calls, []);
		await assert.rejects(stat(target), { code: "ENOENT" });
	});
});

test("re-enabling a newer mod does not overwrite its files", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		await mkdir(join(target, ".claude-plugin"), { recursive: true });
		await writeFile(join(target, ".claude-plugin", "plugin.json"), '{"version":"99.0.0"}');
		const { run, calls } = fakeClaude({ installed: [{ id: MOD_ID, version: "99.0.0", enabled: false }] });
		await new ClaudeModInstaller({ source, target, find: async () => "claude", run }).install();

		assert.deepEqual(calls, [`plugin marketplace add ${target}`, `plugin enable ${MOD_ID}`]);
		assert.equal(JSON.parse(await readFile(join(target, ".claude-plugin", "plugin.json"), "utf8")).version, "99.0.0");
	});
});

test("versions compare number by number", () => {
	assert.ok(isOlder("0.9.0", "0.10.0"));
	assert.ok(isOlder("1.0", "1.0.1"));
	assert.ok(isOlder(undefined, "0.1.0"));
	assert.ok(!isOlder("1.0.0", "1.0.0"));
	assert.ok(!isOlder("2.0.0", "1.9.9"));
});

test("uninstall removes the mod, its marketplace and its copy", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		await mkdir(target);
		await writeFile(join(target, "witness"), "x");
		const { run, calls } = fakeClaude({
			installed: [{ id: MOD_ID, version: "0.2.0", enabled: true }],
			marketplaces: [{ name: "akhet" }],
		});
		await new ClaudeModInstaller({ source, target, find: async () => "claude", run }).uninstall();

		assert.deepEqual(calls, [`plugin uninstall ${MOD_ID} --scope user`, "plugin marketplace remove akhet"]);
		await assert.rejects(readFile(join(target, "witness")), { code: "ENOENT" });
	});
});

test("uninstall tolerates a mod already gone", async () => {
	await sandbox(async (folder) => {
		const { run, calls } = fakeClaude();
		await new ClaudeModInstaller({ source, target: join(folder, "absent"), find: async () => "claude", run }).uninstall();

		assert.deepEqual(calls, []);
	});
});

test("a failed command reaches the caller and a second press does not run twice", async () => {
	await sandbox(async (folder) => {
		const target = join(folder, "akhet-mod");
		const failing = new ClaudeModInstaller({ source, target, find: async () => "claude", run: fakeClaude({ fail: "marketplace add" }).run });
		await assert.rejects(failing.install(), { code: "command_failed" });

		const { run, calls } = fakeClaude();
		const installer = new ClaudeModInstaller({ source, target, find: async () => "claude", run });
		await Promise.all([installer.install(), installer.install()]);
		assert.equal(calls.length, 2);
	});
});

test("finds Claude next to Claude Desktop when it is not on the PATH", async () => {
	await sandbox(async (folder) => {
		const build = join(folder, "Claude", "claude-code", "2.1.309", "9078b9c1d466");
		await mkdir(build, { recursive: true });
		const executable = join(build, "claude.exe");
		await writeFile(executable, "fixture");
		const options = { platform: "win32", env: { APPDATA: folder, LOCALAPPDATA: join(folder, "local"), PATH: "" }, home: join(folder, "home") };

		assert.equal(await findClaudeExecutable(options), executable);
		await rm(executable);
		await assert.rejects(findClaudeExecutable(options), { code: "not_found" });

		// Appli venue du Microsoft Store.
		const packaged = join(folder, "Packages", "Claude_pzs8sxrjxfjjc", "LocalCache", "Roaming", "Claude", "claude-code", "2.1.351", "ab");
		await mkdir(packaged, { recursive: true });
		await writeFile(join(packaged, "claude.exe"), "fixture");
		assert.equal(await findClaudeExecutable({ ...options, env: { ...options.env, LOCALAPPDATA: folder } }), join(packaged, "claude.exe"));
	});
});

test("a mod reading keeps its date while a status line rewrite does not", async () => {
	await sandbox(async (folder) => {
		const path = join(folder, "usage-snapshot.json");
		const write = (capturedAt, source) => writeFile(path, JSON.stringify({ capturedAt, source, seven_day: { usedPercent: 34, resetAt: 1 } }));
		const read = createSnapshotSource(path);

		await write(1000, "statusline");
		assert.equal((await read()).capturedAt, 1000);
		await write(2000, "statusline");
		assert.equal((await read()).capturedAt, 1000);

		await write(3000, "mod");
		assert.equal((await read()).capturedAt, 3000);
		await write(4000, "mod");
		const reading = await read();
		assert.equal(reading.capturedAt, 4000);
		assert.equal(reading.source, "mod");
	});
});

test("a snapshot without usable figures is refused, a future date is brought back to now", async () => {
	await sandbox(async (folder) => {
		const path = join(folder, "usage-snapshot.json");
		const parse = async (content) => {
			await writeFile(path, content);
			return readSnapshot(path, 1000);
		};
		assert.equal(await parse('{"capturedAt":17979'), null);
		assert.equal(await parse('{"capturedAt":900,"seven_day":null}'), null);
		assert.equal(await parse('{"seven_day":{"usedPercent":5}}'), null);
		assert.equal((await parse('{"capturedAt":86400000,"seven_day":{"usedPercent":5}}')).capturedAt, 1000);
	});
});
