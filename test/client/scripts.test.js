"use strict";
// The page's scripts share one global scope (index.html loads them in turn): two that declare the
// same name at the top would stop the later one loading at all.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const PUBLIC = path.join(__dirname, "..", "..", "public");
const scripts = [...fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8").matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]);

test("index.html loads every script in public/js", () => {
  const files = fs.readdirSync(path.join(PUBLIC, "js")).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`);
  assert.deepEqual(files.filter((f) => !scripts.includes(f)), []);
});

test("no two scripts declare the same name at the top", () => {
  const where = new Map(), twice = [];
  for (const src of scripts) {
    const text = fs.readFileSync(path.join(PUBLIC, src), "utf8");
    for (const m of text.matchAll(/^(?:const|let|var|class|(?:async\s+)?function\*?)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (where.has(m[1]) && where.get(m[1]) !== src) twice.push(`${m[1]}: ${where.get(m[1])} and ${src}`);
      where.set(m[1], src);
    }
  }
  assert.deepEqual(twice, []);
  assert.ok(where.size > 500, `read them: ${where.size} names`);
});
