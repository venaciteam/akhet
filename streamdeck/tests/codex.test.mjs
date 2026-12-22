import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodexUsageError, CodexUsageProvider, findCodexExecutable, normalizeRateLimits, readCodexRateLimits } from "../city.vena.akhet.sdPlugin/lib/codex.js";
import { CODEX_WINDOWS, renderCodexGauge, windowLabel } from "../city.vena.akhet.sdPlugin/lib/codex-view.js";
import { DEFAULT_STRINGS, renderGauge } from "../city.vena.akhet.sdPlugin/lib/render.js";
import { nextWindow, selectedWindow } from "../city.vena.akhet.sdPlugin/lib/windows.js";

const now = 1_800_000_000_000;
const bucket = (used = 72) => ({ primary: { usedPercent: used, windowDurationMins: 300, resetsAt: now / 1000 + 5400 }, secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: now / 1000 + 86400 } });
const response = () => ({ rateLimitsByLimitId: { codex: bucket(), other: bucket(99) }, rateLimits: bucket(1) });

test("uses the authoritative codex bucket, percentages consumed and epoch seconds", () => {
	const data = normalizeRateLimits(response(), now);
	assert.equal(data.primary.usedPercent, 72);
	assert.equal(data.primary.resetAt, now + 5_400_000);
	assert.equal(data.secondary.windowDurationMins, 10080);
	assert.equal(data.capturedAt, now);
	assert.equal(normalizeRateLimits({ rateLimits: bucket() }).primary.usedPercent, 72);
});

test("missing or invalid quota never becomes zero or an unrelated bucket", () => {
	for (const raw of [null, {}, { rateLimits: { primary: { usedPercent: null } } }, { rateLimitsByLimitId: { other: bucket() }, rateLimits: bucket() }]) {
		assert.throws(() => normalizeRateLimits(raw), { code: "no_limits" });
	}
	assert.throws(() => normalizeRateLimits({ rateLimits: { primary: { usedPercent: NaN } } }), { code: "no_limits" });
	const zero = normalizeRateLimits({ rateLimits: { primary: { usedPercent: 0, resetsAt: null } } });
	assert.equal(zero.primary.usedPercent, 0);
	assert.equal(zero.primary.resetAt, null);
	assert.equal(zero.secondary, null);
	assert.equal(normalizeRateLimits({ rateLimits: bucket(130) }).primary.usedPercent, 100);
	assert.equal(normalizeRateLimits({ rateLimits: bucket(-1) }).primary.usedPercent, 0);
});

test("one-window accounts use the available window without inventing a short limit", () => {
	const data = normalizeRateLimits({ rateLimits: { primary: null, secondary: bucket().secondary } });
	assert.equal(selectedWindow(data, "primary", CODEX_WINDOWS), "secondary");
	// Le choix enregistré ne bouge pas : il resservira quand l'autre fenêtre reviendra.
	assert.equal(nextWindow(data, "primary", CODEX_WINDOWS), "primary");
	assert.equal(nextWindow(null, "primary", CODEX_WINDOWS), "primary");
	assert.equal(nextWindow(normalizeRateLimits(response()), "primary", CODEX_WINDOWS), "secondary");
	assert.equal(nextWindow(normalizeRateLimits(response()), "secondary", CODEX_WINDOWS), "primary");
	assert.equal(windowLabel({ windowDurationMins: 15 }, "primary"), "15m");
	assert.equal(windowLabel({ windowDurationMins: 10080 }, "secondary", true), "7j");
	assert.equal(windowLabel(null, "primary", true), "courte");
});

test("Codex preserves the shared gauge, countdown and thresholds under its own name", () => {
	const withoutName = url => decodeURIComponent(url.split(",")[1]).replace(/<text[^>]*>Codex<\/text>/, "");
	for (const usedPercent of [0, 69, 69.5, 70, 79, 80, 89, 90, 100]) {
		for (const layout of ["time", "percent"]) {
			const data = normalizeRateLimits({ rateLimits: bucket(usedPercent) }, now);
			const actual = renderCodexGauge({ state: { data, stale: false }, settings: { layout }, now });
			const expected = renderGauge({ percent: usedPercent, resetAt: data.primary.resetAt, windowKey: "five_hour", layout, now });
			assert.equal(withoutName(actual), withoutName(expected));
			const svg = decodeURIComponent(actual.split(",")[1]);
			assert.ok(svg.includes(">Codex<"));
			assert.equal(svg.includes('stroke-width="5"'), Math.round(usedPercent) >= 70);
		}
	}
	const data = normalizeRateLimits(response(), now);
	assert.equal(withoutName(renderCodexGauge({ state: { data }, settings: { labelMode: "window", window: "secondary" }, now })),
		withoutName(renderGauge({ percent: 16, resetAt: data.secondary.resetAt, windowKey: "seven_day", labelMode: "window", now })));
});

test("failed, expired and unknown data is never drawn as a healthy current quota", () => {
	const data = normalizeRateLimits({ rateLimits: bucket(92) }, now);
	for (const options of [{ state: { data, stale: true }, now }, { state: { data, stale: false }, now: data.primary.resetAt }]) {
		const svg = decodeURIComponent(renderCodexGauge(options).split(",")[1]);
		assert.ok(svg.includes("#8E8E93"));
		assert.ok(!svg.includes('stroke-width="5"'));
	}
	const empty = decodeURIComponent(renderCodexGauge({ state: { data: null, error: "sign_in" }, french: true }).split(",")[1]);
	assert.ok(empty.includes("indisponible"));
	assert.ok(!empty.includes(">0%<"));
});

