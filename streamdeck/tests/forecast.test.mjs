// Same cases as `windows/src/prevision.rs`, `historique.rs` and `mac/Tests/`.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { claudeLimits, renderClaudeGauge } from "../city.vena.akhet.sdPlugin/lib/claude-view.js";
import { codexLimits, renderCodexGauge } from "../city.vena.akhet.sdPlugin/lib/codex-view.js";
import { FIVE_HOURS, WEEK, percentAtReset, runsOut } from "../city.vena.akhet.sdPlugin/lib/forecast.js";
import { History, journalPoints } from "../city.vena.akhet.sdPlugin/lib/history.js";
import { LimitWatch } from "../city.vena.akhet.sdPlugin/lib/watch.js";

const HOUR = 3_600_000;
const t = Date.parse;
const week = (percent, reset) => ({ percent, resetAt: t(reset), duration: WEEK });
const historyOf = (reset, ...points) => {
	const history = new History();
	for (const [at, percent] of points) history.add({ at: t(at), percent, resetAt: t(reset) });
	return history;
};

/** La prévision d'une semaine, comme `Prevision::principale`. */
const judge = (percent, reset, now, history = new History(), warned = false) => {
	const window = week(percent, reset);
	const reference = history.reference(t(now), window.resetAt);
	return { atReset: percentAtReset(window, reference, t(now)), out: runsOut(window, reference, t(now), warned) };
};

test("the last 8 hours lead, not the average of the week", () => {
	const reset = "2026-11-25T23:00:00Z";
	const now = "2026-11-20T14:00:22Z";
	const calm = judge(31.9, reset, now, historyOf(reset, ["2026-11-20T05:59:28Z", 29.4], [now, 31.9]));
	assert.equal(Math.round(calm.atReset), 72);
	assert.equal(calm.out, false);
	assert.equal(judge(31.9, reset, now).out, true); // Sans mémoire : la moyenne de la semaine.
});

test("no use, or a counter reset during the week: the figure stays", () => {
	const reset = "2026-11-25T23:00:00Z";
	const history = historyOf(reset, ["2026-11-21T11:00:00Z", 50]);
	assert.deepEqual(judge(50, reset, "2026-11-21T20:00:00Z", history), { atReset: 50, out: false });
	assert.deepEqual(judge(10, reset, "2026-11-21T20:00:00Z", history), { atReset: 10, out: false });
	assert.equal(judge(99, reset, "2026-11-21T20:00:00Z", historyOf(reset, ["2026-11-21T11:00:00Z", 99]), true).out, false);
});

test("start of the week: nothing before 8 hours, then the pace since the reset", () => {
	const reset = "2026-11-25T23:00:00Z";
	assert.deepEqual(judge(6, reset, "2026-11-19T06:00:00Z"), { atReset: null, out: false });
	assert.equal(judge(6, reset, "2026-11-19T08:00:00Z").out, true);
});

test("nothing to forecast: too early, below 1%, at 100%, after the reset, unknown window", () => {
	const reset = t("2026-11-18T15:00:00Z");
	const five = (percent, now, duration = FIVE_HOURS) => percentAtReset({ percent, resetAt: reset, duration }, null, t(now));
	assert.equal(five(50, "2026-11-18T10:20:00Z"), null);
	assert.equal(five(50, "2026-11-18T12:30:00Z"), 100);
	assert.equal(five(0.5, "2026-11-18T12:30:00Z"), null);
	assert.equal(five(100, "2026-11-18T12:30:00Z"), null);
	assert.equal(five(50, "2026-11-18T15:00:00Z"), null);
	assert.equal(five(50, "2026-11-18T12:30:00Z", 0), null);
	assert.equal(percentAtReset({ percent: 50, resetAt: null, duration: WEEK }, null, reset), null);
});

test("the signal does not flip for one point", () => {
	const reset = "2026-11-19T23:00:00Z";
	const now = "2026-11-16T11:00:00Z"; // Mi-semaine : 50 % donnent 100 % à la fin.
	assert.deepEqual([50.5, 51.5].map((p) => judge(p, reset, now).out), [false, true]);
	assert.deepEqual([49.5, 48.5].map((p) => judge(p, reset, now, undefined, true).out), [true, false]);
});

