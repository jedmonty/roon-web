"use strict";
// Play counts, last-played times, years, lengths and formats the connector
// works out for My Tracks and History, and how it keeps them current.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools, plays } = require("../helpers/library");

let env;
test.before(async () => { env = await startServer({ deep: libraryTools() }); });
test.after(stopServer);

const P = (at, title, key, pct = 100) => ({ at, title, artist: "A", album: "B", played_pct: pct, track_key: key, album_key: "9" });
function reset() {
  for (const m of srv.PLAY_MAPS) srv.playStats[m] = new Map();
  srv.playStats.error = null;
  srv.playStats.tail = [];
  srv.playStats.tailDay = null;
  srv.playStats.built = 0;
}

test("every play counts, however short (as Roon's own most-played does), plus the last time", () => {
  reset();
  const list = [P("2026-11-13 10:00", "Dreams", "1", 5), P("2026-11-12 09:00", "Dreams", "1", 100), P("2026-11-12 09:00", "Dreams", "1", 100)];
  srv.addPlays(list);
  const s = srv.playStats.byKey.get("1");
  assert.equal(s.plays, 3, "two plays in the same minute are two plays");
  assert.equal(new Date(s.last).getDate(), 13);
});

test("a top-up replaces the newest day's plays, so nothing is counted twice", () => {
  reset();
  const all = [P("2026-11-13 10:00", "T", "1"), P("2026-11-13 08:00", "T", "1"), P("2026-11-12 08:00", "T", "1")];
  srv.addPlays(all);
  srv.setTail(all);
  assert.equal(srv.playStats.tailDay, "2026-11-13");
  assert.equal(srv.playStats.tail.length, 2);
  // Ten minutes later Roon's history for "since 2026-11-13" has one more play
  const fresh = [P("2026-11-13 10:30", "T", "1"), ...all.slice(0, 2)];
  srv.addPlays(srv.playStats.tail, -1);
  srv.addPlays(fresh);
  srv.setTail(fresh);
  assert.equal(srv.playStats.byKey.get("1").plays, 4);
  // A quiet top-up (no new plays) leaves the count alone
  srv.addPlays(srv.playStats.tail, -1);
  srv.addPlays(fresh);
  srv.setTail(fresh);
  assert.equal(srv.playStats.byKey.get("1").plays, 4);
});

test("a top-up across midnight moves to the new day", () => {
  reset();
  const all = [P("2026-11-13 23:50", "T", "1")];
  srv.addPlays(all); srv.setTail(all);
  const fresh = [P("2026-11-14 00:10", "T", "1"), P("2026-11-13 23:50", "T", "1")];
  srv.addPlays(srv.playStats.tail, -1); srv.addPlays(fresh); srv.setTail(fresh);
  assert.equal(srv.playStats.byKey.get("1").plays, 2);
  assert.equal(srv.playStats.tailDay, "2026-11-14");
  assert.deepEqual(srv.playStats.tail.map((p) => p.at), ["2026-11-14 00:10"]);
});

test("the full rebuild reads all of Roon's history (500 at a time) and the album years", async () => {
  reset();
  stubDeep(srv.deep, libraryTools());
  await srv.refreshTrackExtras();
  const reads = srv.deep.calls.filter((c) => c.tool === "roon_history");
  assert.deepEqual(reads[0].args, { limit: 500, offset: 0 });
  assert.equal(srv.playStats.byKey.get("301").plays, plays.filter((p) => p.track_key === "301").length);
  assert.equal(srv.albumYears.get("103"), 1985);
  assert.ok(srv.playStats.built);
  // within 6 hours the next run only reads the newest day
  srv.deep.calls.length = 0;
  await srv.refreshTrackExtras();
  assert.deepEqual(srv.deep.calls.map((c) => c.tool), ["roon_history"]);
  assert.equal(srv.deep.calls[0].args.since, "2026-11-12", "from the day before (see playsFrom)");
  assert.equal(srv.playStats.byKey.get("301").plays, 2, "same count after a quiet top-up");
});

