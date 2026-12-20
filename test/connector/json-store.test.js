"use strict";
// The connector's data files: written whole, one write at a time, at most once per
// delay, and nothing lost when it stops halfway.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { jsonStore, fileSaver, flushAll } = require("../../lib/json-store");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-store-"));
const at = (n) => path.join(dir, n);
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 500; i++) { if (fn()) return; await wait(5); } assert.fail(`never: ${fn}`); };
const quietly = async (fn) => {
  const { warn } = console, said = [];
  console.warn = (m) => said.push(String(m));
  try { await fn(); } finally { console.warn = warn; }
  return said;
};

test("what's stored is read back; a missing or damaged file, or one that isn't a list of names, starts afresh", async () => {
  const a = jsonStore(at("a.json"), { delay: 1 });
  a.data.Yes = { at: 1 };
  a.save();
  await until(() => fs.existsSync(at("a.json")));
  assert.deepEqual({ ...jsonStore(at("a.json")).data }, { Yes: { at: 1 } });
  for (const bad of ["not json", "null", "[1,2]", '"text"', "7"]) {
    fs.writeFileSync(at("bad.json"), bad);
    assert.deepEqual(Object.keys(jsonStore(at("bad.json")).data), [], bad);
  }
});

test("an artist may be called what JavaScript calls its own things", () => {
  const s = jsonStore(at("names.json"), { delay: 1 });
  for (const n of ["constructor", "toString", "__proto__"]) {
    assert.equal(s.data[n], undefined, n);
    s.data[n] = { at: 1 };
  }
  s.save();
  s.flush();
  assert.deepEqual(Object.keys(jsonStore(at("names.json")).data).sort(), ["__proto__", "constructor", "toString"]);
});

test("changes that keep coming can't put the write off, and are gathered into few writes", async () => {
  let n = 0, written = 0;
  const s = fileSaver(at("often.json"), () => { written++; return JSON.stringify(n); }, 60);
  const end = Date.now() + 400;
  while (Date.now() < end) { n++; s.save(); await wait(5); }
  await until(() => fs.existsSync(at("often.json")) && read(at("often.json")) === n);
  assert.ok(written >= 3 && written <= 10, `${written} writes for ${n} changes`);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith("often") && f.endsWith(".tmp")), []);
});

test("stopping in the middle of a write loses nothing, and the older write can't land on top", async () => {
  let n = 1;
  const s = fileSaver(at("stop.json"), () => JSON.stringify({ n, filler: "x".repeat(2e6) }), 1);
  const real = fs.promises.writeFile;
  let let_go;
  fs.promises.writeFile = async (...a) => { await real(...a); await new Promise((r) => { let_go = r; }); };
  try {
    s.save();
    await until(() => let_go); // the first write is under way
    n = 2;
    s.save();
    flushAll();
    assert.equal(read(at("stop.json")).n, 2);
    let_go();
    await wait(50);
    assert.equal(read(at("stop.json")).n, 2);
  } finally { fs.promises.writeFile = real; }
});

test("a write that fails is said, and tried again with the next change or at the end", async () => {
  const file = path.join(dir, "later", "x.json");
  const s = fileSaver(file, () => "1", 1);
  const said = await quietly(async () => { s.save(); await wait(60); s.flush(); });
  assert.equal(said.length, 2);
  assert.match(said[0], /Could not save x\.json/);
  fs.mkdirSync(path.dirname(file));
  s.save();
  await until(() => fs.existsSync(file));
  fs.rmSync(file);
  s.flush();
  assert.equal(fs.existsSync(file), false, "nothing new: nothing written");
});

test("a store that could grow for ever keeps the newest", () => {
  const s = jsonStore(at("many.json"));
  for (let i = 0; i < 10; i++) s.data[`a${i}`] = { at: (i * 7) % 10 };
  s.keepNewest(20);
  assert.equal(Object.keys(s.data).length, 10);
  s.keepNewest(3);
  assert.deepEqual(Object.values(s.data).map((x) => x.at).sort(), [7, 8, 9]);
});
