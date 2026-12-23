import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

import { UpdateChecker } from "../city.vena.akhet.sdPlugin/lib/update.js";

const PLUGIN = new URL("../city.vena.akhet.sdPlugin/", import.meta.url);

const release = (tag, ...names) => ({ ok: true, status: 200, json: async () => ({ tag_name: tag, assets: names.map((name) => ({ name })) }) });

async function search(version, answer) {
	const checker = new UpdateChecker({ version, fetch: async () => (answer instanceof Error ? Promise.reject(answer) : answer) });
	const error = await checker.check();
	return { ...checker.state, error: error?.message };
}

test("a newer release with the plugin is offered", async () => {
	const { status, version, latest } = await search("0.1.9.0", release("v0.10.0", "Akhet-Setup.exe", "Akhet.streamDeckPlugin"));
	assert.deepEqual([status, version, latest], ["available", "0.1.9", "0.10.0"]);
});

test("the same, an older or an incomplete release is not", async () => {
	for (const [tag, ...names] of [["v0.1.2", "Akhet.streamDeckPlugin"], ["v0.1.1", "Akhet.streamDeckPlugin"], ["v0.2.0", "Akhet-Setup.exe"]]) {
		const { status, latest } = await search("0.1.2.0", release(tag, ...names));
		assert.deepEqual([status, latest], ["current", null], tag);
	}
});

test("a refusal, an odd answer or no network ends as a failure, never as « up to date »", async () => {
	for (const answer of [{ ok: false, status: 403 }, release("brouillon", "Akhet.streamDeckPlugin"), { ok: true, json: async () => ({ message: "?" }) }, new Error("hors ligne")]) {
		const { status, error } = await search("0.1.2.0", answer);
		assert.equal(status, "failed");
		assert.ok(error);
	}
});

test("one search at a time, and nothing before the first click", async () => {
	let calls = 0;
	const checker = new UpdateChecker({ version: "0.1.2.0", fetch: async () => (calls++, release("v0.1.2", "Akhet.streamDeckPlugin")) });
	checker.refresh();
	assert.deepEqual([checker.state.status, calls], ["idle", 0]);
	await Promise.all([checker.check(), checker.check()]);
	assert.equal(calls, 1);
	// Panneau rouvert plus tard : « à jour » ne vaut plus rien.
	checker.refresh();
	assert.equal(checker.state.status, "idle");
});

test("every language has every message, with its numbers", async () => {
	const files = (await readdir(PLUGIN)).filter((name) => /^[a-z]{2}(_[A-Z]{2})?\.json$/.test(name));
	assert.equal(files.length, 8);
	for (const file of files) {
		const { update } = JSON.parse(await readFile(new URL(file, PLUGIN), "utf8")).Localization.pi;
		for (const key of ["check", "download", "working", "failed", "opened"]) assert.ok(update[key], `${file} ${key}`);
		for (const key of ["idle", "current", "available"]) assert.ok(update[key].includes("{version}"), `${file} ${key}`);
		assert.ok(update.available.includes("{latest}"), file);
	}
});
