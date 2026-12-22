import test from "node:test";
import assert from "node:assert/strict";

import { CLAUDE_WINDOWS, renderClaudeGauge } from "../city.vena.akhet.sdPlugin/lib/claude-view.js";
import { nextWindow } from "../city.vena.akhet.sdPlugin/lib/windows.js";

const now = 1_800_000_000_000;
const draw = (data, options = {}) => decodeURIComponent(renderClaudeGauge({ data, stale: false, settings: { layout: "percent" }, now, ...options }).split(",")[1]);
const win = (usedPercent, resetIn = 3_600_000) => ({ usedPercent, resetAt: now + resetIn });

test("accounts without a 5-hour window show the weekly one", () => {
	const data = { five_hour: null, seven_day: win(13) };
	assert.ok(draw(data).includes(">13%<"));
	assert.equal(nextWindow(data, "five_hour", CLAUDE_WINDOWS), "five_hour");
	assert.equal(nextWindow({ ...data, five_hour: win(1) }, "five_hour", CLAUDE_WINDOWS), "seven_day");
});

test("a window reset since the reading shows no figure", () => {
	const svg = draw({ five_hour: win(94, 0), seven_day: win(13) });
	assert.ok(svg.includes(">—<") && svg.includes(">waiting<"));
	assert.ok(!svg.includes("94"));
	assert.ok(!svg.includes('stroke-width="5"'));
});

test("an old reading turns grey without its alert frame", () => {
	const data = { five_hour: win(94), seven_day: null };
	assert.ok(draw(data).includes('stroke-width="5"'));
	const svg = draw(data, { stale: true });
	assert.ok(svg.includes(">94%<") && !svg.includes('stroke-width="5"') && !svg.includes("#FFFFFF"));
	assert.ok(draw(null, { stale: true }).includes(">—<"));
});
