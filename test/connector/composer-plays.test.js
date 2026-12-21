"use strict";
// Composers' plays, for the Composers page's listening mosaic (features/composer-plays.js): the plays of
// the tracks Roon credits each classical composer with, found through Deep Roon, most played first.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, api, srv } = require("../helpers/server");

// Invented composers: one with 150 tracks (120 played), one with 3 (1 played), one Roon doesn't know as a
// track's composer, and one whose name finds another composer
const COMPOSERS = [
  { key: "c1", name: "Anna Brightwater", works: 12, image: "p1" },
  { key: "c2", name: "Emil Corvane", works: 2 },
  { key: "c3", name: "Ilse Marrow" },
  { key: "c4", name: "Otto Fenn", works: 1 },
];
const TRACKS = {
  "Anna Brightwater": Array.from({ length: 150 }, (_, i) => ({ key: `a${i}`, plays: i < 120 ? 150 - i : 0 })),
  "Emil Corvane": [{ key: "e0", plays: 4 }, { key: "e1", plays: 0 }, { key: "e2", plays: 0 }],
};
const page = (rows, a) => ({ total: rows.length, rows: rows.slice(a.offset || 0, (a.offset || 0) + (a.limit || 50)) });
const tools = {
  roon_artists: (a) => page(COMPOSERS.filter((x) => !a.favorites || x.key === "c2"), a),
  roon_tracks: (a) => {
    if (a.composer === "Ilse Marrow") throw new Error('No composer "Ilse Marrow" in the library');
    if (a.composer === "Otto Fenn") return { ...page([{ key: "x0" }], a), matched: { composer: "Otto Fennimore" } };
    return { ...page(TRACKS[a.composer].map((t) => ({ key: t.key, title: t.key })), a), matched: { composer: a.composer } };
  },
};

let env;
test.before(async () => { env = await startServer({ deep: tools }); });
test.after(stopServer);

function counted(built = 1000) {
  srv.playStats.byKey = new Map();
  for (const list of Object.values(TRACKS)) for (const t of list) if (t.plays) srv.playStats.byKey.set(t.key, { plays: t.plays, last: 5000 + t.plays });
  srv.playStats.byKey.set("x0", { plays: 99, last: 1 });
  srv.playStats.built = built;
  srv.playStats.error = null;
}
const get = async (q) => (await api(env.base, `/api/favourites?${q}`)).body;

test("each classical composer's plays: their played tracks' plays added up, read most played first, as far as the first never played", async () => {
  Object.assign(srv.composerTracks, { keys: new Map(), at: 0, error: null });
  srv.playStats.built = 0;
  srv.playStats.byKey = new Map();
  let r = await get("kind=composers&all=1");
  assert.deepEqual([r.counted, r.counting], [false, true], "not yet: the plays aren't counted");
  counted();
  srv.deep.calls = [];
  srv.deep.cache.clear();
  r = await get("kind=composers&all=1");
  assert.deepEqual([r.counted, r.counting], [false, true], "being read");
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_artists" && c.args.classical).args, { classical: true, composers: true, sort: "name", ascending: true, limit: 100, offset: 0 }, "the classical composers");
  await srv.readComposers();
  const reads = srv.deep.calls.filter((c) => c.tool === "roon_tracks").map((c) => `${c.args.composer}@${c.args.offset}:${c.args.sort}`);
  assert.deepEqual(reads, ["Anna Brightwater@0:most_played", "Anna Brightwater@100:most_played", "Emil Corvane@0:most_played", "Ilse Marrow@0:most_played", "Otto Fenn@0:most_played"],
    "100 at a time, until one never played");
  r = await get("kind=composers&all=1");
  assert.equal(r.counted, true);
  const anna = (150 + 31) * 120 / 2;
  assert.deepEqual(r.rows.map((x) => [x.key, x.name, x.works, x.plays, x.last_played]), [
    ["c1", "Anna Brightwater", 12, anna, 5150], ["c2", "Emil Corvane", 2, 4, 5004], ["c3", "Ilse Marrow", 0, 0, null], ["c4", "Otto Fenn", 1, 0, null],
  ], "none for a composer Roon has no tracks of, nor for one whose name found another");
  assert.match(r.rows[0].image_src, /p1/, "their portrait");
  // More plays of a track already known count at once
  srv.playStats.byKey.get("e0").plays = 7;
  assert.equal((await get("kind=composers&all=1")).rows[1].plays, 7);
  // Read again only after the next full count
  srv.deep.calls = [];
  assert.equal(srv.readComposers(), null);
  assert.equal(srv.deep.calls.length, 0);
  counted(2000);
  await srv.readComposers();
  assert.ok(srv.deep.calls.some((c) => c.tool === "roon_tracks"), "read again");
  // The favourites: only the hearted ones
  srv.deep.cache.clear();
  r = await get("kind=composers");
  assert.deepEqual(r.rows.map((x) => x.name), ["Emil Corvane"]);
  assert.equal(srv.deep.calls.at(-1).args.favorites, true);
});
