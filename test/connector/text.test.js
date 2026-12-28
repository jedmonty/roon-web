"use strict";
// lib/text.js: taking a line of credits apart
const test = require("node:test");
const assert = require("node:assert/strict");
const { splitNames, namesIn } = require("../../lib/text");

test("credits are split at commas, semicolons and slashes with spaces around them, however they're spaced", () => {
  assert.deepEqual(splitNames("Jeff Buckley, Leonard Cohen"), ["Jeff Buckley", "Leonard Cohen"]);
  assert.deepEqual(splitNames("A / B;C ,  D  /  E"), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(splitNames("AC/DC"), ["AC/DC"], "a slash in a name stays");
  assert.deepEqual(splitNames(null), [""]);
  assert.deepEqual([...namesIn("A / b", "B, c")], ["a", "b", "c"]);
});

test("a very long run of spaces doesn't hold it up", () => {
  const start = performance.now();
  assert.deepEqual(splitNames(`a${" ".repeat(200000)}b`).length, 1);
  assert.ok(performance.now() - start < 1000);
});