test("without an answer, the pace falls back", () => {
	const reset = "2026-11-25T23:00:00Z";
	const history = historyOf(reset, ["2026-11-22T05:00:00Z", 50], ["2026-11-22T13:00:00Z", 60]);
	assert.equal(judge(60, reset, "2026-11-22T13:00:00Z", history).out, true);
	assert.deepEqual(judge(60, reset, "2026-11-22T23:00:00Z", history), { atReset: 60, out: false });
});

test("the history keeps 8 hours and one point before, of a single window", () => {
	const start = 1_797_548_400_000;
	const p = (hours, percent, reset = 168) => ({ at: start + hours * HOUR, percent, resetAt: start + reset * HOUR });
	const history = new History();
	for (let i = 0; i < 20; i++) history.add(p(i, i));
	assert.deepEqual(history.points[0], p(11, 11));
	assert.deepEqual(history.reference(start + 19 * HOUR, start + 168 * HOUR), p(11, 11));
	assert.equal(history.add(p(19, 19)), false);

	// L'heure de remise à zéro oscille d'une seconde ; une autre semaine vide tout.
	history.add({ ...p(20, 20), resetAt: start + 168 * HOUR - 1000 });
	assert.deepEqual([history.points[0], history.points.length], [p(12, 12), 9]);
	history.add(p(176.5, 9, 336));
	assert.deepEqual(history.points, [p(176.5, 9, 336)]);

	// Longue coupure : le rythme porte sur toute la coupure.
	const cut = new History();
	cut.add(p(40, 30));
	assert.equal(cut.reference(start + 44 * HOUR, start + 168 * HOUR), null);
	cut.add(p(64, 34));
	assert.deepEqual(cut.reference(start + 64 * HOUR, start + 168 * HOUR), p(40, 30));
});

const line = (at, pct, reset) => `{"7j":{"aff":1,"pct":${pct},"reset":"${reset}"},"t":"${at}"}`;

test("the journal of the apps is read, whatever else it holds", () => {
	const reset = "2026-11-25T23:00:00Z";
	const text = [line("2026-11-20T05:58:00Z", 29.5, reset), '{"maj":"vers 0.1.1","t":"2026-11-20T08:00:00Z"}', '{"5h":{"aff":3,"pct":3},"t":"2026-11-20T09:00:00Z"}', "", '{"7j":{"af'].join("\n");
	assert.deepEqual(journalPoints(text), [{ at: t("2026-11-20T05:58:00Z"), percent: 29.5, resetAt: t(reset) }]);
});

