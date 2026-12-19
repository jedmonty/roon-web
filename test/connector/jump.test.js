"use strict";
// The A–Z button: finding where a letter starts in a long sorted list, however Roon sorts it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { LETTERS, findLetter } = require("../../lib/jump");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

const order = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true, numeric: true }).compare;
const article = (s) => s.replace(/^(the|an?) /i, "");
const lastName = (s) => s.split(" ").pop();
// Invented names: every letter, some with an article, accents and digits
const invented = (n) => Array.from({ length: n }, (_, i) => {
  const l = "ABCDEFGHIJKLMNOPRSTUVWY"[i % 23], m = "BDFGKLMNPRST"[(i * 7) % 12];
  return `${i % 9 === 0 ? "The " : i % 31 === 0 ? "A " : ""}${i % 40 === 0 ? `${i}th ` : ""}${l === "E" && i % 2 ? "É" : l}a${m.toLowerCase()}o ${m}il${i}`;
});
async function find(names, letter, asc = true) {
  const reads = [];
  const at = await findLetter({ letter, total: names.length, asc, load: async (o) => { reads.push(o); return names.slice(o, o + 100); } });
  return { at, reads };
}
const initial = (s) => s.normalize("NFD").charAt(0).toUpperCase();

for (const [how, key] of [["ignoring The and A", article], ["as written", (s) => s], ["by last name", lastName]]) {
  test(`finds every letter in a list sorted ${how}, reading only a few pages`, async () => {
    const names = invented(5230).sort((a, b) => order(key(a), key(b)));
    for (const letter of LETTERS.slice(1)) {
      const want = names.findIndex((n) => /[A-Z]/.test(initial(key(n))) && initial(key(n)) >= letter);
      const { at, reads } = await find(names, letter);
      assert.equal(at, want < 0 ? names.length - 1 : want, `${letter}: ${names[at]}`);
      assert.ok(reads.length <= 8, `${letter}: ${reads.length} pages of ${Math.ceil(names.length / 100)}`);
    }
    assert.equal((await find(names, "#")).at, 0);
  });
}

test("Z to A: the letter's first row from the top", async () => {
  const names = invented(1500).sort((a, b) => order(article(b), article(a)));
  for (const letter of "AMWY") assert.equal((await find(names, letter, false)).at, names.findIndex((n) => initial(article(n)) <= letter), letter);
  const digits = (await find(names, "#", false)).at;
  assert.match(article(names[digits]), /^\d/);
  assert.doesNotMatch(article(names[digits - 1]), /^\d/);
});

test("a letter nothing starts with goes to where it would be; a short or empty list is fine", async () => {
  const names = invented(900).sort((a, b) => order(article(a), article(b)));
  const q = (await find(names, "Q")).at;
  assert.equal(initial(article(names[q])), "R");
  assert.equal((await find(names, "Z")).at, names.length - 1, "nothing after it: the end of the list");
  assert.equal((await find(["Abba", "Muse"], "M")).at, 1);
  assert.equal((await find([], "M")).at, 0);
});

test("a few rows Roon puts elsewhere don't throw it off", async () => {
  const names = invented(2000).sort((a, b) => order(article(a), article(b)));
  const m = names.findIndex((n) => initial(article(n)) === "M");
  names.splice(m - 3, 0, "Mislaid One");
  names.splice(m + 5, 0, "Aardvark Out of Place");
  assert.ok(Math.abs((await find(names, "M")).at - (m + 1)) <= 1);
});

/* ---------- the connector's route, and the filter ---------- */

let env;
const call = (p) => api(env.base, p);
test.before(async () => { env = await startServer({ zones: [], deep: libraryTools({ big: 250 }) }); });
test.after(stopServer);
test.beforeEach(() => { stubDeep(srv.deep, libraryTools({ big: 250 })); });

test("the route finds the letter in the same list the page shows, sharing its cached pages", async () => {
  const r = await call("/api/favourites/jump?kind=tracks&all=1&sort=title&asc=1&letter=t"); // "Track 001"…
  assert.deepEqual(r.body, { offset: 0, total: 250 });
  assert.equal((await call("/api/favourites/jump?kind=tracks&all=1&sort=title&asc=1&letter=U")).body.offset, 249);
  const before = srv.deep.calls.length;
  await call("/api/favourites?kind=tracks&all=1&sort=title&asc=1&offset=100");
  assert.equal(srv.deep.calls.length, before, "already read");
});

test("the route refuses what isn't a letter and lists not sorted by a name", async () => {
  for (const q of ["kind=tracks&sort=title&letter=", "kind=tracks&sort=title&letter=AB", "kind=tracks&sort=title&letter=%C3%89", "kind=albums&sort=released&letter=M", "kind=artists&sort=albums&letter=M"]) {
    assert.equal((await call(`/api/favourites/jump?all=1&${q}`)).status, 400, q);
  }
  srv.deep.ready = false;
  assert.equal((await call("/api/favourites/jump?kind=tracks&sort=title&letter=M")).status, 503);
});

test("the filter is passed on, tidied, and each filter is remembered apart", async () => {
  const a = (await call("/api/favourites?kind=albums&all=1&sort=title&q=%20kate%20%20%20bush%20")).body;
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_library", args: { text: "kate bush", sort: "title", ascending: true, limit: 100, offset: 0 } });
  assert.deepEqual(a.rows.map((x) => x.title), ["Hounds of Love"]);
  assert.equal((await call("/api/favourites?kind=albums&all=1&sort=title&q=abbey")).body.rows[0].title, "Abbey Road");
  assert.equal((await call("/api/favourites?kind=albums&all=1&sort=title")).body.total, 3);
  await call(`/api/favourites?kind=albums&all=1&q=${"x".repeat(500)}`);
  assert.equal(srv.deep.calls.at(-1).args.text.length, 100);
});

test("albums sort by when they were added and by plays", async () => {
  for (const sort of ["added", "most_played"]) {
    await call(`/api/favourites?kind=albums&all=1&sort=${sort}&asc=0`);
    assert.deepEqual(srv.deep.calls.at(-1).args, { sort, ascending: false, limit: 100, offset: 0 });
  }
});