test("shared provider serializes reads, limits polls to once a minute, and marks stale values", async () => {
	let clock = now, calls = 0, fail = false;
	const provider = new CodexUsageProvider({ now: () => clock, find: async () => "codex", read: async () => {
		calls++; if (fail) throw new CodexUsageError("timeout"); return response();
	} });
	await Promise.all([provider.refresh(), provider.refresh(), provider.refresh()]);
	assert.equal(calls, 1);
	assert.equal(provider.state.stale, false);
	clock += 59_999; await provider.refresh(); assert.equal(calls, 1);
	clock++; fail = true; await provider.refresh();
	assert.equal(calls, 2);
	assert.equal(provider.state.error, "timeout");
	assert.equal(provider.state.data.primary.usedPercent, 72);
	assert.equal(provider.state.stale, true);
	clock += 60_000; fail = false; await provider.refresh();
	assert.equal(provider.state.stale, false);
	clock += 180_001; assert.equal(provider.state.stale, true);
});

test("sign-out removes previous account data and diagnostics never contain raw secrets", async () => {
	let clock = now, fail = false;
	const provider = new CodexUsageProvider({ now: () => clock, find: async () => "codex", read: async () => {
		if (fail) throw new CodexUsageError("sign_in"); return response();
	} });
	await provider.refresh(); fail = true; clock += 60_000; await provider.refresh();
	assert.equal(provider.state.data, null);
	assert.equal(provider.state.error, "sign_in");
	const unknown = new CodexUsageProvider({ find: async () => { throw Error("secret-value"); } });
	await unknown.refresh();
	assert.equal(unknown.state.error, "unavailable");
	assert.ok(!JSON.stringify(unknown.state).includes("secret-value"));
});

test("changing the executable during a read discards the old result", async () => {
	let release;
	const provider = new CodexUsageProvider({ find: async () => "codex", read: () => new Promise(r => { release = r; }) });
	const reading = provider.refresh();
	await new Promise(r => setImmediate(r));
	provider.configure("different-codex");
	release(response()); await reading;
	assert.equal(provider.state.data, null);
	assert.equal(provider.lastAttempt, -Infinity);
});

function fakeServer(reply) {
	const calls = [];
	let killed = false;
	return {
		calls, get killed() { return killed; },
		spawn(executable, args, options) {
			assert.equal(executable, "test-codex");
			assert.deepEqual(args, ["app-server", "--listen", "stdio://"]);
			assert.equal(options.shell, false); assert.equal(options.windowsHide, true);
			const child = new EventEmitter();
			child.stdout = new PassThrough(); child.stderr = new PassThrough();
			child.kill = () => { killed = true; };
			child.stdin = new Writable({ write(chunk, encoding, callback) {
				const message = JSON.parse(chunk.toString()); calls.push(message);
				setImmediate(() => reply(message, child)); callback();
			} });
			return child;
		},
	};
}

test("RPC performs only initialize, initialized, rateLimits/read and stops its child", async () => {
	const fake = fakeServer((msg, child) => {
		if (msg.id === 1) child.stdout.write('{"id":1,"result":{}}\n');
		if (msg.id === 2) {
			child.stdout.write('not json\n{"method":"account/updated","params":{}}\n');
			const line = JSON.stringify({ id: 2, result: response() }) + "\n";
			child.stdout.write(line.slice(0, 9)); child.stdout.write(line.slice(9));
		}
	});
	const result = await readCodexRateLimits({ executable: "test-codex", spawnProcess: fake.spawn });
	assert.deepEqual(fake.calls.map(c => c.method), ["initialize", "initialized", "account/rateLimits/read"]);
	assert.deepEqual(result, response()); assert.equal(fake.killed, true);
});

test("RPC errors, timeouts, malformed results and early exit all terminate safely", async () => {
	for (const [mode, code] of [["timeout", "timeout"], ["exit", "unavailable"], ["auth", "sign_in"], ["invalid", "unavailable"]]) {
		const fake = fakeServer((msg, child) => {
			if (mode === "exit") { child.emit("close", 1); return; }
			if (mode === "timeout") return;
			if (msg.id === 1) child.stdout.write('{"id":1,"result":{}}\n');
			if (msg.id === 2) child.stdout.write(JSON.stringify(mode === "auth" ? { id: 2, error: { message: "Unauthorized secret-value" } } : { id: 2, result: null }) + "\n");
		});
		await assert.rejects(readCodexRateLimits({ executable: "test-codex", timeoutMs: 50, spawnProcess: fake.spawn }), { code, message: code });
		assert.equal(fake.killed, true);
	}
});

test("executable discovery supports the Windows app and rejects command strings", async () => {
	const root = await mkdtemp(join(tmpdir(), "akhet-discovery-"));
	try {
		const folder = join(root, "OpenAI", "Codex", "bin", "version");
		await mkdir(folder, { recursive: true });
		const executable = join(folder, "codex.exe"); await writeFile(executable, "fixture");
		const options = { platform: "win32", home: root, env: { LOCALAPPDATA: root, APPDATA: root, PATH: "" } };
		assert.equal(await findCodexExecutable("", options), executable);
		assert.equal(await findCodexExecutable(executable, options), executable);
		await assert.rejects(findCodexExecutable("codex --anything", options), { code: "invalid_path" });
	} finally { await rm(root, { recursive: true, force: true }); }
});