test("the readings survive a restart, and those of the apps complete them", async () => {
	const folder = await mkdtemp(join(tmpdir(), "akhet-watch-"));
	try {
		const reset = "2026-11-25T23:00:00Z";
		const now = t("2026-11-20T14:00:00Z");
		const windows = (percent) => ({ five_hour: null, seven_day: week(percent, reset) });
		const open = async (options, at = now) => {
			const watch = new LimitWatch("claude", { folder, ...options });
			return [watch, await watch.load(at)];
		};

		// Première ouverture, sans rien : la moyenne depuis le début de la semaine.
		const [first, none] = await open({ journal: true });
		assert.equal(none, 0);
		await first.update(now - 9 * HOUR, windows(30), now - 9 * HOUR);
		await first.update(now, windows(31), now);
		assert.deepEqual(first.warnings, { five_hour: false, seven_day: false });
		assert.deepEqual(await readdir(folder), ["stream-deck-claude.json"]);

		// Rouvert : même jugement, grâce aux relevés gardés.
		const [again, kept] = await open({});
		assert.equal(kept, 2);
		await again.update(now, windows(31), now);
		assert.equal(again.warnings.seven_day, false);

		// Le journal de l'appli couvre ce que le plugin n'a pas vu, semaine passée exclue.
		await writeFile(join(folder, "releves.jsonl"), [line("2026-11-20T05:59:00Z", 20, reset), line("2026-10-19T21:41:38Z", 57, "2026-10-21T23:00:00Z")].join("\n"));
		const [shared, total] = await open({ journal: true });
		assert.equal(total, 2);
		await shared.update(now, windows(31), now);
		assert.equal(shared.warnings.seven_day, true);
		assert.equal((await open({}))[1], 2);

		// Semaine finie, ou fichier abîmé : on repart de rien.
		assert.equal((await open({}, t(reset) + HOUR))[1], 0);
		await writeFile(join(folder, "stream-deck-claude.json"), "{abîmé");
		assert.equal((await open({}))[1], 0);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

test("same figures: the file is not rewritten at every reading", async () => {
	const folder = await mkdtemp(join(tmpdir(), "akhet-watch-"));
	try {
		const start = t("2026-11-20T14:00:00Z");
		const watch = new LimitWatch("codex", { folder });
		const at = async (minutes, percent) => {
			await watch.update(start + minutes * 60_000, { primary: null, secondary: week(percent, "2026-11-25T23:00:00Z") }, start + minutes * 60_000);
			return JSON.parse(await readFile(join(folder, "stream-deck-codex.json"), "utf8")).length;
		};
		assert.deepEqual([await at(0, 30), await at(1, 30), await at(9, 30), await at(10, 30), await at(11, 31)], [1, 1, 1, 4, 5]);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

const svgOf = (image) => decodeURIComponent(image.split(",")[1]);
const dots = (svg) => (svg.match(/#FF3B30/g) ?? []).length;

test("the red dot follows the window shown, on every style, and never a missing figure", () => {
	const now = 1_800_000_000_000;
	const data = { five_hour: { usedPercent: 20, resetAt: now + HOUR }, seven_day: { usedPercent: 46, resetAt: now + 80 * HOUR } };
	const draw = (settings, options = {}) => svgOf(renderClaudeGauge({ data, stale: false, warnings: { seven_day: true }, settings, now, ...options }));
	for (const style of ["arc", "ring", "fill", "bar", "text"]) {
		assert.equal(dots(draw({ style, window: "seven_day" })), 1, style);
		assert.equal(dots(draw({ style, window: "five_hour" })), 0, style);
		// La couleur et le cadre ne changent pas pour autant.
		assert.equal(draw({ style, window: "seven_day" }).replace(/<circle[^>]*fill="#(000000|FF3B30)"\/>/g, ""), draw({ style, window: "seven_day" }, { warnings: {} }));
	}
	// Relevé ancien : la prévision se fait à l'heure qu'il est, comme dans les applis.
	assert.equal(dots(draw({ window: "seven_day" }, { stale: true })), 1);
	assert.equal(dots(draw({ window: "seven_day" }, { now: now + 81 * HOUR })), 0);
	assert.equal(dots(draw({}, { data: null })), 0);
});

test("Codex: windows of any length, the dot on the right one", () => {
	const now = 1_800_000_000_000;
	const data = { primary: { usedPercent: 72, resetAt: now + HOUR, windowDurationMins: 300 }, secondary: { usedPercent: 16, resetAt: now + 80 * HOUR, windowDurationMins: null } };
	assert.deepEqual(codexLimits(data), { primary: { percent: 72, resetAt: now + HOUR, duration: FIVE_HOURS }, secondary: { percent: 16, resetAt: now + 80 * HOUR, duration: 0 } });
	assert.deepEqual(codexLimits({ primary: null, secondary: null }), { primary: null, secondary: null });
	const draw = (key, at = now) => svgOf(renderCodexGauge({ state: { data, stale: false }, warnings: { primary: true }, settings: { window: key }, now: at }));
	assert.deepEqual([dots(draw("primary")), dots(draw("secondary")), dots(draw("primary", now + 2 * HOUR))], [1, 0, 0]);
});

test("Claude: the precise figure feeds the forecast", () => {
	const seven_day = { usedPercent: 31, precisePercent: 31.4, resetAt: 5 };
	assert.deepEqual(claudeLimits({ five_hour: null, seven_day }), { five_hour: null, seven_day: { percent: 31.4, resetAt: 5, duration: WEEK } });
	assert.equal(claudeLimits({ five_hour: { usedPercent: 104, resetAt: 5 }, seven_day: null }).five_hour.percent, 100);
});
