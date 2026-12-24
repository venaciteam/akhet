import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { WebSocketServer } from "../city.vena.akhet.sdPlugin/node_modules/ws/wrapper.mjs";

test("real plugin + SDK: Claude and Codex coexist, toggle independently, and tolerate Codex failure", { timeout: 20_000 }, async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	// AKHET_PLUGIN : essayer un paquet déjà fait, une fois ouvert.
	const plugin = process.env.AKHET_PLUGIN ?? join(root, "city.vena.akhet.sdPlugin");
	const fixtureRoot = join(root, ".test-runs");
	await mkdir(fixtureRoot, { recursive: true });
	const home = await mkdtemp(join(fixtureRoot, "integration-"));
	const languagePath = join(plugin, "ui", "language.json");
	const oldLanguage = await readFile(languagePath).catch(() => null);
	await mkdir(join(home, ".claude"));
	const weekEnd = Date.now() + 6 * 86400000;
	await writeFile(join(home, ".claude", "usage-snapshot.json"), JSON.stringify({
		capturedAt: Date.now(), five_hour: { usedPercent: 80, resetAt: Date.now() + 3600000 },
		seven_day: { usedPercent: 13, resetAt: weekEnd },
	}));
	// Journal de l'appli : 8 points en 8 heures. La seule moyenne de la semaine n'annoncerait rien.
	const data = process.platform === "win32" ? join(home, "Akhet") : join(home, "Library", "Application Support", "Akhet");
	await mkdir(data, { recursive: true });
	await writeFile(join(data, "releves.jsonl"), JSON.stringify({ "7j": { aff: 5, pct: 5, reset: new Date(weekEnd).toISOString() }, t: new Date(Date.now() - 8.1 * 3600000).toISOString() }) + "\n");
	const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
	await once(server, "listening");
	const uuid = "city.vena.akhet";
	const settings = { claude: { layout: "percent", window: "five_hour" }, codex: { layout: "percent", window: "primary" } };
	const actionId = context => `${uuid}.${context === "claude" ? "gauge" : "codex"}`;
	const images = {};
	const warned = context => images[context].includes("#FF3B30");
	const panel = [];
	const opened = [];
	let socket, child, stderr = "";
	let globals = { language: "fr" };
	const send = message => socket.send(JSON.stringify(message));
	const actionEvent = (event, context) => ({ event, context, action: actionId(context), device: "test-device", payload: { controller: "Keypad", coordinates: { column: context === "claude" ? 0 : 1, row: 0 }, settings: settings[context], state: 0, isInMultiAction: false } });
	const until = async (predicate, message) => {
		const deadline = Date.now() + 8000;
		while (!predicate()) {
			if (Date.now() > deadline || child?.exitCode != null) throw Error(`${message}\n${stderr}`);
			await new Promise(r => setTimeout(r, 20));
		}
	};
	server.on("connection", ws => {
		socket = ws;
		ws.on("message", raw => {
			const message = JSON.parse(raw);
			if (message.event === "registerPlugin") {
				for (const context of ["claude", "codex"]) send(actionEvent("willAppear", context));
			} else if (message.event === "getGlobalSettings") {
				send({ event: "didReceiveGlobalSettings", context: uuid, payload: { settings: globals } });
			} else if (message.event === "getSettings") {
				send(actionEvent("didReceiveSettings", message.context));
			} else if (message.event === "setSettings") {
				settings[message.context] = message.payload;
			} else if (message.event === "sendToPropertyInspector") {
				panel.push(message.payload);
			} else if (message.event === "openUrl") {
				opened.push(message.payload.url);
			} else if (message.event === "setImage") {
				images[message.context] = decodeURIComponent(message.payload.image.split(",")[1]);
			}
		});
	});
	try {
		const info = { application: { version: "6.9.0", language: "fr", platform: "windows", platformVersion: "10" },
			devices: [{ id: "test-device", name: "Test", type: 0, size: { columns: 5, rows: 3 } }], plugin: { uuid, version: "0.1.0.0" } };
		// Sans Claude trouvable : le panneau ne doit jamais lancer le vrai binaire ici.
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH"));
		child = spawn(process.execPath, ["--import", new URL("./fixtures/register.mjs", import.meta.url).href, "bin/plugin.js",
			"-port", String(server.address().port), "-pluginUUID", uuid, "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)],
			{ cwd: plugin, env: { ...env, USERPROFILE: home, HOME: home, APPDATA: home, PATH: "" }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
		child.stderr.on("data", chunk => { stderr += chunk; }); child.stdout.resume();
		await until(() => images.claude?.includes(">80 %<") && images.codex?.includes(">72 %<"), "Both gauges should render real SDK events");
		assert.ok(!warned("claude") && !warned("codex"));
		send({ ...actionEvent("propertyInspectorDidAppear", "claude"), payload: undefined });
		send({ ...actionEvent("sendToPlugin", "claude"), payload: { probe: "link" } });
		await until(() => panel.some(m => m.kind === "claude-status") && panel.some(m => m.kind === "claude-mod"), "Claude panel should receive its status");
		const status = panel.find(m => m.kind === "claude-status");
		assert.equal(status.stale, false); assert.equal(typeof status.capturedAt, "number");
		assert.deepEqual(panel.find(m => m.kind === "claude-mod"), { kind: "claude-mod", status: "missing", failed: false });
		// Sans clic, aucune recherche : la version installée, rien de plus.
		assert.deepEqual(panel.filter(m => m.kind === "update"), [{ kind: "update", status: "idle", version: "0.1.0", latest: null }]);
		send({ ...actionEvent("sendToPlugin", "claude"), payload: { updateAction: "download" } });
		await until(() => panel.some(m => m.status === "opened"), "The download should be handed to the browser");
		assert.deepEqual(opened, ["https://github.com/venaciteam/akhet/releases/latest/download/Akhet.streamDeckPlugin"]);
		panel.length = 0;
		send({ ...actionEvent("sendToPlugin", "claude"), payload: { modAction: "install" } });
		await until(() => panel.some(m => m.failed === true), "A failed install should reach the panel without stopping the plugin");
		assert.equal(panel[0].status, "working");
		send({ ...actionEvent("propertyInspectorDidDisappear", "claude"), payload: undefined });
		panel.length = 0;
		send({ ...actionEvent("propertyInspectorDidAppear", "codex"), payload: undefined });
		send({ ...actionEvent("sendToPlugin", "codex"), payload: { probe: "codex" } });
		await until(() => panel.some(m => m.kind === "update" && m.version === "0.1.0"), "The Codex panel should offer the same search");
		send({ ...actionEvent("propertyInspectorDidDisappear", "codex"), payload: undefined });
		assert.ok(images.claude.includes(">Claude<"));
		assert.ok(images.codex.includes(">Codex<"));
		send(actionEvent("keyDown", "codex"));
		await until(() => settings.codex.window === "secondary" && images.codex?.includes(">16 %<"), "Codex should toggle to weekly");
		assert.equal(settings.claude.window, "five_hour"); assert.ok(images.claude.includes(">80 %<"));
		send(actionEvent("keyDown", "claude"));
		await until(() => settings.claude.window === "seven_day" && images.claude?.includes(">13 %<"), "Claude toggle should remain unchanged");
		assert.ok(warned("claude"), "The weekly limit should be announced from the readings of the app");
		assert.equal(JSON.parse(await readFile(join(data, "stream-deck-claude.json"), "utf8")).length, 2);
		settings.claude = { ...settings.claude, style: "fill", color: "plum", showName: false };
		send(actionEvent("didReceiveSettings", "claude"));
		await until(() => images.claude.includes("#45205A") && !images.claude.includes(">Claude<"), "A new look should be drawn at once");
		assert.ok(images.codex.includes(">Codex<") && !images.codex.includes("#45205A"));
		globals = { ...globals, codexPath: "offline" };
		send({ event: "didReceiveGlobalSettings", context: uuid, payload: { settings: globals } });
		await until(() => images.codex?.includes("indisponible"), "Codex failure should be visible");
		assert.ok(images.claude.includes(">13 %<"));
		assert.equal(child.exitCode, null);
		assert.ok(!/uncaught|SyntaxError|TypeError/.test(stderr));
	} finally {
		if (child && child.exitCode == null) { child.kill(); await once(child, "close"); }
		for (const ws of server.clients) ws.terminate();
		await new Promise(r => server.close(r));
		if (oldLanguage) await writeFile(languagePath, oldLanguage);
		else await rm(languagePath, { force: true });
		// Suppression limitée au répertoire temporaire créé par ce test.
		assert.ok(resolve(home).startsWith(resolve(fixtureRoot) + sep));
		await rm(home, { recursive: true, force: true });
	}
});
