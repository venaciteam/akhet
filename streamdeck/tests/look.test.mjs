import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { renderClaudeGauge } from "../city.vena.akhet.sdPlugin/lib/claude-view.js";

const now = 1_800_000_000_000;
const STYLES = ["arc", "ring", "fill", "bar", "text"];
const COLORS = { neutral: "#3C3C40", plum: "#45205A", blue: "#173A66", green: "#1B4630" };
const draw = (usedPercent, settings = {}, options = {}) =>
	decodeURIComponent(renderClaudeGauge({ data: { five_hour: { usedPercent, resetAt: now + 5_520_000 } }, stale: false, settings, now, ...options }).split(",")[1]);
const frame = (svg) => svg.match(/stroke="(#[0-9A-F]{6})" stroke-width="5"/)?.[1] ?? null;
const main = (svg) => [...svg.matchAll(/<text[^>]*font-size="(\d+)"[^>]*>([^<]*)/g)].sort((a, b) => b[1] - a[1])[0][2];

test("a key without look settings, or with unknown ones, keeps the original look", () => {
	const chosen = { style: "arc", color: "gradient", alertFrom: "70", showName: true, showSign: true, showSecond: true };
	for (const percent of [0, 46, 74, 84, 94]) {
		assert.equal(draw(percent), draw(percent, chosen));
		assert.equal(draw(percent), draw(percent, { style: "constructor", color: "toString" }));
	}
	assert.deepEqual([69, 70, 80, 90].map((p) => frame(draw(p))), [null, "#FFD500", "#FF8C00", "#FF3B18"]);
});

test("every style shows both figures, whichever is in the center", () => {
	for (const style of STYLES) {
		for (const showName of [true, false]) {
			assert.equal(main(draw(46, { style, showName, layout: "time" })), "1h32");
			assert.equal(main(draw(46, { style, showName, layout: "percent" })), "46%");
			for (const layout of ["time", "percent"]) {
				const svg = draw(46, { style, showName, layout });
				assert.ok(svg.includes(">1h32<") && svg.includes(">46%<"));
				assert.equal(svg.includes(">Claude<"), showName);
			}
		}
	}
});

const size = (svg) => Math.max(...[...svg.matchAll(/font-size="(\d+)"/g)].map((m) => Number(m[1])));
const texts = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)/g)].map((m) => m[1]);

test("less around the figure makes it bigger, never smaller", () => {
	for (const style of STYLES) {
		const percent = (settings) => draw(46, { style, layout: "percent", ...settings });
		const [full, noSign, noName, noSecond, alone] = [{}, { showSign: false }, { showSign: false, showName: false }, { showSign: false, showSecond: false },
			{ showSign: false, showName: false, showSecond: false }].map((settings) => percent(settings));
		assert.deepEqual([full, noSign, noName, noSecond, alone].map(texts), [["Claude", "46%", "1h32"], ["Claude", "46", "1h32"], ["46", "1h32"], ["Claude", "46"], ["46"]]);
		assert.ok(size(noSign) > size(full) && size(noName) > size(noSign) && size(noSecond) > size(noSign), style);
		assert.ok(size(alone) > size(noName) && size(alone) > size(noSecond), style);
		assert.ok(size(percent({ showSecond: false })) >= size(full), style);
	}
});

test("the hidden second line still names the window if asked, and always explains a missing figure", () => {
	const hidden = { layout: "percent", showSecond: false, showSign: false, showName: false };
	assert.deepEqual(texts(draw(46, { ...hidden, labelMode: "window" })), ["46", "5h"]);
	assert.deepEqual(texts(draw(46, { ...hidden, layout: "time" })), ["1h32"]);
	assert.deepEqual(texts(draw(null, hidden)), ["—", "waiting"]);
	assert.deepEqual(texts(draw(46, { layout: "time", showSign: false })), ["Claude", "1h32", "46"]);
});

