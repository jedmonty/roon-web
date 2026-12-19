"use strict";
// The A–Z button: finding where a letter starts in a long sorted list, however Roon sorts it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { LETTERS, findLetter } = require("../../lib/jump");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { block, libraryTools } = require("../helpers/library");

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
      assert.ok(reads.length <= 11, `${letter}: ${reads.length} pages of ${Math.ceil(names.length / 100)}`);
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

test("a block that came short doesn't shift the letters in the next one", async () => {
  const names = invented(1000).sort((a, b) => order(article(a), article(b)));
  for (const letter of "CHMT") {
    const at = await findLetter({ letter, total: 1000, load: async (o) => names.slice(o, o + 97) });
    const inBlock = names.slice(at - (at % 100), at - (at % 100) + 97);
    assert.equal(initial(article(inBlock[at % 100])), letter);
    if (at % 100) assert.notEqual(initial(article(inBlock[at % 100 - 1])), letter);
  }
});

// Bands under their first word, people under their last name: no one rule fits the whole list.
test("a list that mixes ways of sorting: at most a few rows from the letter", async () => {
  const L = "ABCDEFGHIJKLMNOPRSTUVWYZ";
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)];
  const word = () => pick(L) + pick("aeiou") + pick("bdfglmnrst") + pick("aeiou") + pick("lnrst");
  let most = 0, exact = 0, all = 0;
  for (const people of [0.3, 0.5, 0.7]) for (const size of [800, 5000]) {
    const rows = Array.from({ length: size }, () => {
      const a = word(), b = word();
      if (rnd() < people) return { name: `${a} ${b}`, by: `${b} ${a}` };
      const band = rnd() < 0.4 ? a : `${a} ${b}`;
      return { name: rnd() < 0.25 ? `The ${band}` : band, by: band };
    }).sort((x, y) => order(x.by, y.by));
    for (const letter of L) {
      const miss = Math.abs((await find(rows.map((r) => r.name), letter)).at - rows.findIndex((r) => r.by[0] >= letter));
      most = Math.max(most, miss); all++; if (!miss) exact++;
    }
  }
  assert.ok(most <= 1, `${most} rows out`);
  assert.ok(exact / all > 0.98, `${exact} of ${all} exact`);
});

// Tracks by artist: a whole block of 100 can have one name, so nothing in it says if "The Lanterns" is under T or L.
test("hundreds of rows in a row with the same name: what's around them tells where they belong", async () => {
  const runs = (names) => names.flatMap(([name, n]) => Array(n).fill(name));
  const byArticle = runs([["Delta Nine", 824], ["Ida Marsh", 824], ["Juno Park", 824], ["The Lanterns", 824], ["Mara Quill", 824], ["Northern Wire", 824], ["Saint Arbour", 16], ["Tomas Vale", 824], ["Vera Stone", 824]]);
  for (const [letter, name] of [["D", "Delta Nine"], ["I", "Ida Marsh"], ["J", "Juno Park"], ["L", "The Lanterns"], ["M", "Mara Quill"], ["N", "Northern Wire"], ["S", "Saint Arbour"], ["T", "Tomas Vale"], ["V", "Vera Stone"]]) {
    const { at, reads } = await find(byArticle, letter);
    assert.equal(at, byArticle.indexOf(name), `${letter}: ${byArticle[at]}`);
    assert.ok(reads.length <= 20, `${letter}: ${reads.length} pages`);
  }
  const asWritten = runs([["Abba", 500], ["Juno Park", 700], ["Mara Quill", 400], ["Tennis", 90], ["The Lanterns", 900], ["Tomas Vale", 300], ["Vera Stone", 200]]);
  for (const [letter, name] of [["L", "Mara Quill"], ["M", "Mara Quill"], ["T", "Tennis"], ["U", "Vera Stone"]]) assert.equal((await find(asWritten, letter)).at, asWritten.indexOf(name), letter);
  const byLastName = runs([["Tom Baker", 450], ["Miles Davis", 900], ["Ella Fitzgerald", 350], ["Paul McCartney", 800], ["Bill Nelson", 500], ["Ann Simone", 400]]);
  for (const [letter, name] of [["B", "Tom Baker"], ["D", "Miles Davis"], ["F", "Ella Fitzgerald"], ["M", "Paul McCartney"], ["N", "Bill Nelson"], ["S", "Ann Simone"]]) assert.equal((await find(byLastName, letter)).at, byLastName.indexOf(name), letter);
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

test("rows start exactly where they're asked to, though Deep Roon gives them in fixed blocks of 100", async () => {
  const rows = Array.from({ length: 350 }, (_, i) => ({ key: String(i), title: `T${String(i).padStart(3, "0")}`, artist: "A" }));
  stubDeep(srv.deep, { ...libraryTools(), roon_tracks: (a) => block(rows, a) });
  const get = async (offset) => (await call(`/api/favourites?kind=tracks&all=1&sort=artist&offset=${offset}`)).body;
  const r = await get(169);
  assert.deepEqual([r.offset, r.total, r.rows[0].title], [169, 350, "T169"]);
  assert.equal((await get(169 + r.rows.length)).rows[0].title, "T300", "then on from the next block");
  assert.deepEqual((await get(310)).rows.map((x) => x.title), rows.slice(310).map((x) => x.title), "the last block, to the end");
  assert.equal((await get(100)).rows.length, 100);
  assert.deepEqual((await get(900)).rows, [], "past the end");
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