// Deep Roon takes `since` for the start of that day in UTC
for (const [zone, where] of [["Europe/Berlin", "ahead of"], ["America/New_York", "behind"], ["Australia/Sydney", "far ahead of"], ["UTC", "on"]]) {
  test(`top-ups keep the counts right on a clock ${where} UTC, for plays at any hour`, async (t) => {
    const was = process.env.TZ;
    process.env.TZ = zone;
    t.after(() => { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; reset(); });
    reset();
    const all = [P("2026-11-13 21:00", "T", "1"), P("2026-11-13 09:00", "T", "1"), P("2026-11-13 00:20", "T", "1"), P("2026-11-12 23:40", "T", "1"), P("2026-11-12 20:00", "T", "1")];
    stubDeep(srv.deep, { ...libraryTools(), roon_history: (a) => ({ plays: all.filter((p) => !a.since || new Date(p.at.replace(" ", "T")) >= new Date(Date.parse(a.since))).slice(a.offset, a.offset + a.limit) }) });
    const count = () => srv.playStats.byKey.get("1").plays;
    await srv.refreshTrackExtras();
    assert.equal(count(), 5);
    await srv.refreshTrackExtras();
    await srv.refreshTrackExtras();
    assert.equal(count(), 5, "quiet top-ups change nothing");
    all.unshift(P("2026-11-14 00:10", "T", "1"));
    await srv.refreshTrackExtras();
    await srv.refreshTrackExtras();
    assert.equal(count(), 6, "a play just after midnight");
  });
}

test("album formats are spelt out like track formats", () => {
  assert.equal(srv.longFormat("FLAC 44/16"), "FLAC 44.1kHz 16bit");
  assert.equal(srv.longFormat("FLAC 96/24"), "FLAC 96kHz 24bit");
  assert.equal(srv.longFormat("ALAC 88/24"), "ALAC 88.2kHz 24bit");
  assert.equal(srv.longFormat("DSF DSD64"), "DSF DSD64");
  assert.equal(srv.longFormat("FLAC 44.1kHz 16bit"), "FLAC 44.1kHz 16bit");
  assert.equal(srv.longFormat(null), null);
});

test("a track's extras: by key, or by title, artist and album; 0 plays once counted, blank before", () => {
  reset();
  assert.equal(srv.trackExtras({ track_key: "x" }).plays, null, "not counted yet");
  srv.addPlays([{ at: "2026-11-01 10:00", title: "Song", artist: "Band", album: "Record", played_pct: 100 }]); // no key (e.g. a stream)
  srv.playStats.built = Date.now();
  assert.equal(srv.trackExtras({ title: "SONG", artist: "band", album: "record" }).plays, 1);
  assert.equal(srv.trackExtras({ title: "Song", artist: "Band", album: "Other Record" }).plays, 0, "not another album's");
  assert.equal(srv.trackExtras({ track_key: "never" }).plays, 0);
});

