"use strict";
// Album and length for search's track results: matching Roon's results to
// Deep Roon's rows by title and a shared name, and the endpoint the page asks.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { matchTrackRows } = require("../../features/search");

const short = (found) => found.map((f) => f && { album: f.album, length: f.length });
const row = (title, artist, album, length, extra = {}) => ({ kind: "track", key: `${title}|${album}`, title, artist, album, length, ...extra });

test("a result gets the album of the row with its title and a shared name", () => {
  const found = short(matchTrackRows(
    [{ title: "Hallelujah", subtitle: "Jeff Buckley, Leonard Cohen" }, { title: "Hallelujah", subtitle: "k.d. lang, Leonard Cohen" }],
    [row("Hallelujah", "k.d. lang", "Hymns of the 49th Parallel", "4:51"), row("Hallelujah", "Jeff Buckley", "Grace", "6:53")]));
  assert.deepEqual(found, [{ album: "Grace", length: "6:53" }, { album: "Hymns of the 49th Parallel", length: "4:51" }]);
});

test("a compilation track matches by its track artist, and says whose album it is", () => {
  const found = matchTrackRows([{ title: "Chorus. Hallelujah", subtitle: "Gordon Webb, George Frideric Handel" }],
    [row("Chorus. Hallelujah", "Various Artists", "Dies Irae", "4:02", { track_artist: "Gordon Webb" })]);
  assert.deepEqual(found, [{ album: "Dies Irae", album_artist: "Various Artists", length: "4:02" }], "so its album link opens the compilation");
});

test("the same title by someone else is left blank, not given their album", () => {
  assert.deepEqual(matchTrackRows([{ title: "Yesterday", subtitle: "The Beatles" }], [row("Yesterday", "Ray Charles", "Live", "3:01")]), [null]);
});

test("a track Roon lists twice gets each album; with only one possible match, both get it", () => {
  const twice = [{ title: "That Was Yesterday", subtitle: "Foreigner, Lou Gramm" }, { title: "That Was Yesterday", subtitle: "Foreigner, Lou Gramm" }];
  assert.deepEqual(short(matchTrackRows(twice, [row("That Was Yesterday", "Foreigner", "Agent Provocateur", "3:50"), row("That Was Yesterday", "Foreigner", "Jukebox Heroes", "3:48")])),
    [{ album: "Agent Provocateur", length: "3:50" }, { album: "Jukebox Heroes", length: "3:48" }]);
  const one = [row("That Was Yesterday", "Foreigner", "Agent Provocateur", "3:50")];
  assert.deepEqual(short(matchTrackRows(twice, [...one, ...one])), [{ album: "Agent Provocateur", length: "3:50" }, { album: "Agent Provocateur", length: "3:50" }],
    "the same row from two look-ups counts once, and is the only match for both");
});

test("rows that aren't tracks are ignored", () => {
  assert.deepEqual(matchTrackRows([{ title: "Grace", subtitle: "Jeff Buckley" }], [{ kind: "album", title: "Grace", artist: "Jeff Buckley", album: "Grace" }]), [null]);
});

let env;
test.before(async () => { env = await startServer({ zones: [] }); });
test.after(stopServer);

test("the details endpoint: search first, then the library's tracks, then each leftover title", async () => {
  stubDeep(srv.deep, {
    roon_search: () => ({ rows: [row("Love Song", "Adele", "21", "5:16")] }),
    roon_tracks: (a) => ({ rows: a.text === "love" ? [row("Love Me Do", "The Beatles", "Please Please Me", "2:22")]
      : a.text === "true love" ? [row("True Love", "Elton John", "Duets", "3:33")] : [] }),
  });
  const tracks = [{ title: "Love Song", subtitle: "Adele" }, { title: "Love Me Do", subtitle: "The Beatles, John Lennon" }, { title: "True Love", subtitle: "Elton John, Kiki Dee" }, { title: "Nowhere", subtitle: "Nobody" }];
  const r = await api(env.base, "/api/search-track-details", { query: "love", tracks });
  assert.equal(r.status, 200);
  assert.deepEqual(short(r.body.tracks), [{ album: "21", length: "5:16" }, { album: "Please Please Me", length: "2:22" }, { album: "Duets", length: "3:33" }, null]);
  assert.deepEqual(srv.deep.calls.map((c) => [c.tool, c.args.text || c.args.query]),
    [["roon_search", "love"], ["roon_tracks", "love"], ["roon_tracks", "true love"], ["roon_tracks", "nowhere"]]);
  // Asked again (Back to the search): all from the cache
  srv.deep.calls.length = 0;
  await api(env.base, "/api/search-track-details", { query: "love", tracks });
  assert.equal(srv.deep.calls.length, 0);
});

test("the details endpoint needs a query and tracks; without Deep Roon it says so", async () => {
  assert.equal((await api(env.base, "/api/search-track-details", { query: "x", tracks: [] })).status, 400);
  srv.deep.ready = false;
  try {
    const r = await api(env.base, "/api/search-track-details", { query: "x", tracks: [{ title: "a", subtitle: "b" }] });
    assert.deepEqual(r.body, { tracks: [null], deep: false });
  } finally { srv.deep.ready = true; }
});