test("a chosen color holds below 70%, then turns yellow, then red", () => {
	for (const [color, track] of Object.entries(COLORS)) {
		for (const style of ["arc", "ring", "fill", "bar"]) {
			const has = (percent, tone) => draw(percent, { style, color }).includes(tone);
			assert.ok(has(0, track) && has(69, track));
			assert.ok(!has(70, track) && has(70, "#4A3D00") && has(89, "#4A3D00"));
			assert.ok(!has(90, "#4A3D00") && has(90, style === "fill" ? "#BE2E14" : "#FF3B18"));
		}
		const colors = [46, 70, 90].map((p) => draw(p, { style: "text", color }).match(/fill="(#[0-9A-F]{6})">1h32/)[1]);
		assert.deepEqual(colors.slice(1), ["#FFD500", "#FF3B18"]);
		assert.deepEqual([69, 70, 89, 90].map((p) => frame(draw(p, { color }))), [null, "#FFD500", "#FFD500", "#FF3B18"]);
	}
});

test("the alert frame starts where asked, or never, without touching the gauge", () => {
	const from = (alertFrom) => [70, 79, 80, 89, 90, 100].map((p) => frame(draw(p, { alertFrom })) !== null);
	assert.deepEqual(from("80"), [false, false, true, true, true, true]);
	assert.deepEqual(from("90"), [false, false, false, false, true, true]);
	assert.deepEqual(from("never"), [false, false, false, false, false, false]);
	assert.ok(draw(95, { color: "blue", alertFrom: "never" }).includes("#FF3B18"));
});

test("old and missing readings stay grey in every style", () => {
	for (const style of STYLES) {
		for (const color of ["gradient", "plum"]) {
			for (const svg of [draw(94, { style, color }, { stale: true }), draw(94, { style, color }, { now: now + 6_000_000 })]) {
				assert.equal(frame(svg), null);
				assert.ok(!/#(FF|9A|D6|45|BE)|rgb\(/.test(svg), `${style} ${color}`);
			}
		}
	}
});

test("shapes stay finite and inside the key from 0 to 100%", () => {
	for (const style of STYLES) {
		for (const color of ["gradient", "blue"]) {
			for (let percent = 0; percent <= 100; percent++) {
				const svg = draw(percent, { style, color });
				assert.ok(!/NaN|undefined|Infinity/.test(svg), `${style} ${color} ${percent}`);
				for (const [, x, y] of svg.matchAll(/[MA ](-?[\d.]+) (-?[\d.]+)(?=[AHVZ"])/g)) assert.ok(x >= 0 && x <= 144 && y >= 0 && y <= 144, `${style} ${percent} ${x} ${y}`);
			}
		}
	}
});

test("both panels offer the same looks, translated in every language", async () => {
	const file = (path) => readFile(new URL(`../city.vena.akhet.sdPlugin/${path}`, import.meta.url), "utf8");
	const [gauge, codex] = await Promise.all([file("ui/gauge.html"), file("ui/codex.html")]);
	const choices = (html, setting) => [...html.match(new RegExp(`setting="${setting}"[^]*?</sdpi-select>`))[0].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
	assert.deepEqual(choices(gauge, "style"), STYLES);
	assert.deepEqual(choices(gauge, "color"), ["gradient", ...Object.keys(COLORS)]);
	for (const setting of ["style", "color", "alertFrom", "layout", "labelMode"]) assert.deepEqual(choices(codex, setting), choices(gauge, setting));
	const boxes = (html) => [...html.matchAll(/<sdpi-checkbox setting="(\w+)" default="true"/g)].map((m) => m[1]);
	assert.deepEqual(boxes(gauge), ["showName", "showSign", "showSecond"]);
	assert.deepEqual(boxes(codex), boxes(gauge));

	const keys = new Set([...`${gauge}${codex}`.matchAll(/__MSG_(pi\.[\w.]+)__/g)].map((m) => m[1]));
	for (const language of ["de", "en", "es", "fr", "ja", "ko", "zh_CN", "zh_TW"]) {
		const strings = JSON.parse(await file(`${language}.json`)).Localization;
		for (const key of keys) assert.equal(typeof key.split(".").reduce((node, part) => node?.[part], strings), "string", `${language} ${key}`);
	}
});