test("the same song on two albums: each copy has only its own plays", () => {
  reset();
  srv.addPlays([
    { at: "2026-11-03 10:00", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", played_pct: 100, track_key: "r1" },
    { at: "2026-11-02 10:00", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", played_pct: 100, track_key: "r1" },
    { at: "2026-11-01 10:00", title: "Dreams", artist: "Fleetwood Mac", album: "Greatest Hits", played_pct: 100, track_key: "g1" },
    { at: "2026-10-01 10:00", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", played_pct: 100, track_key: "old" }, // before the library was imported again
  ]);
  srv.playStats.built = Date.now();
  const of = (key, album) => srv.trackExtras({ track_key: key, title: "Dreams", artist: "Fleetwood Mac", album }).plays;
  assert.equal(of("r1", "Rumours"), 2, "by its key");
  assert.equal(of("g1", "Greatest Hits"), 1);
  assert.equal(of("l1", "The Very Best Of"), 0, "a copy never played: none of the others'");
  assert.equal(of("new", "Rumours"), 3, "a key Roon's history doesn't know: that album's plays of it");
});

test("plays whose album Roon's history doesn't give still count, for any copy of the song", () => {
  reset();
  srv.addPlays([
    { at: "2026-11-02 10:00", title: "Song", artist: "Band", played_pct: 100 },
    { at: "2026-11-01 10:00", title: "Song", artist: "Band", played_pct: 100 },
  ]);
  srv.playStats.built = Date.now();
  assert.equal(srv.trackExtras({ track_key: "a", title: "Song", artist: "Band", album: "First" }).plays, 2);
  assert.equal(srv.trackExtras({ track_key: "b", title: "song", artist: "band", album: "Best Of" }).plays, 2);
  assert.equal(srv.trackExtras({ track_key: "c", title: "Other", artist: "Band", album: "First" }).plays, 0);
});

test("History's missing details are looked up per album in the background", async () => {
  for (const k of Object.keys(srv.albumCache)) delete srv.albumCache[k];
  stubDeep(srv.deep, libraryTools());
  const items = [{ track_key: "301", album_key: "101", title: "Dreams", artist: "Fleetwood Mac" }];
  const first = (await api(env.base, "/api/track-extras", { items })).body;
  assert.equal(first.pending, true);
  for (let i = 0; i < 100 && !srv.albumCache["101"]; i++) await new Promise((r) => setTimeout(r, 10));
  const again = (await api(env.base, "/api/track-extras", { items })).body;
  assert.equal(again.pending, false);
  assert.deepEqual((({ length, year, format }) => ({ length, year, format }))(again.extras[0]), { length: "4:14", year: 1977, format: "FLAC 96kHz 24bit" });
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_album").length, 1, "each album once");
});

test("a compilation track's performer comes from its album's details; older saved albums are looked up again for it", async () => {
  stubDeep(srv.deep, libraryTools());
  // Saved before performers were kept: no version mark, so it's looked up again
  srv.albumCache["104"] = { at: Date.now(), year: 2000, format: "FLAC 44/16", tracks: { 304: { length: "7:11", format: null } } };
  const items = [{ track_key: "304", album_key: "104", title: "Hey Jude", artist: "Various Artists" }];
  const first = (await api(env.base, "/api/track-extras", { items })).body;
  assert.equal(first.extras[0].track_artist, null);
  for (let i = 0; i < 100 && !srv.albumCache["104"].v; i++) await new Promise((r) => setTimeout(r, 10));
  const again = (await api(env.base, "/api/track-extras", { items })).body;
  assert.equal(again.extras[0].track_artist, "The Beatles");
  assert.equal(srv.trackExtras({ track_key: "301", album_key: "101" }).track_artist, null, "not on a band's own album");
});

test("an album that can't be looked up is tried again the next day, not every time", async () => {
  stubDeep(srv.deep, { roon_album: () => { throw new Error("gone"); } });
  delete srv.albumCache["555"];
  await api(env.base, "/api/track-extras", { items: [{ album_key: "555" }] });
  for (let i = 0; i < 100 && !srv.albumCache["555"]; i++) await new Promise((r) => setTimeout(r, 10));
  await api(env.base, "/api/track-extras", { items: [{ album_key: "555" }] });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_album").length, 1);
});

const pick = (b) => Object.fromEntries(Object.entries(b).filter(([k]) => /^count/.test(k)));
test("the track list says whether the plays have been counted yet, or why they can't be", async () => {
  stubDeep(srv.deep, libraryTools());
  reset();
  const ask = async () => (await api(env.base, "/api/favourites?kind=tracks&all=1&sort=title&asc=1")).body;
  assert.deepEqual(pick(await ask()), { counted: false, counting: true }, "not yet, just after starting");
  srv.playStats.error = "history unreadable";
  assert.deepEqual(pick(await ask()), { counted: false, counting: false, count_error: "history unreadable" }, "can't, and why");
  srv.playStats.built = Date.now();
  assert.deepEqual(pick(await ask()), { counted: true });
  // A count that fails says why, until one works
  reset();
  stubDeep(srv.deep, { ...libraryTools(), roon_history: () => { throw new Error("history is down"); } });
  await srv.refreshTrackExtras();
  assert.deepEqual(pick(await ask()), { counted: false, counting: false, count_error: "history is down" });
  stubDeep(srv.deep, libraryTools());
  await srv.refreshTrackExtras();
  assert.deepEqual(pick(await ask()), { counted: true }, "counted at the next try");
  assert.equal((await api(env.base, "/api/favourites?kind=albums&all=1")).body.counted, true, "albums and artists say so too, for their plays mosaics");
});

test("albums and artists have their tracks' plays added up, for their plays mosaics", async () => {
  stubDeep(srv.deep, libraryTools());
  reset();
  const rows = async (kind) => Object.fromEntries((await api(env.base, `/api/favourites?kind=${kind}&all=1`)).body.rows.map((r) => [r.title || r.name, [r.plays, r.last_played]]));
  assert.deepEqual((await rows("albums")).Rumours, [null, null], "blank before the plays are counted");
  const at = (day) => `2026-11-${String(day).padStart(2, "0")} 10:00`, ms = (day) => new Date(2026, 10, day, 10).getTime();
  srv.addPlays([
    { at: at(13), title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", track_key: "301", album_key: "101" },
    { at: at(12), title: "Go Your Own Way", artist: "Fleetwood Mac", album: "Rumours", track_key: "305", album_key: "101" },
    { at: at(11), title: "Songbird", artist: "Fleetwood Mac", album: "Rumours" }, // (no longer in the library: no keys)
    { at: at(10), title: "Come Together", artist: "The Beatles", album: "Abbey Road", track_key: "302", album_key: "102" },
    { at: at(9), title: "Don't Give Up", artist: "Peter Gabriel / Kate Bush", album: "So", track_key: "401", album_key: "400" },
  ]);
  srv.playStats.built = Date.now();
  assert.deepEqual(await rows("albums"), {
    Rumours: [3, ms(13)], "Abbey Road": [1, ms(10)], "Hounds of Love": [0, null],
  }, "every track of the album, also a play of one no longer in the library; 0 for none, once counted");
  assert.deepEqual(await rows("artists"), {
    "Fleetwood Mac": [3, ms(13)], "The Beatles": [1, ms(10)], "Kate Bush": [1, ms(9)],
  }, "every play that credits them, also as one of several");
  const rumours = (await api(env.base, "/api/favourites?kind=albums&all=1")).body.rows.find((r) => r.title === "Rumours");
  assert.equal(rumours.plays_by_name, 1, "which of its plays are by its name, not its key (every copy of it has those)");
  // A top-up takes the newest day's plays back out of the totals too
  srv.addPlays([{ at: at(13), title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", track_key: "301", album_key: "101" }], -1);
  assert.equal((await rows("albums")).Rumours[0], 2);
  srv.playStats.built = 0;
});

test("the artists a play credits: split as the site splits them, and as written", () => {
  assert.deepEqual(srv.artistsOf("Peter Gabriel / Kate Bush"), ["peter gabriel / kate bush", "peter gabriel", "kate bush"]);
  assert.deepEqual(srv.artistsOf("Earth, Wind & Fire"), ["earth, wind & fire"], "one band, with a comma in its name");
  assert.deepEqual(srv.artistsOf("Tyler, the Creator"), ["tyler, the creator", "tyler", "the creator"], "the whole name counts too");
  assert.deepEqual(srv.artistsOf(""), []);
});

test("the counts are kept on disk: after a restart they're there at once, and only the newest day is read", async (t) => {
  const fs = require("node:fs"), path = require("node:path"), file = path.join(process.env.ROONWEB_DATA_DIR, "play-counts.json");
  const forget = () => { reset(); srv.playStats.read = false; srv.playStats.core = null; srv.albumYears.clear(); };
  const was = srv.state.core;
  t.after(() => { srv.state.core = was; forget(); });
  forget();
  stubDeep(srv.deep, libraryTools());
  srv.state.core = { core_id: "core-1", display_name: "Test" };
  await srv.refreshTrackExtras();
  srv.countsFile.flush();
  const dreams = { ...srv.playStats.byKey.get("301") }, maps = srv.PLAY_MAPS.map((m) => [...srv.playStats[m]]);

  forget();
  assert.equal(srv.loadCounts(), true);
  assert.deepEqual(srv.PLAY_MAPS.map((m) => [...srv.playStats[m]]), maps);
  assert.equal(srv.albumYears.get("103"), 1985);
  const r = (await api(env.base, "/api/favourites?kind=tracks&all=1&sort=title&asc=1")).body;
  assert.equal(r.counted, true);
  assert.equal(r.rows.find((x) => x.key === "301").plays, dreams.plays);
  assert.equal(srv.playStats.read, false, "still to be topped up");
  srv.deep.calls.length = 0;
  await srv.refreshTrackExtras();
  assert.deepEqual(srv.deep.calls.filter((c) => c.tool === "roon_history").map((c) => !!c.args.since), [true]);
  assert.deepEqual(srv.playStats.byKey.get("301"), dreams, "nothing counted twice");
  assert.equal(srv.playStats.read, true);

  // Another Core has other plays: all of them are read
  srv.state.core = { core_id: "core-2", display_name: "Other" };
  srv.deep.calls.length = 0;
  await srv.refreshTrackExtras();
  assert.equal(srv.deep.calls[0].args.since, undefined);

  // A damaged file is as good as none
  srv.countsFile.flush();
  fs.writeFileSync(file, '{"v":1,"built":5');
  forget();
  assert.equal(srv.loadCounts(), false);
  assert.equal(srv.playStats.built, 0);
});
