import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { formatTime, minutesLabel, duckedVolume } = require("../themes/teddywrites/assets/js/reading.js");

test("formatTime floors to m:ss and survives bad input", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(65.9), "1:05");
  assert.equal(formatTime(3600), "60:00");
  assert.equal(formatTime(NaN), "0:00");
  assert.equal(formatTime(-5), "0:00");
});

test("minutesLabel rounds up and is at least 1", () => {
  assert.equal(minutesLabel(361), 7);
  assert.equal(minutesLabel(360), 6);
  assert.equal(minutesLabel(30), 1);
  assert.equal(minutesLabel(0), 1);
});

test("duckedVolume is a third while ducked", () => {
  assert.equal(duckedVolume(0.6, true), 0.6 / 3);
  assert.equal(duckedVolume(0.6, false), 0.6);
});
